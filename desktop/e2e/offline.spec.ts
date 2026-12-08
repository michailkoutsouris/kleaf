// The offline guarantee at the desktop shell: nothing leaves the computer
// through kleaf. With KLEAF_APP set they drive the packaged test build
// (Seam 3), which CI runs with all outbound traffic blocked and monitored.
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { pdfText } from "../../src/test/pdf-text";

import { holdToConfirm, addCustomer, answerBackupFolderStep, answerOpenDialog, answerSaveDialog, appProcesses, clickMenu, createBusinessFile, goTo, internetSockets, launch, mutate, PASSPHRASE, rowAction, rpc, unlock, workspace } from "./app";

/** A business profile complete enough to issue business documents under the Greek preset (a fabricated, checksum-valid tax ID). */
const PROFILE = { companyName: "Kleaf Workshop", taxId: "094014201", street: "Ermou", streetNumber: "1", city: "Athens", postalCode: "10563" };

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
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();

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
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();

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
  await expect(page.getByRole("heading", { name: "Your router can take the day off." })).toBeVisible();
  const before = await app.evaluate(({ clipboard }) => clipboard.readText());

  try {
    expect(
      await page.evaluate(() => navigator.clipboard.writeText("From the window").then(() => "written", (e: Error) => e.name)),
    ).toBe("NotAllowedError");
    await page.evaluate(() => (window as never as { kleafDesktop: { copyText(t: string): Promise<void> } }).kleafDesktop.copyText("LOC-COPY1"));
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe("LOC-COPY1");
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before);
  }
});

test("Report an issue opens the public tracker's new-issue page in the system browser, with the app version", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Report Test.kleaf"));
  await app.evaluate(({ shell }) => {
    const opened: string[] = ((globalThis as never as { opened: string[] }).opened = []);
    shell.openExternal = (async (url: string) => void opened.push(url)) as never;
  });
  const opened = () => app!.evaluate(() => (globalThis as never as { opened: string[] }).opened);

  await goTo(page, "/settings/organization?tab=settings-about");
  const about = page.getByRole("region", { name: "About kleaf" });
  await expect(about).toContainText("https://github.com/michailkoutsouris/kleaf/releases");
  const version = (await about.locator("[data-settings-row]", { hasText: /^Version/ }).locator(":scope > :last-child").textContent())!;
  expect(version).not.toBe("");

  await page.getByRole("button", { name: "Report an issue" }).click();
  await expect.poll(opened).toHaveLength(1);
  const url = new URL((await opened())[0]);
  expect(`${url.origin}${url.pathname}`).toBe("https://github.com/michailkoutsouris/kleaf/issues/new");
  expect(url.searchParams.get("body")).toContain(`kleaf version: ${version}`);
  expect(app.windows()).toHaveLength(1); // no window of the app showed the page
});

/** Files under `dir` holding `text`, as UTF-8 or UTF-16 (Chromium's storage uses both). */
async function filesContaining(dir: string, text: string) {
  const needles = [Buffer.from(text, "utf8"), Buffer.from(text, "utf16le")];
  const found: string[] = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const bytes = await readFile(path).catch(() => Buffer.alloc(0));
    if (needles.some((needle) => bytes.includes(needle))) found.push(path);
  }
  return found;
}

test("after a session that saves and searches customers, the app's browser profile holds no text from the records", async () => {
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Marker Test.kleaf"));
  await goTo(page, "/operations/customers");
  await addCustomer(page, "Plaintextmarker Qx7Vw Customer");
  // The command palette remembers what was searched (SPE-2): it must keep it in memory only.
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog");
  await palette.getByRole("searchbox").fill("Plaintextmarker Qx7Vw");
  await expect(palette.getByText("Plaintextmarker Qx7Vw Customer")).toBeVisible();
  await page.keyboard.press("Enter");
  // The scan does see what a window keeps in the profile: this control value is written to localStorage.
  await page.evaluate(() => localStorage.setItem("scan-control", "Scancontrol Kd4Rp"));
  await app.close();
  app = undefined;

  expect(await filesContaining(space.userData, "Scancontrol Kd4Rp")).not.toEqual([]);
  expect(await filesContaining(space.userData, "Plaintextmarker Qx7Vw")).toEqual([]);
});

/**
 * Watches every outbound connection attempt of the app while `run` runs: Chromium's
 * network log covers every request, host lookup and socket of Chromium's network stack
 * in every process, and sampling the app's processes' internet sockets covers Node
 * (the main process and the local service), which bypasses that stack.
 * shortcut: sampling misses a Node socket that opens and closes between two samples;
 * the packaged suite's blocked-egress run (desktop/e2e/offline-run.ts) is the complete check.
 */
