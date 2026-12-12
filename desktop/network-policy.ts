// The desktop shell's network policy: nothing leaves the computer through
// kleaf but the update check. Pages may load only the app's own files (the
// Content Security Policy), the windows' session cancels every request not
// addressed to the app, every permission is refused but the camera (barcode
// scanning) and handing a contact's mailto:/tel: link to the person's own mail
// or phone app, and no spellchecker dictionary is downloaded. The update check
// runs in the main process on a session of its own, which reaches the update
// host's endpoints and nothing else, and only while the check is on (ADR-0004).
import type { MediaAccessPermissionRequest, Session } from "electron";

import { RELEASES_URL } from "../src/shared/project-links";

/** Deny by default: the app's own scripts, styles, fonts and images, and nothing remote. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'", // the PDF layout engine (yoga) is WebAssembly
  "style-src 'self' 'unsafe-inline'", // UI primitives inject <style> and style attributes
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** URL schemes that never reach the network: in-page data, and the built-in developer tools. */
const LOCAL_SCHEMES = ["data:", "blob:", "devtools:"];

/** Windows and Linux windows run without the spellchecker (see applyNetworkPolicy). */
export const SPELLCHECK = process.platform === "darwin";

/**
 * Applies the policy to `session`. `origin` is the app protocol's origin;
 * `files` is the file: URL prefix the app protocol itself reads its pages from.
 */
export function applyNetworkPolicy(session: Session, { origin, files }: { origin: string; files: string }) {
  const isLocal = (url: string) =>
    url.startsWith(`${origin}/`) || url.startsWith(files) || LOCAL_SCHEMES.some((scheme) => url.startsWith(scheme));
  session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !isLocal(details.url) }));

  const fromApp = (url: string | undefined) => url === origin || Boolean(url?.startsWith(`${origin}/`));
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const { mediaTypes = [] } = details as MediaAccessPermissionRequest;
    const { externalURL = "" } = details as { externalURL?: string };
    callback(
      (permission === "media" &&
        fromApp(details.requestingUrl) &&
        mediaTypes.length > 0 &&
        mediaTypes.every((type) => type === "video")) ||
        // A contact's email or phone link: the person's own mail or phone app opens it, nothing leaves through kleaf.
        (permission === "openExternal" && fromApp(details.requestingUrl) && /^(mailto|tel):/.test(externalURL)),
    );
  });
  session.setPermissionCheckHandler(
    (_contents, permission, requestingOrigin, details) =>
      permission === "media" && fromApp(requestingOrigin) && details.mediaType === "video",
  );
  session.setDevicePermissionHandler(() => false);

  // Windows and Linux would download Hunspell dictionaries from a Google CDN
  // (redirector.gvt1.com) as soon as a window starts, and that download comes
  // from the browser process, past the request block above: no spellchecker, no
  // dictionaries, and a download address that cannot reach the network.
  // macOS checks spelling with its own offline spellchecker.
  if (!SPELLCHECK) {
    session.setSpellCheckerEnabled(false);
    session.setSpellCheckerLanguages([]);
    session.setSpellCheckerDictionaryDownloadURL(`${origin}/no-spellcheck-dictionaries/`);
  }
}

/** The update host: GitHub, and the storage a release download redirects to. */
export const UPDATE_HOSTS = ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];

/** electron-updater's own session (its HTTP executor's partition). No window uses it. */
export const UPDATE_PARTITION = "electron-updater";

const RELEASES_PATH = new URL(RELEASES_URL).pathname;

/**
 * Whether `url` is one of the update host's endpoints: the project's release
 * feed and release files on github.com, and the release-asset storage GitHub
 * redirects their download to. `feed` is a test's local fake release feed.
 */
export function isUpdateRequest(url: string, feed?: string | null) {
  if (feed && url.startsWith(feed)) return true;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const { protocol, host, pathname, username, password } = parsed;
  if (protocol !== "https:" || username || password) return false;
  if (host === "github.com") return pathname === `${RELEASES_PATH}.atom` || pathname.startsWith(`${RELEASES_PATH}/`);
  return UPDATE_HOSTS.includes(host) && pathname.startsWith("/github-production-release-asset");
}

/** A test's fake release feed (KLEAF_UPDATE_FEED), honoured only on this computer's loopback. */
export const testFeed = (url: string | undefined) =>
  url && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\//.test(url) ? url : null;

/** Request headers that would tell this computer apart: electron-updater's per-install id, and the languages. */
const IDENTIFYING_HEADERS = /^(x-user-staging-id|accept-language)$/i;

/** The update session cancels every request `allows` refuses, and sends no identifying header. */
export function applyUpdatePolicy(session: Session, allows: (url: string) => boolean) {
  session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allows(details.url) }));
  session.webRequest.onBeforeSendHeaders((details, callback) =>
    callback({
      requestHeaders: Object.fromEntries(Object.entries(details.requestHeaders).filter(([name]) => !IDENTIFYING_HEADERS.test(name))),
    }),
  );
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
}
