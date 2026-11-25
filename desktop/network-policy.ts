// The desktop shell's network policy: nothing leaves the computer through LM
// Korvin. Pages may load only the app's own files (the Content Security
// Policy), the session cancels every request not addressed to the app, every
// permission but the camera (barcode scanning) is refused, and no spellchecker
// dictionary is downloaded.
import type { MediaAccessPermissionRequest, Session } from "electron";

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
    callback(
      permission === "media" &&
        fromApp(details.requestingUrl) &&
        mediaTypes.length > 0 &&
        mediaTypes.every((type) => type === "video"),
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
  if (process.platform !== "darwin") {
    session.setSpellCheckerEnabled(false);
    session.setSpellCheckerLanguages([]);
    session.setSpellCheckerDictionaryDownloadURL(`${origin}/no-spellcheck-dictionaries/`);
  }
}

/** Windows and Linux windows run without the spellchecker (see applyNetworkPolicy). */
export const SPELLCHECK = process.platform === "darwin";