async function outboundAttempts(run: (app: ElectronApplication, page: Page) => Promise<void>) {
  const netLogPath = join(space.dir, "net-log.json");
  ({ app, page } = await launch(space.userData, {}, [`--log-net-log=${netLogPath}`]));
  const watched = app;
  const sockets = new Set<string>();
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      const pids = (await appProcesses(watched).catch(() => [])).map((p) => p.pid);
      if (pids.length) for (const socket of internetSockets(pids)) if (!/^(127(\.\d+){3}|\[::1\]):\d+$/.test(socket.split(" ")[1])) sockets.add(socket);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  })();
  try {
    await run(app, page);
  } finally {
    sampling = false;
    await sampler;
    await app.close();
    app = undefined;
  }

  const log: NetLog = JSON.parse(await readFile(netLogPath, "utf8"));
  const source = Object.fromEntries(Object.entries(log.constants.logSourceType).map(([name, id]) => [id, name]));
  // Each kind of network source once, and with its address where the log has one, so a failure says what was asked for.
  const network = log.events
    .map((event) => ({ type: source[event.source.type] ?? String(event.source.type), url: event.params?.url }))
    .filter(({ type }) => /URL_REQUEST|SOCKET|HOST_RESOLVER|DNS|CONNECT_JOB|HTTP_STREAM|WEBSOCKET|QUIC_SESSION$/.test(type))
    .map(({ type, url }) => (url ? `${type} ${url}` : type));
  const withAddress = new Set(network.filter((entry) => entry.includes(" ")).map((entry) => entry.split(" ")[0]));
  // Not outbound: a request for the app's own origin. Linux asks for its spellchecker dictionary once at the
  // address the network policy gave it, which is under that origin and reaches no host (desktop/network-policy.ts).
  const outbound = (entry: string) => !entry.startsWith("URL_REQUEST app://kleaf/") && (entry.includes(" ") || !withAddress.has(entry));
  return { network: [...new Set(network)].filter(outbound), sockets: [...sockets] };
}

type NetLog = {
  constants: { logSourceType: Record<string, number> };
  events: Array<{ source: { type: number }; params?: { url?: string } }>;
};

