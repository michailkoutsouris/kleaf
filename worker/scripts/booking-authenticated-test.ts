// Authenticated, tenant-isolated validation for the universal appointment flow.
//
// Normal run creates two Better Auth users and organizations, provisions each
// with a different service/staff pair, books without a vehicle, verifies the
// authenticated projection, and removes every fixture.
//
// Keep fixtures for browser validation:
//   STAMP=... KEEP_FIXTURES=1 DATABASE_URL=... bun scripts/booking-authenticated-test.ts
// Clean those fixtures afterward:
//   STAMP=... CLEANUP_ONLY=1 DATABASE_URL=... bun scripts/booking-authenticated-test.ts
import { Pool } from "@neondatabase/serverless";

import { deleteOrganizationData } from "../src/lib/orgContext";

const BASE = process.env.BASE ?? "http://localhost:8787";
const ORIGIN = process.env.ORIGIN ?? "http://localhost:8080";
const STAMP = process.env.STAMP ?? String(Date.now());
// Override for retained browser fixtures so credentials can stay in the
// operator's environment instead of command history or fixture output.
const PASSWORD = process.env.E2E_USER_PASSWORD ?? "Universal-Booking-123!";
const FIXTURE_EMAILS = [
  `universal-booking-a-${STAMP}@example.test`,
  `universal-booking-b-${STAMP}@example.test`,
];
const COLLABORATOR_EMAIL = `universal-booking-c-${STAMP}@example.test`;
const EMAILS = [...FIXTURE_EMAILS, COLLABORATOR_EMAIL];
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

type JsonObject = Record<string, unknown>;
type Fixture = {
  email: string;
  password: string;
  orgId: string;
  orgName: string;
  cookie: string;
  token: string;
  locationId: string;
  serviceId: string;
  staffId: string;
};

let failed = 0;
const check = (label: string, condition: boolean, extra = "") => {
  console.log(`${condition ? "ok  " : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!condition) failed += 1;
};

const readJson = async (response: Response): Promise<JsonObject> =>
  (await response.json().catch(() => ({}))) as JsonObject;

const addMinutes = (date: string, time: string, minutes: number) => {
  const [hours, minute] = time.split(":").map(Number);
  const next = new Date(`${date}T00:00:00`);
  next.setHours(hours, minute + minutes, 0, 0);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(
    next.getDate(),
  )}T${pad(next.getHours())}:${pad(next.getMinutes())}`;
};

const minuteOfDay = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const mergeCookies = (response: Response, previous = "") => {
  const jar = new Map(
    previous
      .split("; ")
      .filter(Boolean)
      .map((item) => [item.split("=")[0], item]),
  );
  for (const header of response.headers.getSetCookie?.() ?? []) {
    const pair = header.split(";")[0];
    jar.set(pair.split("=")[0], pair);
  }
  return [...jar.values()].join("; ");
};

async function post(
  path: string,
  body: unknown,
  cookie = "",
): Promise<{ response: Response; body: JsonObject; cookie: string }> {
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
      origin: ORIGIN,
    },
    body: JSON.stringify(body),
  });
  return {
    response,
    body: await readJson(response),
    cookie: mergeCookies(response, cookie),
  };
}

async function rpc(
  cookie: string,
  name: string,
  args: JsonObject,
): Promise<JsonObject> {
  const result = await post(`/api/rpc/${name}`, args, cookie);
  if (!result.response.ok) {
    throw new Error(`${name} failed (${result.response.status}): ${JSON.stringify(result.body)}`);
  }
  return result.body;
}

