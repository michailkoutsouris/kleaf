import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordNotification = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
vi.mock("@/lib/notifications-storage", () => ({ recordNotification }));

import { CONFIRMATION_MS, connectToastViewport, toast, type ShownToast } from "./toast";

const viewport = { show: vi.fn<(toast: ShownToast) => void>(), dismiss: vi.fn<(id: string) => void>() };
const shown = () => viewport.show.mock.calls.at(-1)?.[0];
let disconnect = () => {};

describe("toast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    disconnect = connectToastViewport(viewport);
  });
  afterEach(() => disconnect());

  it("lets a confirmation fade on its own", () => {
    toast({ title: "Saved" });
    expect(shown()).toMatchObject({ kind: "success", title: "Saved", duration: CONFIRMATION_MS });
  });

  it("keeps an error until it is dismissed", () => {
    toast({ title: "Failed", variant: "destructive" });
    expect(shown()).toMatchObject({ kind: "error", duration: null });
  });

  it("keeps a toast with a live action until it is dismissed, but not one with a link", () => {
    toast({ title: "Deleted", actions: [{ label: "Undo", onClick: () => {} }] });
    expect(shown()).toMatchObject({ duration: null });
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
    const [first, second] = viewport.show.mock.calls.map(([options]) => options.id);
    expect(first).not.toEqual(second);
  });

  it("dismisses and updates its own toast", () => {
    const one = toast({ title: "Saving" });
    one.update({ title: "Saved" });
    expect(shown()).toMatchObject({ id: one.id, title: "Saved" });
    one.dismiss();
    expect(viewport.dismiss).toHaveBeenCalledWith(one.id);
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

  it("records nothing with no viewport, and shows the toast once one connects", () => {
    disconnect();
    toast({ title: "Saved" });
    expect(viewport.show).not.toHaveBeenCalled();
    expect(recordNotification).not.toHaveBeenCalled();

    disconnect = connectToastViewport(viewport);
    expect(shown()).toMatchObject({ title: "Saved" });
    expect(recordNotification).not.toHaveBeenCalled();
  });

  it("still shows the toast when the history cannot keep it", async () => {
    recordNotification.mockReturnValueOnce(Promise.reject(new Error("locked")));
    expect(() => toast({ title: "Saved" })).not.toThrow();
    await Promise.resolve();
    expect(viewport.show).toHaveBeenCalled();
  });
});
