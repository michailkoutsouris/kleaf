import type { Hono, MiddlewareHandler } from "hono";
import type { Pool } from "@neondatabase/serverless";
import { createAuth } from "../auth";
import { resolveAuthSession } from "../session";
import { extractAddressValueFromGooglePlace } from "../lib/address";
import { resolveRegionCode } from "../lib/geo";
import type { Env } from "../types";

type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;

// ── GEMI / business registry lookup (port of convex/businessRegistryHttp.ts) ──
const normalizeAfm = (v: string) => v.trim().replace(/\D/g, "");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getPreferredCompanyName(data: Record<string, any>) {
  return (
    data.coNameEl ||
    (Array.isArray(data.coTitlesEl) ? data.coTitlesEl.find(Boolean) : null) ||
    (Array.isArray(data.coNamesEn) ? data.coNamesEn.find(Boolean) : null) ||
    ""
  );
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getBusinessProfession(data: Record<string, any>) {
  const primary = Array.isArray(data.activities) && data.activities.length > 0 ? data.activities[0] : null;
  return primary?.descr || primary?.description || data.objective || data.legalType?.descr || "";
}
function getDescribedValue(value: unknown) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    const d = (value as { descr?: unknown; description?: unknown }).descr ?? (value as { description?: unknown }).description;
    if (typeof d === "string" || typeof d === "number") return String(d);
  }
  return "";
}

const REGISTRY_BASE = "https://opendata-api.businessportal.gr/api/opendata/v1/companies";

// GEMI returns free-text fields (company legal name, profession/objective,
// address parts) that can be far longer than the org schema's `.max()` limits,
// which made org creation/edit fail validation. Cap each field at the boundary
// so downstream validation + storage always receive a within-limit value.
// Limits mirror `organizationCreate/MetadataSchema` in src/lib/validation.ts.
const cap = (value: string, max: number) =>
  value.length > max ? value.slice(0, max) : value;

export async function lookupByAfm(env: Env, afmRaw: string) {
  const apiKey = (env.GEMI_API_KEY ?? "").trim();
  if (!apiKey) return { status: 503, body: { error: "Business registry lookup not configured" } };
  const afm = normalizeAfm(afmRaw);
  if (!/^\d{9}$/.test(afm)) return { status: 400, body: { error: "Invalid AFM format" } };

  const searchUrl = new URL(REGISTRY_BASE);
  searchUrl.searchParams.set("afm", afm);
  searchUrl.searchParams.set("resultsOffset", "0");
  searchUrl.searchParams.set("resultsSize", "1");
  const searchRes = await fetch(searchUrl, { headers: { api_key: apiKey, Accept: "application/json" } });
  if (!searchRes.ok) {
    return searchRes.status === 404
      ? { status: 404, body: { error: "Business not found" } }
      : { status: searchRes.status, body: { error: "Lookup failed" } };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const searchData = (await searchRes.json()) as { searchResults?: Array<Record<string, any>> };
  const match = searchData.searchResults?.find((c) => String(c.afm || "") === afm) || searchData.searchResults?.[0];
  if (!match?.arGemi) return { status: 404, body: { error: "Business not found" } };

  const detailsRes = await fetch(`${REGISTRY_BASE}/${encodeURIComponent(String(match.arGemi))}`, {
    headers: { api_key: apiKey, Accept: "application/json" },
  });
  if (!detailsRes.ok) {
    return detailsRes.status === 404
      ? { status: 404, body: { error: "Business not found" } }
      : { status: detailsRes.status, body: { error: "Lookup failed" } };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = (await detailsRes.json()) as Record<string, any>;
  return {
    status: 200,
    body: {
      gemiNumber: cap(String(d.arGemi || match.arGemi || ""), 50),
      taxId: cap(String(d.afm || match.afm || afm), 30),
      companyName: cap(getPreferredCompanyName(d), 200),
      gemiOffice: cap(getDescribedValue(d.gemiOffice || match.gemiOffice), 200),
      city: cap(String(d.city || ""), 100),
      street: cap(String(d.street || ""), 200),
      streetNumber: cap(String(d.streetNumber || ""), 20),
      postalCode: cap(String(d.zipCode || ""), 20),
      municipality: cap(String(d.municipality?.descr || ""), 100),
      prefecture: cap(String(d.prefecture?.descr || ""), 100),
      region: cap(String(d.prefecture?.descr || ""), 100),
      legalType: cap(String(d.legalType?.descr || ""), 200),
      status: cap(String(d.status?.descr || ""), 100),
      businessProfession: cap(getBusinessProfession(d), 200),
      objective: cap(String(d.objective || ""), 2000),
      email: cap(String(d.email || ""), 255),
      url: cap(String(d.url || ""), 500),
    },
  };
}

// ── Google Places address (port of convex/addressHttp.ts) ─────────────────────
const PLACES_PRIMARY_TYPES = ["street_address", "subpremise", "route", "street_number", "landmark"];
const resolveLanguageCode = (v: string | undefined | null) => (v === "el" ? "el" : "en");
const placesFrontendUrl = (env: Env) => (env.FRONTEND_URL || env.BETTER_AUTH_URL || "https://app.lmkorvin.com").replace(/\/$/, "");

export async function placesAutocomplete(env: Env, args: { input: string; country?: string; language?: string }) {
  const apiKey = (env.GOOGLE_PLACES_API_KEY ?? "").trim();
  if (!apiKey) return { status: 503, body: { data: null, error: "Google Places API key is not configured" } };
  const input = (args.input || "").trim();
  if (!input) return { status: 200, body: { data: [], error: null } };
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "suggestions.placePrediction.place,suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text",
      Referer: `${placesFrontendUrl(env)}/`,
      Origin: placesFrontendUrl(env),
    },
    body: JSON.stringify({
      input,
      includedPrimaryTypes: PLACES_PRIMARY_TYPES,
      includedRegionCodes: [resolveRegionCode(args.country)],
      languageCode: resolveLanguageCode(args.language),
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { status: res.status, body: { data: null, error: detail || "Failed to fetch address suggestions" } };
  }
  const data = (await res.json()) as { suggestions?: Array<Record<string, unknown>> };
  return { status: 200, body: { data: data.suggestions || [], error: null } };
}

export async function placesDetail(env: Env, args: { placeId: string; language?: string }) {
  const apiKey = (env.GOOGLE_PLACES_API_KEY ?? "").trim();
  if (!apiKey) return { status: 503, body: { data: null, error: "Google Places API key is not configured" } };
  const normalizedPlaceId = (args.placeId || "").trim().replace(/^\/+/, "");
  if (!normalizedPlaceId) return { status: 400, body: { data: null, error: "Missing place identifier" } };
  const placePath = normalizedPlaceId.startsWith("places/") ? normalizedPlaceId : `places/${normalizedPlaceId}`;
  const url = new URL(`https://places.googleapis.com/v1/${placePath}`);
  url.searchParams.set("languageCode", resolveLanguageCode(args.language));
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "adrFormatAddress,formattedAddress,location,addressComponents",
      Referer: `${placesFrontendUrl(env)}/`,
      Origin: placesFrontendUrl(env),
    },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    return { status: res.status, body: { data: null, error: detail || "Failed to load address details" } };
  }
  const place = (await res.json()) as Parameters<typeof extractAddressValueFromGooglePlace>[0];
  return {
    status: 200,
    body: { data: { address: extractAddressValueFromGooglePlace(place, resolveLanguageCode(args.language)) }, error: null },
  };
}

