import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/toaster";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { serveRpc } from "@/test/service";

const renderShell = () =>
  render(
    <MemoryRouter initialEntries={["/operations/sales"]}>
      <Toaster />
      <Routes>
        <Route path="/operations/sales" element={<p>Sales page</p>} />
        <Route path="/operations/customers/customer/:id" element={<p>Customer page</p>} />
      </Routes>
    </MemoryRouter>,
  );

// Each toast is recorded in the notification history: the local service takes it.
beforeEach(() => void serveRpc({ "notifications.record": { id: "NTF-1" } as never }));

const toastElement = (title: string) => screen.getByText(title).closest<HTMLElement>("[data-sileo-toast]")!;

describe("the toast viewport", () => {
  it("shows the related actions in the body; a link opens its route and closes the toast", async () => {
    renderShell();
    act(() => {
      toast({ title: "Changes saved", description: "Customer added successfully", actions: [toastLinks.customer("CUS-1")] });
    });

    const link = await screen.findByRole("link", { name: "Open customer" });
    expect(link).toHaveAttribute("href", "/operations/customers/customer/CUS-1");
    fireEvent.click(link);

    expect(await screen.findByText("Customer page")).toBeInTheDocument();
    await waitFor(() => expect(toastElement("Changes saved")).toHaveAttribute("data-exiting", "true"));
  });

  it("runs a live action once and offers Dismiss on a toast that stays", async () => {
    const restart = vi.fn();
    renderShell();
    act(() => {
      toast({ title: "An update is ready", actions: [{ label: "Restart to update", onClick: restart }] });
    });

    fireEvent.click(await screen.findByRole("button", { name: "Restart to update" }));
    expect(restart).toHaveBeenCalledTimes(1);

    act(() => {
      toast({ title: "Couldn't save", variant: "destructive" });
    });
    fireEvent.click(within(toastElement("Couldn't save")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(toastElement("Couldn't save")).toHaveAttribute("data-exiting", "true"));
  });

  it("dismisses the toast that has focus with Escape", async () => {
    renderShell();
    act(() => {
      toast({ title: "Couldn't save", variant: "destructive" });
    });
    const element = toastElement("Couldn't save");
    const dismiss = within(element).getByRole("button", { name: "Dismiss" });
    dismiss.focus();
    fireEvent.keyDown(dismiss, { key: "Escape" });
    await waitFor(() => expect(element).toHaveAttribute("data-exiting", "true"));
  });

  it("sits in a live region that is there before any toast, as a group named by its title holding its actions", async () => {
    renderShell();
    const region = screen.getByRole("region", { name: "Notifications" });
    expect(region).toHaveAttribute("aria-live", "polite");
    act(() => {
      toast({ title: "Couldn't save", description: "The drive is full.", variant: "destructive" });
    });

    const element = screen.getByRole("group", { name: "Couldn't save" });
    expect(region).toContainElement(element);
    expect(element).toHaveAttribute("tabindex", "-1");
    expect(within(element).getByText("The drive is full.")).toBeInTheDocument();
    expect(element.querySelector("[data-sileo-canvas]")).toHaveAttribute("aria-hidden", "true");
    expect(element.closest("[data-sileo-viewport]")).toHaveAttribute("aria-live", "off");
  });
});
