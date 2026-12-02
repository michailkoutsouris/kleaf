import { beforeEach, describe, expect, it, vi } from "vitest";

const sileo = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn(), clear: vi.fn() }));
vi.mock("sileo", () => ({ sileo, Toaster: () => null }));
const recordNotification = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
vi.mock("@/lib/notifications-storage", () => ({ recordNotification }));
const viewport = vi.hoisted(() => ({ mounted: true }));
vi.mock("@/components/ui/toaster", () => ({
  ToastBody: () => null,
  ToastIcon: () => null,
  toasterMounted: () => viewport.mounted,
}));

import { CONFIRMATION_MS, toast, UNTIL_DISMISSED_MS } from "./use-toast";

const shown = () => sileo.show.mock.calls.at(-1)?.[0];

describe("toast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    viewport.mounted = true;
  });

  it("lets a confirmation fade on its own", () => {
    toast({ title: "Saved" });
    expect(shown()).toMatchObject({ type: "success", title: "Saved", duration: CONFIRMATION_MS });
  });

  it("keeps an error until it is dismissed", () => {
    toast({ title: "Failed", variant: "destructive" });
    expect(shown()).toMatchObject({ type: "error", duration: UNTIL_DISMISSED_MS });
  });

  it("keeps a toast with a live action until it is dismissed, but not one with a link", () => {
    toast({ title: "Deleted", actions: [{ label: "Undo", onClick: () => {} }] });
    expect(shown()).toMatchObject({ duration: UNTIL_DISMISSED_MS });
    toast({ title: "Customer saved", actions: [{ label: "Open customer", to: "/operations/customers/customer/CUS-1" }] });
    expect(shown()).toMatchObject({ duration: CONFIRMATION_MS });
  });

  it("honours an explicit duration", () => {
    toast({ title: "Copied", duration: 2000 });
    expect(shown()).toMatchObject({ duration: 2000 });
  });

  it("gives every toast its own id, so one never replaces another", () => {
    toast({ title: "One" });
    toast({ title: "Two" });
    const [first, second] = sileo.show.mock.calls.map(([options]) => options.id);
    expect(first).not.toEqual(second);
  });

  it("records the toast in the notification history with its links only", () => {
    toast({
      title: "Invoice issued",
      description: "INV-1",
      actions: [
        { label: "Open invoice", to: "/operations/invoicing?invoice=INV-1" },
        { label: "Undo", onClick: () => {} },
      ],
    });
    expect(recordNotification).toHaveBeenCalledWith({
      source: "toast",
      kind: "success",
      title: "Invoice issued",
      body: "INV-1",
      actions: [{ label: "Open invoice", to: "/operations/invoicing?invoice=INV-1" }],
      dedupeKey: null,
    });
  });

  it("records the update alert once per version", () => {
    toast({ title: "An update is ready", history: { source: "update", dedupeKey: "update:1.2.0" } });
    expect(recordNotification).toHaveBeenCalledWith(expect.objectContaining({ source: "update", dedupeKey: "update:1.2.0" }));
  });

  it("records nothing while no business file is open", () => {
    viewport.mounted = false;
    toast({ title: "Saved" });
    expect(sileo.show).toHaveBeenCalled();
    expect(recordNotification).not.toHaveBeenCalled();
  });

  it("still shows the toast when the history cannot keep it", async () => {
    recordNotification.mockReturnValueOnce(Promise.reject(new Error("locked")));
    expect(() => toast({ title: "Saved" })).not.toThrow();
    await Promise.resolve();
    expect(sileo.show).toHaveBeenCalled();
  });
});