async function cleanup() {
  for (const email of EMAILS) {
    const userResult = await pool.query(
      'SELECT "id" FROM "user" WHERE "email" = $1',
      [email],
    );
    const userId = userResult.rows[0]?.id as string | undefined;
    if (!userId) continue;

    const orgResult = await pool.query(
      'SELECT "organizationId" FROM "member" WHERE "userId" = $1',
      [userId],
    );
    for (const row of orgResult.rows) {
      const orgId = String(row.organizationId);
      await deleteOrganizationData(pool, orgId);
      await pool.query('DELETE FROM "member" WHERE "organizationId" = $1', [orgId]);
      await pool.query('DELETE FROM "invitation" WHERE "organizationId" = $1', [orgId]);
      await pool.query('DELETE FROM "organization" WHERE "id" = $1', [orgId]);
    }
    await pool.query('DELETE FROM "session" WHERE "userId" = $1', [userId]);
    await pool.query('DELETE FROM "account" WHERE "userId" = $1', [userId]);
    await pool.query('DELETE FROM "user" WHERE "id" = $1', [userId]);
  }
}

async function createFixture(index: number): Promise<Fixture> {
  const suffix = index === 0 ? "A" : "B";
  const email = FIXTURE_EMAILS[index];
  const orgName = `Universal Booking ${suffix} ${STAMP}`;
  let cookie = "";

  const signup = await post(
    "/api/auth/sign-up/email",
    { email, password: PASSWORD, name: `Universal Tester ${suffix}` },
    cookie,
  );
  cookie = signup.cookie;
  check(`dummy user ${suffix} authenticated`, signup.response.ok && Boolean(cookie));

  const organization = await post(
    "/api/auth/organization/create",
    { name: orgName, slug: `universal-booking-${suffix.toLowerCase()}-${STAMP}` },
    cookie,
  );
  cookie = organization.cookie;
  const orgId = String(organization.body.id ?? "");
  check(`dummy organization ${suffix} created`, organization.response.ok && Boolean(orgId));

  const active = await post(
    "/api/auth/organization/set-active",
    { organizationId: orgId },
    cookie,
  );
  cookie = active.cookie;
  check(`organization ${suffix} is active in the session`, active.response.ok);

  const location = await rpc(cookie, "locations.upsertLocation", {
    name: `Studio ${suffix}`,
    type: "office",
    clientMutationId: `location-${STAMP}-${suffix}`,
  });
  const locationId = String(location.publicId ?? location.id ?? "");

  const service = await rpc(cookie, "catalog.upsertCatalogItem", {
    customName: `Consultation ${suffix}`,
    defaultPrice: index === 0 ? 45 : 65,
    vatRate: 24,
    locationId,
    isActive: true,
    isPotentialSale: true,
    bookableOnline: true,
    appointmentDurationMinutes: 60,
    manualTemplate: {
      categoryCode: "96.02",
      categoryLabel: "Personal services",
      templateName: `Universal consultation ${suffix} ${STAMP}`,
      itemType: "service",
      vatRate: 24,
      unitLabel: "appointment",
    },
    clientMutationId: `service-${STAMP}-${suffix}`,
  });
  const serviceId = String(service.id ?? "");

  const workingHours = Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7"].map((day) => [
      day,
      { enabled: true, start: "08:00", end: "20:00" },
    ]),
  );
  const staff = await rpc(cookie, "personnel.upsertPersonnel", {
    firstName: `Alex${suffix}`,
    lastName: "Professional",
    preferredName: `Alex ${suffix}`,
    officialTitleUri: "urn:lmkorvin:universal-professional",
    officialTitleCode: "universal-professional",
    officialTitleLabelEn: "Professional",
    officialTitleLabelEl: "Επαγγελματίας",
    iscoCode: "5142",
    employmentType: "full_time",
    employmentStatus: "active",
    locationId,
    workingHours,
    bookableServiceIds: [serviceId],
    bookableServiceOverrides: {
      [serviceId]: {
        durationMinutes: index === 0 ? 75 : 45,
        price: index === 0 ? 55 : 70,
      },
    },
    calendarColor: index === 0 ? "#7c3aed" : "#0891b2",
    clientMutationId: `staff-${STAMP}-${suffix}`,
  });
  const staffId = String(staff.publicId ?? staff.id ?? "");

  const settings = await rpc(cookie, "settings.updateBookingSettings", {
    enabled: true,
    slotMinutes: 30,
    capacity: 1,
    leadHours: 0,
    cancelNoticeHours: 0,
    horizonDays: 14,
    customerSelfManage: true,
    template: "bold",
    radius: "large",
    accentColor: "#7c3aed",
    languages: ["el", "en"],
    defaultLanguage: "el",
    bookingCurrency: "EUR",
    timezone: "Europe/Athens",
    clientMutationId: `booking-settings-${STAMP}-${suffix}`,
  });
  const booking = settings.booking as JsonObject | undefined;
  const token = String(booking?.token ?? "");
  check(`organization ${suffix} scheduling resources saved`, Boolean(locationId && serviceId && staffId && token));

  return {
    email,
    password: PASSWORD,
    orgId,
    orgName,
    cookie,
    token,
    locationId,
    serviceId,
    staffId,
  };
}

