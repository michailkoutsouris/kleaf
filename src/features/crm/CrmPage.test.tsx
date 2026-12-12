import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PageActionsProvider, usePageActions } from "@/context/PageActionsContext";
import { setLanguage, t } from "@/lib/i18n";
import { queryClient } from "@/lib/query-client";
import { holdToConfirm } from "@/test/hold-to-confirm";
import CrmPage from "./CrmPage";
import type { LeadRecord } from "./crm-storage";

const toastMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastMock(...args) }));

const lead: LeadRecord = {
  id: "LED-1",
  title: "Fleet service contract",
  contactName: "Maria",
  companyName: "Atlas SA",
  phone: "+301234567890",
  email: "maria@atlas.test",
  source: "referral",
  stage: "new",
  valueEstimate: 2500,
  customerId: null,
  quoteId: null,
  nextFollowUpAt: "2026-07-20",
  wonAt: null,
  lostAt: null,
  lostReason: null,
  notes: null,
  createdAt: 1,
  updatedAt: 1,
  version: 3,
};

const customerRow = {
  id: "CUS-1",
  publicId: "CUS-1",
  customerType: "business" as const,
  fullName: "Nikos Contact",
  companyName: "Northwind SA",
  email: "nikos@northwind.test",
  phone: "+302101234567",
  country: "GRC",
  createdAt: 1,
};

type Args = Record<string, unknown>;

/**
 * The local service, holding `leads`: what each RPC answers, and what the page
 * sent. A refused call is a Response with the service's error body.
 */
function serve(leads: LeadRecord[] = [lead], overrides: Record<string, (args: Args) => unknown> = {}) {
  const update = (id: unknown, change: Partial<LeadRecord>) => {
    leads = leads.map((row) => (row.id === id ? { ...row, ...change, version: row.version + 1 } : row));
    return leads.find((row) => row.id === id);
  };
  const answers: Record<string, (args: Args) => unknown> = {
    "settings.getSettings": () => ({ currency: "GBP" }),
    "crm.listLeads": () => leads,
    "customers.listCustomers": () => [customerRow],
    "crm.listActivities": () => [],
    "crm.upsertLead": ({ clientMutationId: _cmid, expectedVersion: _version, ...fields }) => {
      if (fields.id) return update(fields.id, fields);
      const created = { ...lead, ...fields, id: "LED-2", stage: "new", version: 1 } as LeadRecord;
      leads = [...leads, created];
      return created;
    },
    "crm.updateLeadStage": ({ id, stage }) => update(id, { stage: stage as LeadRecord["stage"] }),
    "crm.convertLead": ({ id }) => update(id, { stage: "won", customerId: "CUS-1" }),
    "crm.addActivity": (args) => ({ id: "LDA-1", ...args }),
    "crm.deleteLead": ({ id }) => {
      leads = leads.filter((row) => row.id !== id);
      return null;
    },
    ...overrides,
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const answer = answers[url.replace("/api/rpc/", "")]?.(JSON.parse(String(init?.body ?? "{}")));
    return answer instanceof Response ? answer : Response.json(answer ?? []);
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    sent: (rpc: string) => fetchMock.mock.calls.filter(([url]) => url === `/api/rpc/${rpc}`).map(([, init]) => JSON.parse(String(init?.body))),
  };
}

const refused = (status: number, code: string, message: string) => () => Response.json({ code, message }, { status });

/** The page head's actions, where the app shell shows them. */
const PageHead = () => <header>{usePageActions()}</header>;

const renderCrmPage = (path = "/operations/crm") =>
  render(
    <QueryClientProvider client={queryClient}>
      <PageActionsProvider>
        <MemoryRouter initialEntries={[path]}>
          <PageHead />
          <CrmPage />
        </MemoryRouter>
      </PageActionsProvider>
    </QueryClientProvider>,
  );

afterEach(() => queryClient.clear());

const column = (stage: string) => screen.getByRole("region", { name: stage });
const card = async (title = lead.title) =>
  (await screen.findByRole("heading", { name: title, level: 3 })).closest<HTMLElement>("[data-lead-id]")!;

/** Drags the lead `title` names onto the `stage` column, as the mouse does. */
async function drag(title: string, stage: string) {
  const dataTransfer = { effectAllowed: "", dropEffect: "", setData: vi.fn(), getData: () => "" };
  fireEvent.dragStart(await card(title), { dataTransfer });
  fireEvent.dragOver(column(stage), { dataTransfer });
  fireEvent.drop(column(stage), { dataTransfer });
}

