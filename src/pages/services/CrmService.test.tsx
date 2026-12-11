import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { setLanguage, t } from "@/lib/i18n";
import type { LeadRecord } from "@/lib/crm-storage";
import { RpcError } from "@/lib/rpc-client";
import { queryClient, rpcQueryKey } from "@/lib/query-client";

const useRpcQueryMock = vi.hoisted(() => vi.fn());
const updateLeadStageMock = vi.hoisted(() => vi.fn());
const convertLeadMock = vi.hoisted(() => vi.fn());
const addLeadActivityMock = vi.hoisted(() => vi.fn());
const saveLeadMock = vi.hoisted(() => vi.fn());
const deleteLeadMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => vi.fn());
const pageActionsMock = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastMock(...args) }));

vi.mock("@/context/PageActionsContext", () => ({
  useSetPageActions: (...args: unknown[]) => pageActionsMock(...args),
}));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/lib/crm-storage", async () => {
  const actual = await vi.importActual<typeof import("@/lib/crm-storage")>(
    "@/lib/crm-storage",
  );
  return {
    ...actual,
    saveLead: (...args: unknown[]) => saveLeadMock(...args),
    addLeadActivity: (...args: unknown[]) => addLeadActivityMock(...args),
    deleteLead: (...args: unknown[]) => deleteLeadMock(...args),
    updateLeadStage: (...args: unknown[]) => updateLeadStageMock(...args),
    convertLead: (...args: unknown[]) => convertLeadMock(...args),
  };
});

vi.mock("@/components/customers/CustomerDialog", () => ({
  default: () => null,
}));

vi.mock("@/components/services/ServicePageShell", () => ({
  ServicePageShell: ({
    breadcrumbs,
    title,
    description,
    actions,
    metrics,
    children,
    state,
  }: {
    breadcrumbs?: ReactNode;
    title?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    metrics?: ReactNode;
    children?: ReactNode;
    state?: string;
  }) => (
    <div>
      {state === "loading" ? <div data-testid="service-page-skeleton" /> : null}
      {state === "error" ? <p>Unable to load data. Please try again.</p> : null}
      {!state || state === "ready" ? (
        <>
          {metrics}
          {children}
        </>
      ) : null}
    </div>
  ),
}));

import CrmService from "@/pages/services/CrmService";

const renderCrmService = (path = "/operations/crm") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <CrmService />
    </MemoryRouter>,
  );

/** Serves crm.listLeads from the query cache and re-renders when it changes, as the real hook does. */
function readLeadsFromCache(leadsKey: readonly unknown[]) {
  useRpcQueryMock.mockImplementation((reference: unknown) =>
    String(reference) === "crm.listLeads"
      ? {
          data: useSyncExternalStore(
            (notify) => queryClient.getQueryCache().subscribe(notify),
            () => queryClient.getQueryData(leadsKey),
          ),
          isPending: false,
        }
      : { data: String(reference) === "customers.listCustomers" ? [customerRow] : [] },
  );
}

/** The card's click opens its activity log. */
async function openActivity(user: ReturnType<typeof userEvent.setup>, card: HTMLElement) {
  await user.click(within(card).getByRole("heading", { name: "Fleet service contract" }));
}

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

