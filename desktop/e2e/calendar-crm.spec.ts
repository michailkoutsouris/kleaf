// The calendar and CRM in the desktop window, on the business file (ticket
// "Calendar and CRM on SQLite; staff timeline removed").
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { holdToConfirm, answerSaveDialog, createBusinessFile, goTo, launch, workspace } from "./app";

let space: Awaited<ReturnType<typeof workspace>>;
let app: ElectronApplication | undefined;

test.beforeEach(async () => {
  space = await workspace();
});
test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  app = undefined;
  await space.cleanup();
});

/** The calendar page in its Agenda view, which lists every event of the week whatever its time of day. */
async function openCalendar(page: Page) {
  await page.evaluate(() => localStorage.setItem("kleaf_operations_calendar_view", "listWeek"));
  await goTo(page, "/operations/calendar");
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
}

async function openEvent(page: Page, title: string) {
  // An event that runs past midnight has a row on each of its two days.
  await page.locator(".fc-list-event").filter({ hasText: title }).first().click();
  return page.getByRole("dialog", { name: title });
}

test("the owner adds, edits and deletes events and local calendars, sees them in History and exports the calendar", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "Calendar Test.kleaf"));
  await openCalendar(page);
  await expect(page.getByRole("radio", { name: /Timeline/ })).toHaveCount(0);

  // An event on a new local calendar.
  await page.getByRole("button", { name: "Add Event" }).first().click();
  let dialog = page.getByRole("dialog", { name: "Add Event" });
  await dialog.getByPlaceholder("Event title").fill("Team meeting");
  // The new calendar's form opens as a pane beside the event form, and the event takes it.
  await page.getByRole("button", { name: "New Calendar" }).click();
  await page.getByRole("textbox", { name: /Calendar name/ }).fill("Workshop");
  await page.getByRole("button", { name: "Add calendar" }).click();
  await expect(page.getByRole("button", { name: "Add calendar" })).toBeHidden();
  await dialog.getByRole("button", { name: "Add Event" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".fc-list-event").filter({ hasText: "Team meeting" }).first()).toBeVisible();

  dialog = await openEvent(page, "Team meeting");
  await expect(dialog.getByText("Workshop").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Edit" }).click();
  dialog = page.getByRole("dialog", { name: "Edit Event" });
  await dialog.getByPlaceholder("Event title").fill("Team sync");
  await dialog.getByRole("button", { name: "Update Event" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".fc-list-event").filter({ hasText: "Team sync" }).first()).toBeVisible();

  // The local calendar is renamed; it cannot be deleted while the event is on it.
  await page.getByRole("button", { name: "Local calendars" }).click();
  let calendars = page.getByRole("dialog", { name: "Local calendars" });
  await expect(calendars.getByRole("listitem")).toHaveText(["Workshop"]);
  await calendars.getByRole("button", { name: "Edit calendar" }).click();
  const form = page.getByRole("dialog", { name: "Edit calendar" });
  await form.getByLabel(/Calendar name/).fill("Garage");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  calendars = page.getByRole("dialog", { name: "Local calendars" });
  await expect(calendars.getByRole("listitem")).toHaveText(["Garage"]);
  await calendars.getByRole("button", { name: "Delete calendar" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm.getByText("1 × calendar event")).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await confirm.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Local calendars" }).getByRole("button", { name: "Close", exact: true }).click();

  // The calendar file holds the visible events, saved where the native dialog says.
  await page.getByRole("button", { name: "Export Calendar" }).click();
  const exportDialog = page.getByRole("dialog", { name: "Export Calendar" });
  await exportDialog.getByRole("switch", { name: "Separate files" }).click();
  const icsPath = join(space.dir, "exported.ics");
  await answerSaveDialog(app, icsPath);
  await exportDialog.getByRole("button", { name: "Export" }).click();
  await expect.poll(() => readFile(icsPath, "utf8").catch(() => "")).toContain("END:VCALENDAR");
  const ics = await readFile(icsPath, "utf8");
  expect(ics).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
  expect(ics).toContain("SUMMARY:Team sync\r\n");
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);

  // Deleting the event frees the calendar, which is then deleted; another is added.
  dialog = await openEvent(page, "Team sync");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  await holdToConfirm(page.getByRole("alertdialog").getByRole("button", { name: "Hold to delete" }));
  await expect(page.locator(".fc-list-event").filter({ hasText: "Team sync" })).toHaveCount(0);
  await page.getByRole("button", { name: "Local calendars" }).click();
  await page.getByRole("dialog", { name: "Local calendars" }).getByRole("button", { name: "Delete calendar" }).click();
  await holdToConfirm(page.getByRole("alertdialog").getByRole("button", { name: "Hold to delete" }));
  calendars = page.getByRole("dialog", { name: "Local calendars" });
  await expect(calendars.getByText("No local calendars yet.")).toBeVisible();
  await calendars.getByRole("button", { name: "Add calendar" }).click();
  const added = page.getByRole("dialog", { name: "Add calendar" });
  await added.getByLabel(/Calendar name/).fill("Deliveries");
  await added.getByRole("button", { name: "Add calendar" }).click();
  await expect(page.getByRole("dialog", { name: "Local calendars" }).getByRole("listitem")).toHaveText(["Deliveries"]);

  // History shows each change from the desktop app; undoing the deletions brings the calendar and its event back.
  await goTo(page, "/operations/history");
  const entry = (label: string) =>
    page
      .locator("div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .filter({ has: page.getByRole("button", { name: "Reverse" }) })
      .last();
  await expect(page.getByText("Created · Calendar event", { exact: true })).toBeVisible();
  await expect(page.getByText("Updated · Calendar", { exact: true })).toBeVisible();
  await expect(page.getByText("Desktop app").first()).toBeVisible();
  for (const label of ["Deleted · Calendar", "Deleted · Calendar event"]) {
    await entry(label).getByRole("button", { name: "Reverse" }).click();
    const reverse = page.getByRole("alertdialog", { name: "Reverse action?" });
    await holdToConfirm(reverse.getByRole("button", { name: "Hold to reverse" }));
    await expect(reverse).toBeHidden();
  }
  const data = await page.evaluate(() =>
    fetch("/api/rpc/calendar.listCalendarPageData", { method: "POST", body: "{}" }).then((r) => r.json()),
  );
  const garage = data.calendars.find((c: { title: string }) => c.title === "Garage");
  expect(data.events.map((e: { title: string; calendarId: string }) => [e.title, e.calendarId])).toEqual([["Team sync", garage?.id]]);
});

