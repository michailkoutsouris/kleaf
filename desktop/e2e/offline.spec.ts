// The offline guarantee at the desktop shell: nothing leaves the computer
// through LM Korvin. These become Seam 3 (packaged app) tests once the app is
// packaged.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { join } from "node:path";

import { createBusinessFile, launch, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;
let page: Page;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

test("the session cancels every request from a window to an address outside the app protocol", async () => {
  ({ app, page } = await launch(space.userData));
  // Lift the page's Content Security Policy, so only the session-level block stands in the way.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setBypassCSP", { enabled: true });
  await page.reload();
  const failed: Array<{ url: string; error?: string }> = [];
  page.on("requestfailed", (request) => failed.push({ url: request.url(), error: request.failure()?.errorText }));

  const fetched = await page.evaluate(() =>
    fetch("https://example.invalid/data.json").then(
      () => "loaded",
      (error) => String(error),
    ),
  );
  const image = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve("loaded");
        img.onerror = () => resolve("refused");
        img.src = "http://example.invalid/pixel.png";
      }),
  );

  expect([fetched, image]).toEqual([expect.stringContaining("Failed to fetch"), "refused"]);
  await expect
    .poll(() => failed)
    .toEqual(
      expect.arrayContaining([
        { url: "https://example.invalid/data.json", error: "net::ERR_BLOCKED_BY_CLIENT" },
        { url: "http://example.invalid/pixel.png", error: "net::ERR_BLOCKED_BY_CLIENT" },
      ]),
    );
});

test("the Content Security Policy refuses an injected inline script and a remote image", async () => {
  ({ app, page } = await launch(space.userData));
  await expect(page.getByRole("heading", { name: "Create your business file" })).toBeVisible();

  const outcome = await page.evaluate(async () => {
    const violations: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) =>
      violations.push(`${event.effectiveDirective} ${event.blockedURI}`),
    );
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.body.append(script);
    const image = await new Promise((resolve) => {
      const img = document.createElement("img");
      img.onload = () => resolve("loaded");
      img.onerror = () => resolve("refused");
      img.src = "https://example.invalid/pixel.png";
      document.body.append(img);
    });
    await new Promise((resolve) => setTimeout(resolve, 100)); // violation events are queued
    return { injected: (window as never as { injected?: boolean }).injected ?? null, image, violations };
  });

  expect(outcome).toEqual({
    injected: null,
    image: "refused",
    violations: expect.arrayContaining(["script-src-elem inline", "img-src https://example.invalid/pixel.png"]),
  });
});

test("the permission handler grants the camera and denies every other permission", async () => {
  // A fake camera and microphone, so the answer comes from the permission handler, not the hardware.
  ({ app, page } = await launch(space.userData, {}, ["--use-fake-device-for-media-stream"]));
  await expect(page.getByRole("heading", { name: "Create your business file" })).toBeVisible();

  const answers = await page.evaluate(async () => {
    const outcome = (request: () => Promise<unknown>) =>
      request().then(
        (result) => {
          (result as MediaStream | undefined)?.getTracks?.().forEach((track) => track.stop());
          return "granted";
        },
        (error: Error) => `denied (${error.name})`,
      );
    return {
      camera: await outcome(() => navigator.mediaDevices.getUserMedia({ video: true })),
      microphone: await outcome(() => navigator.mediaDevices.getUserMedia({ audio: true })),
      cameraAndMicrophone: await outcome(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true })),
      notifications: await Notification.requestPermission(),
      midi: await outcome(() => navigator.requestMIDIAccess()),
      clipboardRead: await outcome(() => navigator.clipboard.readText()),
      geolocation: (await navigator.permissions.query({ name: "geolocation" })).state,
    };
  });

  expect(answers).toEqual({
    camera: "granted",
    microphone: "denied (NotAllowedError)",
    cameraAndMicrophone: "denied (NotAllowedError)",
    notifications: "denied",
    midi: expect.stringMatching(/^denied/),
    clipboardRead: expect.stringMatching(/^denied/),
    geolocation: "denied",
  });
});

test("copying text goes through the shell, since the window itself may not write the clipboard", async () => {
  ({ app, page } = await launch(space.userData));
  await expect(page.getByRole("heading", { name: "Create your business file" })).toBeVisible();
  const before = await app.evaluate(({ clipboard }) => clipboard.readText());

  try {
    expect(
      await page.evaluate(() => navigator.clipboard.writeText("From the window").then(() => "written", (e: Error) => e.name)),
    ).toBe("NotAllowedError");
    await page.evaluate(() => (window as never as { korvinDesktop: { copyText(t: string): Promise<void> } }).korvinDesktop.copyText("LOC-COPY1"));
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe("LOC-COPY1");
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before);
  }
});

test("Report an issue opens the public tracker's new-issue page in the system browser, with the app version", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Report Test.korvin"));
  await app.evaluate(({ shell }) => {
    const opened: string[] = ((globalThis as never as { opened: string[] }).opened = []);
    shell.openExternal = (async (url: string) => void opened.push(url)) as never;
  });
  const opened = () => app!.evaluate(() => (globalThis as never as { opened: string[] }).opened);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: "About LM Korvin" }).click();
  const about = page.getByRole("dialog", { name: "About LM Korvin" });
  await expect(about).toContainText("https://github.com/michailkoutsouris/lm-korvin/releases");
  const version = (await about.locator("dd").first().textContent())!;
  expect(version).not.toBe("");
  await about.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: "Report an issue" }).click();
  await expect.poll(opened).toHaveLength(1);
  const url = new URL((await opened())[0]);
  expect(`${url.origin}${url.pathname}`).toBe("https://github.com/michailkoutsouris/lm-korvin/issues/new");
  expect(url.searchParams.get("body")).toContain(`LM Korvin version: ${version}`);
  expect(app.windows()).toHaveLength(1); // no window of the app showed the page
});
