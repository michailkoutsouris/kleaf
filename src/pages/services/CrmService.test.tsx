import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { setLanguage, t } from "@/lib/i18n";
import type { LeadRecord } from "@/lib/crm-storage";
import { RpcError } from "@/lib/rpc-client";

const useRpcQueryMock = vi.hoisted(() => vi.fn());
const updateLeadStageMock = vi.hoisted(() => vi.fn());
const convertLeadMock = vi.hoisted(() => vi.fn());
const addLeadActivityMock = vi.hoisted(() => vi.fn());
const saveLeadMock = vi.hoisted(() => vi.fn());
const deleteLeadMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => vi.fn());
const pageActionsMock = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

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
  OPERATION_PAGE_ACCENTS: { crm: "" },
  ServicePageInitialSkeleton: () => null,
  ServicePageShell: ({ metrics, children }: { metrics?: ReactNode; children?: ReactNode }) => (
    <div>
      {metrics}
      {children}
    </div>
  ),
}));

import CrmService from "@/pages/services/CrmService";

const renderCrmService = (path = "/operations/crm") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <TooltipProvider delayDuration={0}>
        <CrmService />
      </TooltipProvider>
    </MemoryRouter>,
  );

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
};

const customerRow = {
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
    renderCrmService();

    expect(screen.queryByLabelText("Lead actions")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Open activity")).toBeInTheDocument();
    expect(screen.getByLabelText("Edit lead")).toBeInTheDocument();
    expect(screen.getByLabelText("Delete lead")).toBeInTheDocument();
    // Formats follow the computer (en-US in jsdom), not the English interface.
    expect(screen.getByText("Jul 20, 2026")).toBeInTheDocument();
    expect(
      document.querySelector("[data-horizontal-scroll-viewport]"),
    ).toHaveClass("korvin-scrollbar-hidden", "overflow-x-auto", "pb-2");
    expect(
      document.querySelector("[data-horizontal-scroll-fade='left']"),
    ).toBeInTheDocument();
    expect(
      document.querySelector("[data-horizontal-scroll-fade='right']"),
    ).toBeInTheDocument();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    const target = document.querySelector<HTMLElement>("[data-stage='contacted']");
    expect(card).not.toBeNull();
    expect(card).not.toHaveAttribute("data-card-display-mode");
    expect(card!.querySelector("[data-lead-drag-handle]")).not.toBeInTheDocument();
    expect(card!.querySelector("[data-lead-drag-grip]")).toBeInTheDocument();
    expect(within(card!).getByText("Fleet service contract")).toBeInTheDocument();
    expect(within(card!).getAllByText("Atlas SA")).toHaveLength(1);
    expect(within(card!).getAllByText("Maria")).toHaveLength(1);
    expect(within(card!).getAllByText("maria@atlas.test")).toHaveLength(1);
    expect(within(card!).getAllByText("+301234567890")).toHaveLength(1);
    expect(within(card!).getAllByText("Referral")).toHaveLength(1);
    const contactDetails = card!.querySelector<HTMLElement>(
      "[data-lead-contact-details]",
    );
    expect(contactDetails).not.toBeNull();
    expect(contactDetails).toHaveClass("w-full", "border-t", "px-3");
    expect(contactDetails?.parentElement).toHaveClass("p-0");
    expect(card).toHaveClass("hover:shadow-md");
    expect(card).not.toHaveClass(
      "hover:-translate-y-0.5",
      "scale-[0.98]",
    );
    const activityButton = within(card!).getByLabelText("Open activity");
    const newActivityButton = within(card!).getByLabelText("New activity");
    const editButton = within(card!).getByLabelText("Edit lead");
    const deleteButton = within(card!).getByLabelText("Delete lead");
    const actionRow = activityButton.parentElement;
    expect(activityButton).toHaveClass("w-full", "h-10", "lg:h-8");
    expect(activityButton).toHaveTextContent(/^$/);
    expect(newActivityButton).toHaveTextContent(/^$/);
    expect(editButton).toHaveTextContent(/^$/);
    expect(deleteButton).toHaveTextContent(/^$/);
    expect(actionRow).toHaveClass("grid", "w-full", "grid-cols-4");
    expect(actionRow?.parentElement).toHaveClass(
      "border-t",
      "border-border/60",
    );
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
      expect(updateLeadStageMock).toHaveBeenCalledWith("LED-1", "contacted");
    });
    expect(within(target!).getByText("Fleet service contract")).toBeInTheDocument();
  });

  it("uses a title and description for every CRM success toast", async () => {
    const user = userEvent.setup();
    renderCrmService();

    const pageAction = pageActionsMock.mock.calls.at(-1)?.[0] as ReactNode;
    render(<TooltipProvider delayDuration={0}>{pageAction}</TooltipProvider>);
    await user.click(screen.getByRole("button", { name: "New lead" }));
    await user.type(screen.getByLabelText(/Title/), "Seasonal fleet renewal");
    await user.click(screen.getByRole("button", { name: "Create lead" }));

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead created",
        description: "The opportunity was added to the sales pipeline.",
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
      });
    });

    await user.click(within(card!).getByLabelText("Delete lead"));

    expect(deleteLeadMock).not.toHaveBeenCalled();
    const deleteDialog = screen.getByRole("alertdialog");
    expect(within(deleteDialog).getByText("Delete lead")).toBeInTheDocument();
    expect(
      within(deleteDialog).getByText(
        "This lead will be permanently deleted. This action cannot be undone.",
      ),
    ).toBeInTheDocument();
    expect(within(deleteDialog).getByText("Fleet service contract")).toBeInTheDocument();
    await user.click(within(deleteDialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(deleteLeadMock).toHaveBeenCalledWith("LED-1");
      expect(toastMock).toHaveBeenCalledWith({
        title: "Lead deleted",
        description: "The opportunity was removed from the sales pipeline.",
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
        code: "RPC_ERROR",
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
          "Αυτή η ευκαιρία διαγράφηκε από άλλη συνεδρία. Κλείστε την επεξεργασία και χρησιμοποιήστε την ενημερωμένη διοχέτευση.",
        variant: "destructive",
      });
    });
  });

  it("opens the activity log only from the Activity action", () => {
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();

    fireEvent.click(within(card!).getByText("Fleet service contract"));
    expect(screen.queryByText("Activity log · New")).not.toBeInTheDocument();

    fireEvent.click(within(card!).getByLabelText("Open activity"));
    expect(screen.getByText("Activity log · New")).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button", { name: "New activity" })
        .some((button) => !card!.contains(button)),
    ).toBe(true);
    expect(screen.queryByLabelText("What happened?")).not.toBeInTheDocument();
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
      screen.getByText("New activity").closest("[data-korvin-dialog-content]"),
    ).toHaveClass("sm:max-w-xl");
  });

  it("logs a timestamped activity from the history sidecar", async () => {
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await user.click(within(card!).getByLabelText("Open activity"));
    const sidecarTrigger = screen
      .getAllByRole("button", { name: "New activity" })
      .find((button) => !card!.contains(button));
    expect(sidecarTrigger).toBeDefined();
    await user.click(sidecarTrigger!);

    expect(screen.getByText("Date & time")).toBeInTheDocument();
    const activityPanes = document.querySelectorAll("[data-korvin-dialog-content]");
    expect(activityPanes).toHaveLength(2);
    expect(
      screen
        .getByText("Activity log · New")
        .closest("[data-korvin-dialog-content]"),
    ).toHaveClass("sm:max-w-lg");
    expect(
      screen.getByText("New activity").closest("[data-korvin-dialog-content]"),
    ).toHaveClass("sm:max-w-xl");
    await user.click(screen.getByRole("button", { name: "Now" }));
    await user.type(screen.getByLabelText("What happened?"), "Discussed pricing");
    await user.click(screen.getByRole("button", { name: /Log activity/ }));

    await waitFor(() => {
      expect(addLeadActivityMock).toHaveBeenCalledTimes(1);
    });
    const [leadId, kind, body, happenedAt] = addLeadActivityMock.mock.calls[0];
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
    await user.click(within(card!).getByLabelText("Άνοιγμα δραστηριότητας"));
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
        .closest("[data-korvin-dialog-content]"),
    ).toHaveClass("sm:max-w-xl");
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
              createdByUserId: null,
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
    await user.click(within(card!).getByLabelText("Open activity"));

    const list = screen.getByRole("list");
    expect(list.parentElement).toHaveClass(
      "korvin-scrollbar-hidden",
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

    const activityButton = within(card!).getByLabelText("Άνοιγμα δραστηριότητας");
    const newActivityButton = within(card!).getByLabelText("Νέα δραστηριότητα");
    const editButton = within(card!).getByLabelText("Επεξεργασία ευκαιρίας");
    const deleteButton = within(card!).getByLabelText("Διαγραφή ευκαιρίας");
    expect(activityButton).toHaveTextContent(/^$/);
    expect(newActivityButton).toHaveTextContent(/^$/);
    expect(editButton).toHaveTextContent(/^$/);
    expect(deleteButton).toHaveTextContent(/^$/);
  });

  it("portals the linked-customer tooltip outside the clipped lead card", async () => {
    useRpcQueryMock.mockImplementation((reference: unknown) => {
      if (String(reference) === "crm.listLeads") {
        return { data: [{ ...lead, customerId: "CUS-1" }], isPending: false };
      }
      if (String(reference) === "customers.listCustomers") {
        return { data: [customerRow] };
      }
      return { data: [] };
    });
    const user = userEvent.setup();
    renderCrmService();

    const card = document.querySelector<HTMLElement>("[data-lead-id='LED-1']");
    expect(card).not.toBeNull();
    await user.hover(within(card!).getByLabelText("Customer linked"));

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Customer linked");
    expect(card).not.toContainElement(tooltip);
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
    await user.click(screen.getAllByRole("combobox")[0]);
    await user.click(await screen.findByText("Northwind SA"));

    expect(screen.getByLabelText("Contact name")).toHaveValue("Nikos Contact");
    expect(screen.getByLabelText("Company")).toHaveValue("Northwind SA");
    expect(screen.getByLabelText("Email")).toHaveValue("nikos@northwind.test");
    expect(screen.getByLabelText("Phone")).toHaveValue("+302101234567");
  });
});