// ── Avatar source proxy (port of convex/mediaHttp.ts fetchAvatarSource) ───────
const MAX_AVATAR_SOURCE_BYTES = 8 * 1024 * 1024;
const AVATAR_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function parseRemoteAvatarUrl(value: string) {
  try {
    const u = new URL(value);
    if (!["http:", "https:"].includes(u.protocol)) throw new Error("bad");
    return u;
  } catch {
    throw new Error("Please use a valid http or https image link.");
  }
}
async function readWithinLimit(response: Response, limit: number) {
  const contentLength = Number(response.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > limit) throw new Error("Please use an image smaller than 8 MB.");
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) throw new Error("Please use an image smaller than 8 MB.");
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export function registerExternalRoutes(app: App) {
  // All external proxies spend paid API quota (GEMI, Google Places) — they
  // require a signed-in user. Every client caller is post-auth (org create
  // form, in-app address autocomplete).
  const requireSession: MiddlewareHandler<{
    Bindings: Env;
    Variables: { pool: Pool };
  }> = async (c, next) => {
    const auth = createAuth(c.env, c.get("pool"));
    const session = await resolveAuthSession(auth, c.req.raw.headers);
    if (!session?.user) return c.json({ error: "Unauthorized" }, 401);
    return next();
  };
  app.use("/api/gemi-lookup/*", requireSession);
  app.use("/api/business-registry/*", requireSession);
  app.use("/api/address/*", requireSession);

  const lookupHandler = async (c: { req: { param: (k: string) => string }; env: Env; json: (b: unknown, s?: number) => Response }) => {
    const result = await lookupByAfm(c.env, c.req.param("afm") || "");
    return c.json(result.body, result.status as 200);
  };
  app.get("/api/gemi-lookup/:afm", (c) => lookupHandler(c));
  app.get("/api/business-registry/lookup/:afm", (c) => lookupHandler(c));

  app.get("/api/address/autocomplete", async (c) => {
    const r = await placesAutocomplete(c.env, {
      input: c.req.query("input") || "",
      country: c.req.query("country") || undefined,
      language: c.req.query("language") || undefined,
    });
    return c.json(r.body, r.status as 200);
  });
  app.get("/api/address/place", async (c) => {
    const r = await placesDetail(c.env, {
      placeId: c.req.query("placeId") || "",
      language: c.req.query("language") || undefined,
    });
    return c.json(r.body, r.status as 200);
  });

  app.get("/api/media/avatar-source", async (c) => {
    // Requires an authenticated session (matches the Convex resolveSession gate).
    const auth = createAuth(c.env, c.get("pool"));
    const session = await resolveAuthSession(auth, c.req.raw.headers);
    if (!session?.user) return c.json({ error: "The image link could not be loaded." }, 401);

    const raw = (c.req.query("url") || "").trim();
    let parsed: URL;
    try {
      parsed = parseRemoteAvatarUrl(raw);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Invalid link" }, 400);
    }
    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { Accept: "image/jpeg,image/png,image/webp,image/*;q=0.8,*/*;q=0.5", "User-Agent": "LM-Korvin Avatar Fetcher" },
        redirect: "follow",
      });
      if (!upstream.ok) return c.json({ error: "The image link could not be loaded." }, upstream.status as 400);
      const contentType = (upstream.headers.get("content-type") || "").split(";")[0]?.trim().toLowerCase() || "";
      if (!AVATAR_CONTENT_TYPES.has(contentType)) return c.json({ error: "Please use a JPG, PNG, or WebP image." }, 415);
      const bytes = await readWithinLimit(upstream, MAX_AVATAR_SOURCE_BYTES);
      return new Response(bytes, {
        status: 200,
        headers: { "cache-control": "private, max-age=300", "content-length": String(bytes.byteLength), "content-type": contentType },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === "Please use an image smaller than 8 MB.") return c.json({ error: msg }, 413);
      return c.json({ error: "The image link could not be loaded." }, 400);
    }
  });
}
