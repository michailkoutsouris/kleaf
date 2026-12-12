import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { businessWrapper } from "@/test/business";

import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import type { NotificationRecord } from "@/lib/notifications-storage";
import { queryClient } from "@/lib/query-client";

/** The local service: notifications.list answers with `list` (or `listReply`), every other RPC with {}; `sent` records each call. */
let list: NotificationRecord[] = [];
let listReply: (() => Response) | null = null;
const sent: Array<[string, Record<string, unknown>]> = [];
const sentTo = (rpc: string) =>
  sent.filter(([name]) => name === rpc).map(([, { clientMutationId: _, ...args }]) => args);

const HOUR = 3_600_000;
const row = (over: Partial<NotificationRecord>): NotificationRecord => ({
  id: "n1",
  createdAt: Date.now() - HOUR,
  source: "toast",
  kind: "success",
  title: "Changes saved",
  body: "Customer added successfully",
  actions: [],
  attention: null,
  readAt: null,
  dedupeKey: null,
  ...over,
});

function Where() {
  const location = useLocation();
  return <output aria-label="where">{location.pathname + location.search}</output>;
}

const onClose = vi.fn();
const renderCenter = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <NotificationCenter open onClose={onClose} />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  list = [];
  listReply = null;
  sent.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const name = url.slice("/api/rpc/".length);
      sent.push([name, JSON.parse(String(init.body))]);
      if (name !== "notifications.list") return Response.json({});
      return listReply ? listReply() : Response.json(list);
    }),
  );
});

const computerZone = process.env.TZ;
afterEach(() => {
  queryClient.clear();
  vi.useRealTimers();
  process.env.TZ = computerZone;
});

describe("the notification center", () => {
  it("lists notifications newest first by day, marks the unread and words attention rows in the window's language", async () => {
    const now = new Date(2026, 11, 3, 0, 10);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    list = [
      row({ id: "a", createdAt: now.getTime() - 60_000, title: "Brake pads", source: "attention", kind: "warning", body: "Out of stock", attention: { category: "low_stock", meta: { stock: 2, min: 5 } } }),
      row({ id: "b", createdAt: new Date(2026, 11, 2, 12).getTime(), title: "Sale deleted", readAt: Date.now() }),
      row({ id: "c", createdAt: new Date(2026, 11, 1, 12).getTime(), kind: "error", title: "Couldn't print" }),
    ];
    renderCenter();
    await screen.findByText("Brake pads");
    const center = screen.getByRole("complementary", { name: "Notifications" });
    const days = within(center).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(days.slice(0, 2)).toEqual(["Today", "Yesterday"]);
    expect(days).toHaveLength(3);
    const items = within(center).getAllByRole("listitem");
    expect(items.map((item) => item.hasAttribute("data-unread"))).toEqual([true, false, true]);
    expect(items[0]).toHaveTextContent("Brake pads, Unread");
    expect(items[0]).toHaveTextContent("Low stock: 2 (min 5)");
  });

  it("groups by the business's days, not the computer's", async () => {
    // 00:30 on 4 December in Auckland, still 3 December on a UTC computer.
    process.env.TZ = "UTC";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T11:30:00Z"));
    list = [
      row({ id: "a", createdAt: Date.parse("2026-12-03T11:20:00Z"), title: "After midnight there" }),
      row({ id: "b", createdAt: Date.parse("2026-12-03T10:50:00Z"), title: "Before midnight there" }),
    ];
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <NotificationCenter open onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>,
      { wrapper: businessWrapper({ timeZone: "Pacific/Auckland" }) },
    );
    await screen.findByText("After midnight there");
    const center = screen.getByRole("complementary", { name: "Notifications" });
    expect(within(center).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Today", "Yesterday"]);
  });

  it("runs an action: opens its link's route, marks the notification read and closes", async () => {
    list = [row({ actions: [{ to: "customer", id: "CUS-1" }] })];
    renderCenter();
    fireEvent.click(await screen.findByRole("button", { name: "Open customer" }));
    expect(screen.getByRole("status", { name: "where" })).toHaveTextContent("/operations/customers/customer/CUS-1");
    await waitFor(() => expect(sentTo("notifications.markRead")).toEqual([{ id: "n1" }]));
    expect(onClose).toHaveBeenCalled();
  });

  it("dismisses one, marks all read, and clears all only once confirmed", async () => {
    list = [row({})];
    renderCenter();
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss: Changes saved" }));
    await waitFor(() => expect(sentTo("notifications.dismiss")).toEqual([{ id: "n1" }]));
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(sentTo("notifications.markRead")).toEqual([{}]));

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(sentTo("notifications.clear")).toEqual([]);
    const confirm = screen.getByRole("alertdialog", { name: "Clear all notifications?" });
    await holdToConfirm(within(confirm).getByRole("button", { name: "Hold to clear all" }));
    await waitFor(() => expect(sentTo("notifications.clear")).toEqual([{}]));
  });

  it("has nothing to mark or clear when it is empty, and says so", async () => {
    renderCenter();
    expect(await screen.findByText("No notifications")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all read" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear all" })).toBeDisabled();
  });

  it("shows loading, then an error it can try again", async () => {
    listReply = () => Response.json({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong." }, { status: 500 });
    renderCenter();
    expect(document.querySelector("[aria-busy='true']")).not.toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(sentTo("notifications.list")).toHaveLength(2));
  });

  it("closes with Escape and with Close, but not on Escape from elsewhere", async () => {
    renderCenter();
    await screen.findByText("No notifications");
    const center = screen.getByRole("complementary", { name: "Notifications" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(center, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