async function createCollaborator(organizationId: string): Promise<void> {
  let cookie = "";
  const signup = await post(
    "/api/auth/sign-up/email",
    {
      email: COLLABORATOR_EMAIL,
      password: PASSWORD,
      name: "Universal Tester C",
    },
    cookie,
  );
  cookie = signup.cookie;
  check(
    "collaborator user authenticated",
    signup.response.ok && Boolean(cookie),
  );

  const userResult = await pool.query(
    'SELECT "id" FROM "user" WHERE "email" = $1',
    [COLLABORATOR_EMAIL],
  );
  const userId = String(userResult.rows[0]?.id ?? "");
  if (!userId) throw new Error("collaborator user was not persisted");
  await pool.query(
    'INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt") VALUES ($1, $2, $3, $4, NOW())',
    [crypto.randomUUID(), organizationId, userId, "editor"],
  );

  const active = await post(
    "/api/auth/organization/set-active",
    { organizationId },
    cookie,
  );
  check(
    "collaborator joined organization A as an independent user",
    active.response.ok,
  );
}

async function validate(fixtures: Fixture[]) {
  const [left, right] = fixtures;
  const leftPageResponse = await fetch(`${BASE}/api/booking/${left.token}`);
  const rightPageResponse = await fetch(`${BASE}/api/booking/${right.token}`);
  const leftPage = await readJson(leftPageResponse);
  const rightPage = await readJson(rightPageResponse);
  const leftResources = leftPage.resources as JsonObject | undefined;
  const rightResources = rightPage.resources as JsonObject | undefined;
  const leftServices = (leftResources?.services ?? []) as JsonObject[];
  const rightServices = (rightResources?.services ?? []) as JsonObject[];
  check("organization A public page exposes its own service", leftServices.some((service) => service.name === "Consultation A"));
  check("organization A public page excludes organization B", !leftServices.some((service) => service.name === "Consultation B"));
  check("organization B public page exposes its own service", rightServices.some((service) => service.name === "Consultation B"));
  check("organization B public page excludes organization A", !rightServices.some((service) => service.name === "Consultation A"));
  const leftLocations = (leftResources?.locations ?? []) as JsonObject[];
  check("public booking exposes the selected business location", leftLocations.some((location) => location.id === left.locationId));
  const leftTheme = leftPage.theme as JsonObject | undefined;
  check("public booking exposes appearance settings", leftTheme?.template === "bold" && leftTheme?.radius === "large" && leftTheme?.accentColor === "#7c3aed");
  const leftStaff = (leftResources?.staff ?? []) as JsonObject[];
  const leftProfessional = leftStaff.find((person) => person.id === left.staffId);
  const leftOverrides = leftProfessional?.serviceOverrides as JsonObject | undefined;
  const leftTopicOverride = leftOverrides?.[left.serviceId] as JsonObject | undefined;
  check("public booking exposes staff-specific topic duration and price", leftTopicOverride?.durationMinutes === 75 && leftTopicOverride?.price === 55);

  const availabilityResponse = await fetch(
    `${BASE}/api/booking/${left.token}?locationId=${left.locationId}&serviceId=${left.serviceId}&staffId=${left.staffId}`,
  );
  const availability = await readJson(availabilityResponse);
  const days = (availability.days ?? []) as Array<{ date: string; slots: string[] }>;
  const day = days.find((candidate) => candidate.slots.length > 0);
  check("staff-centric availability exposes a slot", Boolean(day));
  if (!day) return;

  const originalSlot = day.slots[0];
  const closure = await rpc(left.cookie, "serviceAppointments.upsertServiceAppointment", {
    personnelId: left.staffId,
    locationId: left.locationId,
    serviceId: null,
    customerId: null,
    customerName: "Closure",
    durationMinutes: 60,
    totalPrice: 0,
    source: "closure",
    scheduledStart: `${day.date}T${originalSlot}`,
    scheduledEnd: addMinutes(day.date, originalSlot, 60),
    status: "confirmed",
    appointmentType: "service",
    notes: `Closure validation ${STAMP}`,
    clientMutationId: `closure-${STAMP}`,
  });
  const closureId = String(closure.publicId ?? closure.id ?? "");
  check("authenticated schedule can create a staff closure", closureId.startsWith("APT-"));

  const closedAvailabilityResponse = await fetch(
    `${BASE}/api/booking/${left.token}?locationId=${left.locationId}&serviceId=${left.serviceId}&staffId=${left.staffId}`,
  );
  const closedAvailability = await readJson(closedAvailabilityResponse);
  const closedDays = (closedAvailability.days ?? []) as Array<{ date: string; slots: string[] }>;
  const closedDay = closedDays.find((candidate) => candidate.date === day.date);
  check(
    "staff closure removes the blocked slot from public booking",
    !closedDay?.slots.includes(originalSlot),
  );

  const movedSlot = closedDay?.slots.find(
    (slot) => minuteOfDay(slot) >= minuteOfDay(originalSlot) + 75,
  );
  check("a free slot remains available for moving the closure", Boolean(movedSlot));
  if (!movedSlot) return;
  await rpc(left.cookie, "serviceAppointments.upsertServiceAppointment", {
    id: closureId,
    personnelId: left.staffId,
    locationId: left.locationId,
    serviceId: null,
    customerId: null,
    customerName: "Closure",
    durationMinutes: 60,
    totalPrice: 0,
    source: "closure",
    scheduledStart: `${day.date}T${movedSlot}`,
    scheduledEnd: addMinutes(day.date, movedSlot, 60),
    status: "confirmed",
    appointmentType: "service",
    notes: `Moved closure validation ${STAMP}`,
    clientMutationId: `closure-move-${STAMP}`,
  });

  const movedAvailabilityResponse = await fetch(
    `${BASE}/api/booking/${left.token}?locationId=${left.locationId}&serviceId=${left.serviceId}&staffId=${left.staffId}`,
  );
  const movedAvailability = await readJson(movedAvailabilityResponse);
  const movedDays = (movedAvailability.days ?? []) as Array<{ date: string; slots: string[] }>;
  const movedDay = movedDays.find((candidate) => candidate.date === day.date);
  check(
    "moving a closure restores its old public slot",
    Boolean(movedDay?.slots.includes(originalSlot)),
  );
  check(
    "moving a closure blocks its new public slot",
    !movedDay?.slots.includes(movedSlot),
  );

  const raceSlot = movedDay?.slots.find(
    (slot) => minuteOfDay(slot) >= minuteOfDay(movedSlot) + 90,
  );
  check("a free slot is available for public/internal contention", Boolean(raceSlot));
  if (!raceSlot) return;
  const internalRace = post(
    "/api/rpc/serviceAppointments.upsertServiceAppointment",
    {
      personnelId: left.staffId,
      locationId: left.locationId,
      serviceId: left.serviceId,
      customerId: null,
      customerName: "Internal Race",
      durationMinutes: 75,
      totalPrice: 55,
      source: "internal",
      scheduledStart: `${day.date}T${raceSlot}`,
      scheduledEnd: addMinutes(day.date, raceSlot, 75),
      status: "confirmed",
      appointmentType: "service",
      clientMutationId: `internal-slot-race-${STAMP}`,
    },
    left.cookie,
  );
  const publicRace = fetch(`${BASE}/api/booking/${left.token}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Idempotency-Key": `public-slot-race-${STAMP}`,
    },
    body: JSON.stringify({
      date: day.date,
      time: raceSlot,
      locationId: left.locationId,
      serviceId: left.serviceId,
      staffId: left.staffId,
      name: "Public Race",
      phone: "+306900000002",
    }),
  }).then(async (response) => ({ response, body: await readJson(response) }));
  const [internalRaceResult, publicRaceResult] = await Promise.all([
    internalRace,
    publicRace,
  ]);
  const raceStatuses = [
    internalRaceResult.response.status,
    publicRaceResult.response.status,
  ].sort((leftStatus, rightStatus) => leftStatus - rightStatus);
  const raceLoser =
    internalRaceResult.response.status === 409
      ? internalRaceResult.body
      : publicRaceResult.body;
  check(
    "simultaneous public/internal slot claim yields one success and one conflict",
    raceStatuses[0] === 200 &&
      raceStatuses[1] === 409 &&
      String(raceLoser.code ?? "") === "SLOT_TAKEN",
    JSON.stringify({
      internal: internalRaceResult.response.status,
      public: publicRaceResult.response.status,
      loserCode: raceLoser.code,
    }),
  );

  const bookedResponse = await fetch(`${BASE}/api/booking/${left.token}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      date: day.date,
      time: originalSlot,
      locationId: left.locationId,
      serviceId: left.serviceId,
      staffId: left.staffId,
      name: "Universal Client",
      phone: "+306900000001",
      email: "universal-client@example.test",
      notes: "No vehicle is involved in this booking.",
    }),
  });
  const booked = await readJson(bookedResponse);
  check("public booking succeeds without vehicle data", bookedResponse.ok && String(booked.reference ?? "").startsWith("APT-"), JSON.stringify(booked));

  const pageData = await rpc(left.cookie, "pageData.getAppointmentsPageData", {});
  const appointments = (pageData.appointments ?? []) as JsonObject[];
  check("authenticated session receives the public appointment", appointments.some((appointment) => appointment.publicId === booked.reference || appointment.id === booked.reference));
  check(
    "authenticated session receives the closure separately from appointments",
    appointments.some(
      (appointment) => appointment.publicId === closureId && appointment.source === "closure",
    ),
  );
  const metrics = (pageData.metrics ?? {}) as JsonObject;
  const regularUpcomingCount = appointments.filter((appointment) => {
    if (appointment.source === "closure") return false;
    if (!["scheduled", "confirmed", "in_progress"].includes(String(appointment.status ?? "scheduled"))) return false;
    const start = new Date(String(appointment.scheduledStart ?? ""));
    const now = new Date();
    const weekEnd = new Date(now);
    weekEnd.setDate(weekEnd.getDate() + 7);
    return Number.isFinite(start.getTime()) && start >= now && start < weekEnd;
  }).length;
  check(
    "appointment metrics exclude closures",
    Number(metrics.upcomingThisWeek ?? -1) === regularUpcomingCount,
  );

  const wrongTenantPageData = await rpc(right.cookie, "pageData.getAppointmentsPageData", {});
  const wrongTenantAppointments = (wrongTenantPageData.appointments ?? []) as JsonObject[];
  check("organization B cannot see organization A appointment", !wrongTenantAppointments.some((appointment) => appointment.publicId === booked.reference || appointment.id === booked.reference));
}

try {
  if (process.env.CLEANUP_ONLY === "1") {
    await cleanup();
    console.log(`cleaned authenticated booking fixtures for stamp ${STAMP}`);
  } else {
    await cleanup();
    const fixtures = [await createFixture(0), await createFixture(1)];
    await createCollaborator(fixtures[0].orgId);
    await validate(fixtures);
    console.log(
      `FIXTURE_JSON=${JSON.stringify(
        fixtures.map(({ cookie: _cookie, password: _password, ...fixture }) => fixture),
      )}`,
    );
    console.log(`COLLABORATOR_EMAIL=${COLLABORATOR_EMAIL}`);
    if (process.env.KEEP_FIXTURES !== "1") await cleanup();
  }
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
  if (process.env.KEEP_FIXTURES !== "1") await cleanup().catch(() => undefined);
} finally {
  await pool.end();
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