test("the owner works a lead through the pipeline to a customer", async () => {
  let page: Page;
  ({ app, page } = await launch(space.userData));
  await createBusinessFile(app, page, join(space.dir, "CRM Test.kleaf"));
  await goTo(page, "/operations/crm");

  await page.getByRole("button", { name: "New lead" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New lead" });
  await dialog.getByLabel(/Title/).fill("Fleet service contract");
  await dialog.getByLabel("Contact name").fill("Kostas P.");
  await dialog.getByLabel("Company").fill("TransHellas");
  await dialog.getByRole("button", { name: "Create lead" }).click();
  await expect(dialog).toBeHidden();

  const stage = (name: string) => page.getByRole("region", { name });
  const card = page.locator("[data-lead-id]").filter({ hasText: "Fleet service contract" });
  await expect(stage("New").locator("[data-lead-id]")).toHaveCount(1);
  for (const next of ["Contacted", "Offer"]) {
    await card.dragTo(stage(next));
    await expect(stage(next).locator("[data-lead-id]")).toHaveCount(1);
  }

  await card.getByRole("button", { name: "New activity" }).click();
  const activity = page.getByRole("dialog", { name: "New activity" });
  await activity.getByLabel("What happened?").fill("Discussed pricing");
  await activity.getByRole("button", { name: "Log activity" }).click();
  await expect(activity).toBeHidden();

  // Winning the lead converts it into a customer.
  await card.dragTo(stage("Won"));
  await expect(page.getByText("Lead won!").first()).toBeVisible();
  await expect(stage("Won").locator("[data-lead-id]")).toHaveCount(1);
  const customers = await page.evaluate(() =>
    fetch("/api/rpc/customers.listCustomers", { method: "POST", body: "{}" }).then((r) => r.json()),
  );
  expect(customers.map((c: { fullName: string; companyName: string }) => [c.fullName, c.companyName])).toEqual([
    ["Kostas P.", "TransHellas"],
  ]);

  // A click on the card opens its activity log.
  await card.getByRole("heading").click();
  const timeline = page.getByRole("dialog").filter({ hasText: "Activity log" });
  await expect(timeline.getByText("Discussed pricing")).toBeVisible();
  await expect(timeline.getByText(/offer → won/)).toBeVisible();
});