test("the traffic monitor notices a host lookup in Chromium and an internet socket in Node", async () => {
  const seen = await outboundAttempts(async (app) => {
    await expect(app.evaluate(({ session }) => session.defaultSession.resolveHost("localhost").then(() => "resolved"))).resolves.toBe("resolved");
    // Binding a UDP socket opens it on every interface without sending anything.
    await app.evaluate(async () => {
      const socket = process.getBuiltinModule("node:dgram").createSocket("udp4");
      await new Promise<void>((resolve) => socket.bind(0, "0.0.0.0", resolve));
      setTimeout(() => socket.close(), 1_000);
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
  });

  expect(seen.network).toEqual(expect.arrayContaining([expect.stringMatching(/HOST_RESOLVER/)]));
  expect(seen.sockets).toEqual(expect.arrayContaining([expect.stringMatching(/^UDP \*:\d+$/)]));
});

test("a run through first run, unlock, a customer save, typing, printing, About, a backup and a restore attempts no outbound connection", async () => {
  const refused: string[] = [];
  const seen = await outboundAttempts(async (app, page) => {
    page.on("console", (message) => {
      if (/Content Security Policy/i.test(message.text())) refused.push(message.text());
    });

    const folder = join(space.dir, "Backup drive");
    await mkdir(folder);
    await createBusinessFile(app, page, join(space.dir, "Egress Test.kleaf"), folder);
    await clickMenu(app, "lock");
    await unlock(page);
    await expect(page).toHaveURL(/^app:\/\/kleaf\/dashboard/);

    await goTo(page, "/operations/customers");
    await addCustomer(page, "Egress Check Customer");
    // Typing, misspellings included, is when a spellchecker would fetch its dictionaries.
    await page.getByRole("button", { name: "Add Customer" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add Customer" });
    await dialog.getByLabel(/full name/i).pressSequentially("Typed custmer naem wiht mispellings", { delay: 20 });
    await page.waitForTimeout(1_000);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // Printing: list the printers and render the page as the print path does, to PDF, so no paper comes out.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getPrintersAsync());
    const printed = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({})).length,
    );
    expect(printed).toBeGreaterThan(1_000);

    await goTo(page, "/settings/organization?tab=settings-about");
    await expect(page.getByRole("region", { name: "About kleaf" })).toContainText("releases");

    // Back up, then restore that backup into a new business file.
    await goTo(page, "/settings/organization?tab=settings-security");
    const backups = page.getByRole("region", { name: "Backups" });
    await backups.getByRole("button", { name: "Back up now" }).click();
    await expect(backups.getByText(/^Succeeded .*\(on demand\)$/)).toBeVisible(); // not the lock's automatic one
    await backups.getByRole("button", { name: "Restore a backup" }).click();
    const [backup] = (await readdir(folder)).filter((name) => !name.includes("automatic")); // the lock wrote one
    await answerOpenDialog(app, join(folder, backup));
    await page.getByRole("button", { name: "Choose backup file" }).click();
    await page.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
    await answerSaveDialog(app, join(space.dir, "Egress Restored.kleaf"));
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await answerBackupFolderStep(app, page);
    await goTo(page, "/operations/customers");
    await expect(page.getByText("Egress Check Customer").first()).toBeVisible();
    await page.waitForTimeout(1_000);
  });

  expect(seen).toEqual({ network: [], sockets: [] });
  expect(refused).toEqual([]); // the app itself runs within its Content Security Policy
});

test("an appointment confirmation is saved as a PDF, sent as an email draft and printed, attempting no outbound connection", async () => {
  const seen = await outboundAttempts(async (app, page) => {
    await createBusinessFile(app, page, join(space.dir, "Confirmation Test.kleaf"));
    const location = await mutate(page, "locations.upsertLocation", { name: "Studio", type: "office" });
    const topic = await mutate(page, "catalog.upsertCatalogItem", {
      customName: "Consultation",
      defaultPrice: 50,
      itemType: "service",
      unitLabel: "service",
      appointmentDurationMinutes: 60,
      manualTemplate: { categoryCode: "96.02", categoryLabel: "Personal services", templateName: "Consultation" },
    });
    const staff = await mutate(page, "personnel.upsertPersonnel", {
      firstName: "Alex",
      lastName: "Staff",
      employmentType: "full_time",
      employmentStatus: "active",
      locationId: location.publicId,
    });
    const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Μαρία Παπαδοπούλου", email: "maria@example.test", country: "GRC" });
    const tomorrow = new Date(Date.now() + 86_400_000);
    const day = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    await mutate(page, "serviceAppointments.upsertServiceAppointment", {
      personnelId: staff.publicId,
      serviceId: topic.id,
      customerId: customer.publicId,
      scheduledStart: `${day}T10:00`,
      scheduledEnd: `${day}T11:00`,
      status: "scheduled",
      appointmentType: "service",
    });
    await app.evaluate(({ shell }) => {
      const record: { opened: string[]; revealed: string[] } = { opened: [], revealed: [] };
      (globalThis as never as { shell: typeof record }).shell = record;
      shell.openExternal = (async (url: string) => void record.opened.push(url)) as never;
      shell.showItemInFolder = ((path: string) => void record.revealed.push(path)) as never;
    });

    await page.evaluate(() => localStorage.setItem("kleaf:appointments:orario-schedule", JSON.stringify({ view: "list" })));
    await goTo(page, "/operations/appointments");
    await page.getByRole("button", { name: "Edit" }).first().click();
    const confirmation = page.getByRole("dialog", { name: "Edit Appointment" }).getByRole("group", { name: "Appointment confirmation" });

    // Save PDF: a download, written where the native save dialog says.
    const saved = join(space.dir, "Confirmation.pdf");
    await answerSaveDialog(app, saved);
    await confirmation.getByRole("button", { name: "Save PDF" }).click();
    await expect.poll(() => readFile(saved).then((bytes) => bytes.subarray(0, 5).toString(), () => "")).toBe("%PDF-");

    // Email draft: the PDF saved where the person chose, a mailto draft to the customer, the file revealed.
    const drafted = join(space.dir, "Draft attachment.pdf");
    await answerSaveDialog(app, drafted);
    await confirmation.getByRole("button", { name: "Email draft" }).click();
    await expect(page.getByText("The document was saved and a draft opened in your mail app.")).toBeVisible();
    expect((await readFile(drafted)).subarray(0, 5).toString()).toBe("%PDF-");
    const { opened, revealed } = await app.evaluate(() => (globalThis as never as { shell: { opened: string[]; revealed: string[] } }).shell);
    expect(revealed).toEqual([drafted]);
    expect(opened).toHaveLength(1);
    const mailto = new URL(opened[0]);
    expect(mailto.protocol).toBe("mailto:");
    expect(mailto.pathname).toBe("maria@example.test");
    expect(mailto.searchParams.get("subject")).toMatch(/^Appointment confirmation · /);
    expect(mailto.searchParams.get("body")).toContain("Hello Μαρία Παπαδοπούλου,");
    expect(mailto.searchParams.get("body")).toContain("Appointment topic: Consultation");

    // Print: Chromium's print path shows the confirmation sheet alone.
    await page.evaluate(() => {
      window.print = () => {
        const sheet = document.querySelector(".kleaf-print-only");
        document.body.setAttribute("data-printed", sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "");
      };
    });
    await confirmation.getByRole("button", { name: "Print" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-printed", /Appointment confirmation.*Μαρία Παπαδοπούλου.*Consultation.*Alex Staff/);
    await expect(page.locator(".kleaf-print-only")).toHaveCount(0);
    await page.waitForTimeout(1_000);
  });

  expect(seen).toEqual({ network: [], sockets: [] });
});

test("a sale recorded in the window takes stock, and its payment reminder is a letter saved for an email draft and printed, attempting no outbound connection", async () => {
  const seen = await outboundAttempts(async (app, page) => {
    await createBusinessFile(app, page, join(space.dir, "Sales Test.kleaf"));
    // A call to a module not on the business file yet answers 501; anything else failing is a fault.
    const failures: string[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
        failures.push(`${response.status()} ${response.url()}`);
      }
    });
    await mutate(page, "locations.upsertLocation", { name: "Workshop", type: "garage" });
    const steel = await mutate(page, "inventory.upsertInventoryItem", { sku: "STEEL", name: "Steel", currentStock: 100 });
    const widget = await mutate(page, "catalog.upsertCatalogItem", {
      customName: "Widget",
      defaultPrice: 10,
      itemType: "product",
      isMadeInHouse: true,
      manualTemplate: { templateName: "Widget" },
    });
    await mutate(page, "productComponents.upsertProductComponent", { productId: widget.id, inventoryItemId: steel.id, quantityRequired: 2 });
    await mutate(page, "customers.upsertCustomer", { fullName: "Acme Ltd", email: "ar@acme.example", country: "GBR" });

    // Record an unpaid sale of 3 widgets through the sale dialog.
    await goTo(page, "/operations/sales");
    await page.getByRole("button", { name: "Record Sale" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Record Customer Sale" });
    const choose = async (combobox: string, option: string | RegExp) => {
      await dialog.getByRole("combobox", { name: combobox }).click();
      await page.getByRole("option", { name: option, exact: true }).click();
    };
    // The customer picker's rows carry the contact details after the name.
    await choose("Customer", /^Acme Ltd\b/);
    await choose("Payment Status", "Unpaid (on credit)");
    // The dialog starts with one empty line.
    await choose("Catalog item *", /^Widget/);
    await expect(dialog.getByRole("combobox", { name: "Catalog item *" })).toHaveText("Widget");
    await dialog.getByRole("spinbutton").first().fill("3");
    await dialog.getByRole("button", { name: "Add Sale" }).click();
    await expect(dialog).toBeHidden();
    expect((await rpc(page, "inventory.getInventoryItem", { id: steel.id })).currentStock).toBe(94);
    const history = (await rpc(page, "activity.list")).entries.filter((e: { entityType: string }) => e.entityType === "customer_sale");
    expect(history.map((e: { action: string; changeSource: string }) => [e.action, e.changeSource])).toEqual([["create", "desktop"]]);

    // The receivables row, and its payment reminder.
    await app.evaluate(({ shell }) => {
      const record: { opened: string[]; revealed: string[] } = { opened: [], revealed: [] };
      (globalThis as never as { shell: typeof record }).shell = record;
      shell.openExternal = (async (url: string) => void record.opened.push(url)) as never;
      shell.showItemInFolder = ((path: string) => void record.revealed.push(path)) as never;
    });
    await page.getByRole("tab", { name: /Receivables/ }).click(); // what is owed is a tab away from the ledger
    await page.getByRole("row").filter({ hasText: "Acme Ltd" }).getByRole("button", { name: "Payment reminder" }).click();
    const reminder = page.getByRole("dialog", { name: "Payment reminder" });
    // In the business currency, which the business country's preset chose.
    const subject = /^Payment reminder: \D*30\.00\D* outstanding$/;
    await expect(reminder.getByText(subject)).toBeVisible();

    // Email draft: the letter's PDF saved where the person chose, a mailto draft to the customer, nothing sent.
    const drafted = join(space.dir, "Reminder attachment.pdf");
    await answerSaveDialog(app, drafted);
    await reminder.getByRole("button", { name: "Email draft" }).click();
    await expect(page.getByText("The document was saved and a draft opened in your mail app.")).toBeVisible();
    expect((await readFile(drafted)).subarray(0, 5).toString()).toBe("%PDF-");
    const { opened } = await app.evaluate(() => (globalThis as never as { shell: { opened: string[] } }).shell);
    expect(opened).toHaveLength(1);
    const mailto = new URL(opened[0]);
    expect(mailto.protocol).toBe("mailto:");
    expect(mailto.pathname).toBe("ar@acme.example");
    expect(mailto.searchParams.get("subject")).toMatch(subject);
    expect(mailto.searchParams.get("body")).toContain("Dear Acme Ltd,");

    // Print: Chromium's print path shows the letter alone.
    await page.evaluate(() => {
      window.print = () => {
        const sheet = document.querySelector(".kleaf-print-only");
        document.body.setAttribute("data-printed", sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "");
      };
    });
    await reminder.getByRole("button", { name: "Print" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-printed", /Acme Ltd.*Payment reminder: \D*30\.00\D* outstanding.*Dear Acme Ltd,/);
    await expect(page.locator(".kleaf-print-only")).toHaveCount(0);
    expect(failures).toEqual([]);
    await page.waitForTimeout(1_000);
  });

  expect(seen).toEqual({ network: [], sockets: [] });
});

test("a quote is saved as a PDF, sent as an email draft and printed, and accepted into a sale, attempting no outbound connection", async () => {
  const seen = await outboundAttempts(async (app, page) => {
    await createBusinessFile(app, page, join(space.dir, "Quote Test.kleaf"));
    await mutate(page, "locations.upsertLocation", { name: "Garden", type: "site" });
    await mutate(page, "businessProfile.saveBusinessProfile", { companyName: "Κήπος Παπαδόπουλος", city: "Athens" });
    const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Иван Петров", email: "ivan@example.test", country: "GRC" });
    const work = await mutate(page, "catalog.upsertCatalogItem", {
      customName: "Κηπουρική εργασία",
      defaultPrice: 100,
      vatRate: 24,
      itemType: "service",
      manualTemplate: { templateName: "Κηπουρική εργασία" },
    });
    const quote = await mutate(page, "quotes.upsertQuote", {
      customerId: customer.publicId,
      language: "en",
      validUntil: "2030-12-31",
      items: [{ catalogItemId: work.id, quantity: 2, unitPrice: 100, vatRate: 24 }],
    });
    await app.evaluate(({ shell }) => {
      const record: { opened: string[]; revealed: string[] } = { opened: [], revealed: [] };
      (globalThis as never as { shell: typeof record }).shell = record;
      shell.openExternal = (async (url: string) => void record.opened.push(url)) as never;
      shell.showItemInFolder = ((path: string) => void record.revealed.push(path)) as never;
    });

    expect(quote.documentNumber).toBe("QUO-00001");
    await goTo(page, "/operations/quotes");
    await page.getByRole("row").filter({ hasText: quote.documentNumber }).getByText(quote.documentNumber).click(); // the row opens the quote
    const forCustomer = page.getByRole("dialog").getByRole("group", { name: "For the customer" });

    // Save PDF: a download, written where the native save dialog says.
    const saved = join(space.dir, "Quote.pdf");
    await answerSaveDialog(app, saved);
    await forCustomer.getByRole("button", { name: "Save PDF" }).click();
    await expect.poll(() => readFile(saved).then((bytes) => bytes.subarray(0, 5).toString(), () => "")).toBe("%PDF-");

    // Email draft: the PDF saved where the person chose, a mailto draft to the customer naming the quote, the file revealed.
    const drafted = join(space.dir, "Quote attachment.pdf");
    await answerSaveDialog(app, drafted);
    await forCustomer.getByRole("button", { name: "Email draft" }).click();
    await expect(page.getByText("The document was saved and a draft opened in your mail app.")).toBeVisible();
    expect((await readFile(drafted)).subarray(0, 5).toString()).toBe("%PDF-");
    const { opened, revealed } = await app.evaluate(() => (globalThis as never as { shell: { opened: string[]; revealed: string[] } }).shell);
    expect(revealed).toEqual([drafted]);
    expect(opened).toHaveLength(1);
    const mailto = new URL(opened[0]);
    expect(mailto.protocol).toBe("mailto:");
    expect(mailto.pathname).toBe("ivan@example.test");
    // The quote's title is the Greek preset's, in the quote's own language.
    expect(mailto.searchParams.get("subject")).toBe("Quote / Pro-forma invoice QUO-00001 · Κήπος Παπαδόπουλος");
    expect(mailto.searchParams.get("body")).toContain("Hello Иван Петров,");
    expect(mailto.searchParams.get("body")).toContain("Please find attached our quote QUO-00001 for ");

    // Print: Chromium's print path shows the quote sheet alone.
    await page.evaluate(() => {
      window.print = () => {
        const sheet = document.querySelector(".kleaf-print-only");
        document.body.setAttribute("data-printed", sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "");
      };
    });
    await forCustomer.getByRole("button", { name: "Print" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-printed", /Quote \/ Pro-forma invoice QUO-00001.*Κήπος Παπαδόπουλος.*Иван Петров.*Κηπουρική εργασία/);
    await expect(page.locator(".kleaf-print-only")).toHaveCount(0);

    // The customer said yes: the owner accepts the quote with its own action, which records the sale.
    await page.keyboard.press("Escape");
    await rowAction(page, page.getByRole("row").filter({ hasText: quote.documentNumber }), /Accept & convert to sale/);
    await expect(page.getByText("Quote accepted")).toBeVisible();
    const [sale] = await rpc(page, "customerSales.listCustomerSales");
    expect(sale).toMatchObject({ customerId: customer.publicId, amount: 200, paymentStatus: "unpaid" });
    const history = (await rpc(page, "activity.list")).entries.filter((e: { entityType: string }) => ["quote", "customer_sale"].includes(e.entityType));
    const entries = history.map((e: { entityType: string; action: string; changeSource: string }) => [e.entityType, e.action, e.changeSource]);
    expect(entries).toHaveLength(3);
    expect(entries).toEqual(
      expect.arrayContaining([
        ["quote", "create", "desktop"],
        ["customer_sale", "create", "desktop"],
        ["quote", "update", "desktop"],
      ]),
    );
    await page.waitForTimeout(1_000);
  });

  expect(seen).toEqual({ network: [], sockets: [] });
});

/** The Greek preset's notice as a non-fiscal document prints it. */
const NOT_A_TAX_DOCUMENT = "ΔΕΝ ΑΠΟΤΕΛΕΙ ΦΟΡΟΛΟΓΙΚΟ ΣΤΟΙΧΕΙΟ / NOT A TAX DOCUMENT";

test("an invoice is saved as a PDF, printed and drafted as an email, its Latin, Greek and Cyrillic names drawn in the PDF, attempting no outbound connection", async () => {
  const seen = await outboundAttempts(async (app, page) => {
    await createBusinessFile(app, page, join(space.dir, "Invoice Test.kleaf"));
    // A call to a module not on the business file yet answers 501; anything else failing is a fault.
    const failures: string[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/") && response.status() >= 400 && response.status() !== 501) {
        failures.push(`${response.status()} ${response.url()}`);
      }
    });
    await mutate(page, "locations.upsertLocation", { name: "Workshop", type: "garage" });
    await mutate(page, "businessProfile.saveBusinessProfile", PROFILE);
    const customer = await mutate(page, "customers.upsertCustomer", { customerType: "business", fullName: "Иван Петров", email: "ivan@example.test", country: "BGR" });
    const lines = ["Widget repair", "Συντήρηση λέβητα", "Ремонт двигателя"];
    const items = [];
    for (const name of lines) {
      items.push(await mutate(page, "catalog.upsertCatalogItem", { customName: name, defaultPrice: 10, itemType: "service", manualTemplate: { templateName: name } }));
    }
    await mutate(page, "customerSales.upsertCustomerSale", {
      customerId: customer.publicId,
      date: "2026-11-02",
      paymentMethod: "cash",
      items: items.map((item) => ({ catalogItemId: item.id, quantity: 1, unitPrice: 10 })),
    });

    // Invoice the sale from the Sales page.
    await goTo(page, "/operations/sales");
    await page.getByRole("row").filter({ hasText: "Иван Петров" }).getByRole("button", { name: "Send for invoicing" }).click();
    await holdToConfirm(page.getByRole("dialog", { name: "Send for invoicing" }).getByRole("button", { name: "Hold to issue" }));
    await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();

    await goTo(page, "/operations/invoicing");
    const row = page.getByRole("row").filter({ hasText: "Иван Петров" });
    const names = ["Иван Петров", ...lines];

    // Save PDF: a download, written where the native save dialog says, every name drawn in the embedded font.
    const saved = join(space.dir, "Invoice.pdf");
    await answerSaveDialog(app, saved);
    await row.getByRole("button", { name: "Save PDF" }).click();
    await expect.poll(() => readFile(saved).then((bytes) => bytes.subarray(0, 5).toString(), () => "")).toBe("%PDF-");
    await expect.poll(async () => (await readFile(saved)).length).toBeGreaterThan(10_000); // written in full
    const { text, missing } = pdfText(await readFile(saved));
    expect(missing).toBe(0);
    for (const name of names) expect(text).toContain(name);
    expect(text).toContain("INV-00001");
    // A Greek-preset document is non-fiscal: the bilingual notice is on the saved file.
    expect(text).toContain(NOT_A_TAX_DOCUMENT);

    // Email draft: the PDF saved where the person chose, a mailto draft to the customer naming the invoice, the file revealed.
    await app.evaluate(({ shell }) => {
      const record: { opened: string[]; revealed: string[] } = { opened: [], revealed: [] };
      (globalThis as never as { shell: typeof record }).shell = record;
      shell.openExternal = (async (url: string) => void record.opened.push(url)) as never;
      shell.showItemInFolder = ((path: string) => void record.revealed.push(path)) as never;
    });
    const drafted = join(space.dir, "Draft attachment.pdf");
    await answerSaveDialog(app, drafted);
    await rowAction(page, row, "Email draft");
    await expect(page.getByText("The document was saved and a draft opened in your mail app.")).toBeVisible();
    expect(pdfText(await readFile(drafted)).text).toContain("Ремонт двигателя");
    const { opened, revealed } = await app.evaluate(() => (globalThis as never as { shell: { opened: string[]; revealed: string[] } }).shell);
    expect(revealed).toEqual([drafted]);
    expect(opened).toHaveLength(1);
    const mailto = new URL(opened[0]);
    expect(mailto.protocol).toBe("mailto:");
    expect(mailto.pathname).toBe("ivan@example.test");
    expect(mailto.searchParams.get("subject")).toMatch(/^\S.* INV-00001 — Kleaf Workshop$/);
    expect(mailto.searchParams.get("body")).toContain("Иван Петров");
    expect(mailto.searchParams.get("body")).toContain("INV-00001");

    // Print: Chromium's print path shows the invoice sheet alone.
    await page.evaluate(() => {
      window.print = () => {
        const sheet = document.querySelector(".kleaf-print-only");
        document.body.setAttribute("data-printed", sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "");
        // A copy stays on the page, for the test to render through the print path itself.
        if (sheet) document.body.append(Object.assign(sheet.cloneNode(true), { id: "printed-copy" }));
      };
    });
    await rowAction(page, row, "Print");
    await expect(page.locator("body")).toHaveAttribute("data-printed", /INV-00001/);
    const printed = (await page.locator("body").getAttribute("data-printed"))!;
    for (const name of [...names, NOT_A_TAX_DOCUMENT]) expect(printed).toContain(name);
    await expect(page.locator(".kleaf-print-only:not(#printed-copy)")).toHaveCount(0);
    const paper = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({})).toString("base64"),
    );
    const onPaper = pdfText(Buffer.from(paper, "base64")).text;
    for (const name of [...names, NOT_A_TAX_DOCUMENT]) expect(onPaper).toContain(name);
    await page.evaluate(() => document.getElementById("printed-copy")?.remove());

    // A credit note against it, and both documents in History from the desktop app.
    await rowAction(page, row, "Issue credit note");
    await holdToConfirm(page.getByRole("alertdialog", { name: "Issue credit note?" }).getByRole("button", { name: "Hold to issue credit note" }));
    await expect(page.getByText("Credit note issued")).toBeVisible();
    const history = (await rpc(page, "activity.list")).entries.filter((e: { entityType: string }) => e.entityType === "invoice");
    expect(history.map((e: { action: string; entityLabel: string; changeSource: string }) => [e.action, e.entityLabel, e.changeSource])).toEqual([
      ["create", "CRN-00001", "desktop"],
      ["create", "INV-00001", "desktop"],
    ]);
    expect(failures).toEqual([]);
    await page.waitForTimeout(1_000);
  });

  expect(seen).toEqual({ network: [], sockets: [] });
});

test("a receipt, a delivery note and a credit note are each saved as a PDF, printed and drafted as an email, attempting no outbound connection", async () => {
  const seen = await outboundAttempts(async (app, page) => {
    await createBusinessFile(app, page, join(space.dir, "Documents Test.kleaf"));
    await mutate(page, "locations.upsertLocation", { name: "Workshop", type: "garage" });
    await mutate(page, "businessProfile.saveBusinessProfile", PROFILE);
    const customer = await mutate(page, "customers.upsertCustomer", { fullName: "Мария Иванова", email: "maria@example.test", country: "GRC" });
    const item = await mutate(page, "catalog.upsertCatalogItem", { customName: "Επισκευή λέβητα", defaultPrice: 50, itemType: "service", manualTemplate: { templateName: "Επισκευή λέβητα" } });
    await mutate(page, "customerSales.upsertCustomerSale", {
      customerId: customer.publicId,
      date: "2026-11-02",
      paymentMethod: "cash",
      items: [{ catalogItemId: item.id, quantity: 1, unitPrice: 50 }],
    });

    // The customer is an individual, so the Sales page's dialog pre-selects a receipt.
    await goTo(page, "/operations/sales");
    const sale = page.getByRole("row").filter({ hasText: "Мария Иванова" });
    await sale.getByRole("button", { name: "Send for invoicing" }).click();
    const invoicing = page.getByRole("dialog", { name: "Send for invoicing" });
    await expect(invoicing.getByRole("combobox", { name: "Document" })).toHaveText("Receipt");
    await holdToConfirm(invoicing.getByRole("button", { name: "Hold to issue" }));
    await expect(page.getByRole("dialog", { name: "Invoice created" })).toBeVisible();
    await page.keyboard.press("Escape");
    await rowAction(page, sale, "Issue delivery note");
    await page.getByRole("dialog", { name: "Issue delivery note" }).getByRole("button", { name: "Issue delivery note" }).click();
    await expect(page.getByText("Delivery note issued")).toBeVisible();

    await goTo(page, "/operations/invoicing");
    await rowAction(page, page.getByRole("row").filter({ hasText: "RCT-00001" }), "Issue credit note");
    await holdToConfirm(page.getByRole("alertdialog", { name: "Issue credit note?" }).getByRole("button", { name: "Hold to issue credit note" }));
    await expect(page.getByText("Credit note issued")).toBeVisible();

    await app.evaluate(({ shell }) => {
      const record: { opened: string[]; revealed: string[] } = { opened: [], revealed: [] };
      (globalThis as never as { shell: typeof record }).shell = record;
      shell.openExternal = (async (url: string) => void record.opened.push(url)) as never;
      shell.showItemInFolder = ((path: string) => void record.revealed.push(path)) as never;
    });
    await page.evaluate(() => {
      window.print = () => {
        const sheet = document.querySelector(".kleaf-print-only");
        document.body.setAttribute("data-printed", sheet?.parentElement === document.body ? (sheet.textContent ?? "") : "");
      };
    });

    // Each kind's title is the Greek preset's, in the document's language: the receipt took the
    // interface's (English), the delivery note was issued in Greek, the credit note takes its receipt's.
    for (const [number, title] of [
      ["RCT-00001", "Sales record"],
      ["DLN-00001", "Λίστα συσκευασίας"],
      ["CRN-00001", "Credit statement"],
    ]) {
      const row = page.getByRole("row").filter({ hasText: number });

      const saved = join(space.dir, `${number}.pdf`);
      await answerSaveDialog(app, saved);
      await row.getByRole("button", { name: "Save PDF" }).click();
      await expect.poll(async () => (await readFile(saved).catch(() => Buffer.alloc(0))).length).toBeGreaterThan(10_000);
      const { text, missing } = pdfText(await readFile(saved));
      expect(missing).toBe(0);
      for (const shown of [`${title} ${number}`, "Kleaf Workshop", "094014201", "Мария Иванова", "Επισκευή λέβητα"]) expect(text).toContain(shown);

      const drafted = join(space.dir, `${number} attachment.pdf`);
      await answerSaveDialog(app, drafted);
      await rowAction(page, row, "Email draft");
      await expect.poll(async () => (await readFile(drafted).catch(() => Buffer.alloc(0))).subarray(0, 5).toString()).toBe("%PDF-");
      const { opened, revealed } = await app.evaluate(() => (globalThis as never as { shell: { opened: string[]; revealed: string[] } }).shell);
      expect(revealed.at(-1)).toBe(drafted);
      const mailto = new URL(opened.at(-1)!);
      expect(mailto.protocol).toBe("mailto:");
      expect(mailto.pathname).toBe("maria@example.test");
      expect(mailto.searchParams.get("subject")).toContain(number);

      await rowAction(page, row, "Print");
      await expect(page.locator("body")).toHaveAttribute("data-printed", new RegExp(`${title} ${number}`));
      await expect(page.locator(".kleaf-print-only")).toHaveCount(0);
    }
    await page.waitForTimeout(1_000);
  });

  expect(seen).toEqual({ network: [], sockets: [] });
});