describe("/operations/crm", () => {
  beforeEach(() => {
    setLanguage("en");
    updateLeadStageMock.mockReset().mockResolvedValue({ ...lead, stage: "contacted" });
    convertLeadMock.mockReset().mockResolvedValue({ ...lead, stage: "won", customerId: "CUS-1" });
    addLeadActivityMock.mockReset().mockResolvedValue({ id: "LDA-1" });
    saveLeadMock.mockReset().mockResolvedValue(lead);
    deleteLeadMock.mockReset().mockResolvedValue(undefined);
    toastMock.mockReset();
    pageActionsMock.mockReset();
    useRpcQueryMock.mockImplementation((reference: unknown) => {
      if (String(reference) === "crm.listLeads") return { data: [lead], isPending: false };
      if (String(reference) === "customers.listCustomers") return { data: [customerRow] };
      return { data: [] };
    });
  });

  it("opens the lead a link names, as Needs attention's due follow-ups do", async () => {
    renderCrmService("/operations/crm?lead=LED-1");
    const dialog = await screen.findByRole("dialog", { name: "Edit lead" });
    expect(within(dialog).getByDisplayValue("Fleet service contract")).toBeInTheDocument();
  });

  it("moves a draggable lead to another pipeline column", async () => {
    // The pipeline reads the query cache, which the move updates before the server answers.
    const leadsKey = rpcQueryKey("crm.listLeads", {});
    queryClient.setQueryData(leadsKey, [lead]);
    readLeadsFromCache(leadsKey);
    renderCrmService();

    expect(screen.getByLabelText("Edit lead")).toBeInTheDocument();
    // No dots menu: a lead has nothing else to do, so Delete takes its place.
    expect(screen.queryByLabelText("More actions")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Delete lead")).toBeInTheDocument();
    // Formats follow the computer (en-US in jsdom), not the English interface; the
    // card and Follow-ups due show the follow-up day the same way.
    expect(screen.getAllByText("Jul 20, 2026")).toHaveLength(2);
    expect(
      document.querySelector("[data-horizontal-scroll-viewport]"),
    ).toHaveClass("kleaf-scrollbar-hidden", "overflow-x-auto", "pb-2");
    expect(
      document.querySelector("[data-horizontal-scroll-fade='left']"),
    ).toBeInTheDocument();
    expect(
      document.querySelector("[data-horizontal-scroll-fade='right']"),
    ).toBeInTheDocument();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    const target = document.querySelector<HTMLElement>("[data-stage='contacted']");
    expect(card).not.toBeNull();
    expect(card!.querySelector("[data-lead-drag-grip]")).toBeInTheDocument();
    expect(within(card!).getByText("Fleet service contract")).toBeInTheDocument();
    expect(within(card!).getAllByText("Atlas SA")).toHaveLength(1);
    expect(within(card!).getAllByText("Maria")).toHaveLength(1);
    expect(within(card!).getAllByText("maria@atlas.test")).toHaveLength(1);
    expect(within(card!).getAllByText("+301234567890")).toHaveLength(1);
    expect(within(card!).getAllByText("Referral")).toHaveLength(1);
    expect(card!.querySelector("[data-lead-contact-details]")).not.toBeNull();
    // At rest the card is a hairline: no shadow, no lift, no module tint.
    expect(card!.className).not.toMatch(/hover:shadow|shadow-(sm|md|lg)|translate|scale|bg-primary/);
    // Its actions are icon buttons, named for assistive tech and the tooltip.
    expect(within(card!).getAllByRole("button")).toHaveLength(3);
    for (const name of ["New activity", "Edit lead", "Delete lead"]) {
      const action = within(card!).getByRole("button", { name });
      expect(action).toHaveTextContent(/^$/);
      expect(action).toHaveAttribute("data-tip", name);
    }
    expect(target).not.toBeNull();

    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: vi.fn(),
      getData: () => "LED-1",
    };
    fireEvent.dragStart(card!, { dataTransfer });
    fireEvent.dragOver(target!, { dataTransfer });
    fireEvent.drop(target!, { dataTransfer });

    await waitFor(() => {
      expect(updateLeadStageMock).toHaveBeenCalledWith("LED-1", lead.version, "contacted");
    });
    expect(within(target!).getByText("Fleet service contract")).toBeInTheDocument();
  });

  it("puts a refused move back in its first column", async () => {
    const leadsKey = rpcQueryKey("crm.listLeads", {});
    queryClient.setQueryData(leadsKey, [lead]);
    readLeadsFromCache(leadsKey);
    updateLeadStageMock.mockRejectedValue(new Error("refused"));
    renderCrmService();

    const source = document.querySelector<HTMLElement>("[data-stage='new']");
    const target = document.querySelector<HTMLElement>("[data-stage='contacted']");
    const dataTransfer = { effectAllowed: "", dropEffect: "", setData: vi.fn(), getData: () => "LED-1" };
    fireEvent.dragStart(document.querySelector<HTMLElement>("[data-lead-id='LED-1']")!, { dataTransfer });
    fireEvent.dragOver(target!, { dataTransfer });
    fireEvent.drop(target!, { dataTransfer });

    await waitFor(() => {
      expect(queryClient.getQueryData<LeadRecord[]>(leadsKey)?.[0]?.stage).toBe("new");
    });
    expect(updateLeadStageMock).toHaveBeenCalledWith("LED-1", lead.version, "contacted");
    await waitFor(() => {
      expect(within(source!).getByText("Fleet service contract")).toBeInTheDocument();
    });
    expect(within(target!).queryByText("Fleet service contract")).not.toBeInTheDocument();
  });

  it("uses a title and description for every CRM success toast", async () => {
    const user = userEvent.setup();
    renderCrmService();

    const pageAction = pageActionsMock.mock.calls.at(-1)?.[0] as ReactNode;
    render(pageAction);
    await user.click(screen.getByRole("button", { name: "New lead" }));
    await user.type(screen.getByLabelText(/Title/), "Seasonal fleet renewal");
    await user.click(screen.getByRole("button", { name: "Create lead" }));

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead created",
        description: "The opportunity was added to the sales pipeline.",
        actions: [{ label: "Open lead", link: { to: "lead", id: "LED-1" }, to: "/operations/crm?lead=LED-1" }],
      });
    });

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await user.click(within(card!).getByLabelText("Edit lead"));
    await user.click(screen.getByRole("button", { name: "Update lead" }));

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead updated",
        description: "Your changes to the opportunity were saved.",
        actions: [{ label: "Open lead", link: { to: "lead", id: "LED-1" }, to: "/operations/crm?lead=LED-1" }],
      });
    });

    // Delete sits apart in the lead's dialog, and asks first.
    await user.click(within(card!).getByLabelText("Edit lead"));
    await user.click(within(screen.getByRole("dialog", { name: "Edit lead" })).getByRole("button", { name: "Delete lead" }));

    expect(deleteLeadMock).not.toHaveBeenCalled();
    const deleteDialog = screen.getByRole("alertdialog");
    expect(within(deleteDialog).getByText("Delete lead")).toBeInTheDocument();
    expect(
      within(deleteDialog).getByText(
        "You can undo this from History.",
      ),
    ).toBeInTheDocument();
    expect(within(deleteDialog).getByText("Fleet service contract")).toBeInTheDocument();
    await holdToConfirm(within(deleteDialog).getByRole("button", { name: "Hold to delete" }));

    await waitFor(() => {
      expect(deleteLeadMock).toHaveBeenCalledWith("LED-1");
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead deleted",
        description: "The opportunity was removed from the sales pipeline.",
        actions: [{ label: "Open History", link: { to: "history" }, to: "/operations/history" }],
      });
    });

    const wonColumn = document.querySelector<HTMLElement>("[data-stage='won']");
    expect(wonColumn).not.toBeNull();
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: vi.fn(),
      getData: () => "LED-1",
    };
    fireEvent.dragStart(card!, { dataTransfer });
    fireEvent.dragOver(wonColumn!, { dataTransfer });
    fireEvent.drop(wonColumn!, { dataTransfer });

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead won!",
        description: "Customer: CUS-1",
        actions: [{ label: "Open customer", link: { to: "customer", id: "CUS-1" }, to: "/operations/customers/customer/CUS-1" }],
      });
    });

    toastMock.mock.calls.forEach(([notification]) => {
      expect(notification.title).toEqual(expect.any(String));
      expect(notification.title).not.toBe("");
      expect(notification.description).toEqual(expect.any(String));
      expect(notification.description).not.toBe("");
    });
  });

  it("localizes the CRM success-toast descriptions in Greek", () => {
    setLanguage("el");

    expect(t("The opportunity was added to the sales pipeline.")).toBe(
      "Η ευκαιρία προστέθηκε στη διοχέτευση πωλήσεων.",
    );
    expect(t("Your changes to the opportunity were saved.")).toBe(
      "Οι αλλαγές στην ευκαιρία αποθηκεύτηκαν.",
    );
    expect(t("The opportunity was removed from the sales pipeline.")).toBe(
      "Η ευκαιρία αφαιρέθηκε από τη διοχέτευση πωλήσεων.",
    );
  });

  it("localizes the deleted-in-another-session edit error", async () => {
    setLanguage("el");
    saveLeadMock.mockRejectedValue(
      new RpcError({
        status: 404,
        code: "RECORD_NOT_FOUND",
        message: "Lead not found",
      }),
    );
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await user.click(within(card!).getByLabelText("Επεξεργασία ευκαιρίας"));
    await user.click(
      screen.getByRole("button", { name: "Ενημέρωση ευκαιρίας" }),
    );

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith({
        title: "Δεν ήταν δυνατή η αποθήκευση της ευκαιρίας",
        description:
          "Αυτή η εγγραφή δεν υπάρχει πια. Κλείστε την και φορτώστε ξανά τη λίστα.",
        variant: "destructive",
      });
    });
  });

  it("opens the activity log from a click on the card, not from its buttons", async () => {
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();

    await user.click(within(card!).getByRole("button", { name: "Edit lead" }));
    expect(screen.queryByText("Activity log · New")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    await openActivity(user, card!);
    expect(await screen.findByText("Activity log · New")).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button", { name: "New activity" })
        .some((button) => !card!.contains(button)),
    ).toBe(true);
    expect(screen.queryByLabelText(/What happened\?/)).not.toBeInTheDocument();
  });

  it("links a lead's email and phone for the mail and phone apps", () => {
    renderCrmService();
    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']")!;
    const hrefs = within(card).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining([expect.stringMatching(/^mailto:/), expect.stringMatching(/^tel:\+/)]));
  });

  it("opens new activity directly from its dedicated card action", async () => {
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await user.click(within(card!).getByLabelText("New activity"));

    expect(screen.getByText("Date & time")).toBeInTheDocument();
    expect(screen.queryByText("Activity log · New")).not.toBeInTheDocument();
    expect(
      screen.getByText("New activity").closest(".kleaf-dialog-surface"),
    ).toHaveClass("max-w-xl");
  });

  it("logs a timestamped activity from the history sidecar", async () => {
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await openActivity(user, card!);
    const sidecarTrigger = screen
      .getAllByRole("button", { name: "New activity" })
      .find((button) => !card!.contains(button));
    expect(sidecarTrigger).toBeDefined();
    await user.click(sidecarTrigger!);

    expect(screen.getByText("Date & time")).toBeInTheDocument();
    const activityPanes = document.querySelectorAll(".kleaf-dialog-surface");
    expect(activityPanes).toHaveLength(2);
    expect(
      screen
        .getByText("Activity log · New")
        .closest(".kleaf-dialog-surface"),
    ).toHaveClass("max-w-lg");
    expect(
      screen.getByText("New activity").closest(".kleaf-dialog-surface"),
    ).toHaveClass("max-w-xl");
    await user.click(screen.getByRole("button", { name: "Now" }));
    await user.type(screen.getByLabelText(/What happened\?/), "Discussed pricing");
    await user.click(screen.getByRole("button", { name: /Log activity/ }));

    await waitFor(() => {
      expect(addLeadActivityMock).toHaveBeenCalledTimes(1);
    });
    const [leadId, , kind, body, happenedAt] = addLeadActivityMock.mock.calls[0];
    expect([leadId, kind, body]).toEqual(["LED-1", "note", "Discussed pricing"]);
    expect(happenedAt).toEqual(expect.any(Number));
    expect(happenedAt % 60_000).toBe(0);
    expect(screen.queryByText("Date & time")).not.toBeInTheDocument();
  });

  it("localizes the new activity sidecar in Greek", async () => {
    setLanguage("el");
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await openActivity(user, card!);
    const sidecarTrigger = screen
      .getAllByRole("button", { name: "Νέα δραστηριότητα" })
      .find((button) => !card!.contains(button));
    expect(sidecarTrigger).toBeDefined();
    await user.click(sidecarTrigger!);

    expect(screen.getByText("Ημερομηνία & ώρα")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Τώρα" })).toBeInTheDocument();
    const submitButton = screen.getByRole("button", {
      name: /Καταγραφή δραστηριότητας/,
    });
    expect(submitButton).toBeInTheDocument();
    expect(
      screen
        .getByText("Νέα δραστηριότητα")
        .closest(".kleaf-dialog-surface"),
    ).toHaveClass("max-w-xl");
  });

  it("uses the shared hidden-scrollbar treatment for activity history", async () => {
    useRpcQueryMock.mockImplementation((reference: unknown) => {
      if (String(reference) === "crm.listLeads") return { data: [lead], isPending: false };
      if (String(reference) === "customers.listCustomers") return { data: [customerRow] };
      if (String(reference) === "crm.listActivities") {
        return {
          data: [
            {
              id: "LDA-1",
              leadId: "LED-1",
              kind: "note",
              body: "Called customer",
              happenedAt: Date.now(),
              createdAt: Date.now(),
            },
          ],
        };
      }
      return { data: [] };
    });
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await openActivity(user, card!);

    const list = screen.getByRole("list");
    expect(list.parentElement).toHaveClass(
      "kleaf-scrollbar-hidden",
      "overflow-y-auto",
    );
    expect(list.parentElement?.parentElement?.querySelector(".bg-gradient-to-b")).not.toBeNull();
    expect(list.parentElement?.parentElement?.querySelector(".bg-gradient-to-t")).not.toBeNull();
  });

  it("keeps long Greek interface text out of the visible card actions", () => {
    setLanguage("el");
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    expect(within(card!).getAllByText("Σύσταση")).toHaveLength(1);

    for (const name of ["Νέα δραστηριότητα", "Επεξεργασία ευκαιρίας", "Διαγραφή ευκαιρίας"]) {
      expect(within(card!).getByLabelText(name)).toHaveTextContent(/^$/);
    }
  });

  it("says under the title why a lead cannot be saved", async () => {
    setLanguage("en");
    const user = userEvent.setup();
    renderCrmService();

    const pageAction = pageActionsMock.mock.calls.at(-1)?.[0] as ReactNode;
    render(pageAction);
    await user.click(screen.getByRole("button", { name: "New lead" }));
    await user.click(screen.getByRole("button", { name: "Create lead" }));

    expect(await screen.findByText("Title is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Title/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(/Title/)).toHaveFocus();
    expect(saveLeadMock).not.toHaveBeenCalled();
  });

  it("marks a lead with a linked customer, its tip saying so", async () => {
    useRpcQueryMock.mockImplementation((reference: unknown) => {
      if (String(reference) === "crm.listLeads") {
        return { data: [{ ...lead, customerId: "CUS-1" }], isPending: false };
      }
      if (String(reference) === "customers.listCustomers") {
        return { data: [customerRow] };
      }
      return { data: [] };
    });
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    // The one tooltip layer (App) shows data-tip outside the clipped card.
    expect(within(card!).getByLabelText("Customer linked")).toHaveAttribute("data-tip", "Customer linked");
  });

  it("autofills contact details when an existing customer is selected", async () => {
    useRpcQueryMock.mockImplementation((reference: unknown) => {
      if (String(reference) === "crm.listLeads") return { data: [], isPending: false };
      if (String(reference) === "customers.listCustomers") return { data: [customerRow] };
      return { data: [] };
    });
    const user = userEvent.setup();
    renderCrmService();

    await user.click(screen.getByRole("button", { name: "New lead" }));
    await user.click(screen.getByText("Select an existing customer"));
    await user.click(await screen.findByRole("option", { name: /Northwind SA/ }));

    expect(screen.getByLabelText("Contact name")).toHaveValue("Nikos Contact");
    expect(screen.getByLabelText("Company")).toHaveValue("Northwind SA");
    expect(screen.getByLabelText("Email")).toHaveValue("nikos@northwind.test");
    expect(screen.getByLabelText("Phone")).toHaveValue("+302101234567");
  });
});