describe("/operations/crm", () => {
  it("opens the lead a link names, as Needs attention's due follow-ups do", async () => {
    serve();
    renderCrmPage("/operations/crm?lead=LED-1");
    const dialog = await screen.findByRole("dialog", { name: "Edit lead" });
    expect(within(dialog).getByDisplayValue("Fleet service contract")).toBeInTheDocument();
  });

  it("shows a lead's card in its stage, with its contact and icon-only actions", async () => {
    serve();
    renderCrmPage();

    const leadCard = await card();
    expect(column("New")).toContainElement(leadCard);
    for (const text of ["Atlas SA", "Maria", "maria@atlas.test", "+301234567890", "Referral"]) {
      expect(within(leadCard).getAllByText(text)).toHaveLength(1);
    }
    // Formats follow the computer (en-US in jsdom), not the English interface; the
    // card and Follow-ups due show the follow-up day the same way.
    expect(screen.getAllByText("Jul 20, 2026")).toHaveLength(2);
    // No dots menu: a lead has nothing else to do, so Delete takes its place.
    expect(within(leadCard).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "New activity",
      "Edit lead",
      "Delete lead",
    ]);
    for (const action of within(leadCard).getAllByRole("button")) {
      expect(action).toHaveTextContent(/^$/);
      // The one tooltip layer (App) shows data-tip outside the clipped card.
      expect(action).toHaveAttribute("data-tip", action.getAttribute("aria-label"));
    }
  });

  it("links a lead's email and phone for the mail and phone apps", async () => {
    serve();
    renderCrmPage();
    const hrefs = within(await card()).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining([expect.stringMatching(/^mailto:/), expect.stringMatching(/^tel:\+/)]));
  });

  it("marks a lead with a linked customer, its tip saying so", async () => {
    serve([{ ...lead, customerId: "CUS-1" }]);
    renderCrmPage();
    expect(within(await card()).getByRole("img", { name: "Customer linked" })).toHaveAttribute("data-tip", "Customer linked");
  });

  it("moves a dragged lead to another stage on the version it was shown at", async () => {
    const service = serve();
    renderCrmPage();

    await drag(lead.title, "Contacted");

    await waitFor(() => expect(within(column("Contacted")).getByText(lead.title)).toBeInTheDocument());
    expect(service.sent("crm.updateLeadStage")).toEqual([
      expect.objectContaining({ id: "LED-1", expectedVersion: 3, stage: "contacted", clientMutationId: expect.any(String) }),
    ]);
  });

  it("puts a refused move back in its first column", async () => {
    serve([lead], { "crm.updateLeadStage": refused(500, "INTERNAL_ERROR", "refused") });
    renderCrmPage();

    await drag(lead.title, "Contacted");

    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't update the lead", variant: "destructive" })));
    expect(within(column("New")).getByText(lead.title)).toBeInTheDocument();
    expect(within(column("Contacted")).queryByText(lead.title)).not.toBeInTheDocument();
  });

  it("turns a lead dropped on Won into a customer and links to them", async () => {
    const service = serve();
    renderCrmPage();

    await drag(lead.title, "Won");

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead won!",
        description: "Customer: CUS-1",
        actions: [{ label: "Open customer", link: { to: "customer", id: "CUS-1" }, to: "/operations/customers/customer/CUS-1" }],
      }),
    );
    expect(service.sent("crm.convertLead")).toEqual([expect.objectContaining({ id: "LED-1", expectedVersion: 3 })]);
    expect(service.sent("crm.updateLeadStage")).toEqual([]);
  });

  it("creates a lead from the page head and says where to find it", async () => {
    const user = userEvent.setup();
    const service = serve();
    renderCrmPage();

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "New lead" }));
    await user.type(screen.getByLabelText(/Title/), "Seasonal fleet renewal");
    await user.click(screen.getByRole("button", { name: "Create lead" }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead created",
        description: "The opportunity was added to the sales pipeline.",
        actions: [{ label: "Open lead", link: { to: "lead", id: "LED-2" }, to: "/operations/crm?lead=LED-2" }],
      }),
    );
    expect(service.sent("crm.upsertLead")).toEqual([expect.objectContaining({ title: "Seasonal fleet renewal" })]);
    expect(within(column("New")).getByText("Seasonal fleet renewal")).toBeInTheDocument();
  });

  it("says under the title why a lead cannot be saved", async () => {
    const user = userEvent.setup();
    const service = serve();
    renderCrmPage();

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "New lead" }));
    await user.click(screen.getByRole("button", { name: "Create lead" }));

    expect(await screen.findByText("Title is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Title/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(/Title/)).toHaveFocus();
    expect(service.sent("crm.upsertLead")).toEqual([]);
  });

  it("saves an edit on the version the lead was opened at", async () => {
    const user = userEvent.setup();
    const service = serve();
    renderCrmPage();

    await user.click(within(await card()).getByRole("button", { name: "Edit lead" }));
    await user.click(screen.getByRole("button", { name: "Update lead" }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead updated",
        description: "Your changes to the opportunity were saved.",
        actions: [{ label: "Open lead", link: { to: "lead", id: "LED-1" }, to: "/operations/crm?lead=LED-1" }],
      }),
    );
    expect(service.sent("crm.upsertLead")).toEqual([expect.objectContaining({ id: "LED-1", expectedVersion: 3 })]);
  });

  it("words an edit of a lead deleted in another window in the interface language", async () => {
    setLanguage("el");
    serve([lead], { "crm.upsertLead": refused(404, "RECORD_NOT_FOUND", "Lead not found") });
    const user = userEvent.setup();
    renderCrmPage();

    await user.click(within(await card()).getByRole("button", { name: t("Edit lead") }));
    await user.click(screen.getByRole("button", { name: t("Update lead") }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: t("Couldn't save the lead"),
        description: t("This record no longer exists. Close it and reload the list."),
        variant: "destructive",
      }),
    );
    expect(t("Couldn't save the lead")).not.toBe("Couldn't save the lead");
  });

  it("deletes a lead from its dialog only after a hold", async () => {
    const user = userEvent.setup();
    const service = serve();
    renderCrmPage();

    await user.click(within(await card()).getByRole("button", { name: "Edit lead" }));
    await user.click(within(screen.getByRole("dialog", { name: "Edit lead" })).getByRole("button", { name: "Delete lead" }));

    const confirm = screen.getByRole("alertdialog");
    expect(within(confirm).getByText("You can undo this from History.")).toBeInTheDocument();
    expect(within(confirm).getByText(lead.title)).toBeInTheDocument();
    expect(service.sent("crm.deleteLead")).toEqual([]);
    await holdToConfirm(within(confirm).getByRole("button", { name: "Hold to delete" }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead deleted",
        description: "The opportunity was removed from the sales pipeline.",
        actions: [{ label: "Open History", link: { to: "history" }, to: "/operations/history" }],
      }),
    );
    expect(service.sent("crm.deleteLead")).toEqual([expect.objectContaining({ id: "LED-1" })]);
    await waitFor(() => expect(screen.queryByRole("heading", { name: lead.title })).not.toBeInTheDocument());
  });

  it("opens the activity log from a click on the card, not from its buttons", async () => {
    const user = userEvent.setup();
    serve([lead], {
      "crm.listActivities": () => [{ id: "LDA-1", leadId: "LED-1", kind: "note", body: "Called customer", happenedAt: Date.now(), createdAt: Date.now() }],
    });
    renderCrmPage();

    await user.click(within(await card()).getByRole("button", { name: "Edit lead" }));
    expect(screen.queryByText("Activity log · New")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(within(await card()).getByRole("heading", { name: lead.title }));
    expect(await screen.findByText("Activity log · New")).toBeInTheDocument();
    expect(await screen.findByText("Called customer")).toBeInTheDocument();
    expect(screen.queryByLabelText(/What happened\?/)).not.toBeInTheDocument();
  });

  it("opens new activity directly from its card action", async () => {
    const user = userEvent.setup();
    serve();
    renderCrmPage();

    await user.click(within(await card()).getByRole("button", { name: "New activity" }));

    expect(screen.getByText("Date & time")).toBeInTheDocument();
    expect(screen.queryByText("Activity log · New")).not.toBeInTheDocument();
  });

  it("logs a timestamped activity from beside the activity log", async () => {
    const user = userEvent.setup();
    const service = serve();
    renderCrmPage();

    const leadCard = await card();
    await user.click(within(leadCard).getByRole("heading", { name: lead.title }));
    await screen.findByText("Activity log · New");
    const sidecar = screen.getAllByRole("button", { name: "New activity" }).find((button) => !leadCard.contains(button))!;
    await user.click(sidecar);

    // The log stays open beside the new activity.
    expect(screen.getByText("Activity log · New")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Now" }));
    await user.type(screen.getByLabelText(/What happened\?/), "Discussed pricing");
    await user.click(screen.getByRole("button", { name: /Log activity/ }));

    await waitFor(() => expect(service.sent("crm.addActivity")).toHaveLength(1));
    const [sent] = service.sent("crm.addActivity");
    expect(sent).toMatchObject({ leadId: "LED-1", expectedVersion: 3, kind: "note", body: "Discussed pricing" });
    expect(sent.happenedAt % 60_000).toBe(0);
    await waitFor(() => expect(screen.queryByText("Date & time")).not.toBeInTheDocument());
  });

  it("autofills contact details when an existing customer is selected", async () => {
    const user = userEvent.setup();
    serve([]);
    renderCrmPage();

    await screen.findByText("No leads yet");
    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "New lead" }));
    await user.click(screen.getByText("Select an existing customer"));
    await user.click(await screen.findByRole("option", { name: /Northwind SA/ }));

    expect(screen.getByLabelText("Contact name")).toHaveValue("Nikos Contact");
    expect(screen.getByLabelText("Company")).toHaveValue("Northwind SA");
    expect(screen.getByLabelText("Email")).toHaveValue("nikos@northwind.test");
    expect(screen.getByLabelText("Phone")).toHaveValue("+302101234567");
  });
});
