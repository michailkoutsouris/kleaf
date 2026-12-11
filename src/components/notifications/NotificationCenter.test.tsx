import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { businessWrapper } from "@/test/business";

import { NotificationCenter, useAttentionSync } from "@/components/notifications/NotificationCenter";
import type { NotificationRecord } from "@/lib/notifications-storage";

const state = vi.hoisted(() => ({
  list: undefined as unknown,
  isPending: false,
  isError: false,
  reminders: undefined as unknown,
  refetch: vi.fn(),
}));
vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (name: string) =>
    name === "notifications.list"
      ? { data: state.list, isPending: state.isPending, isError: state.isError, refetch: state.refetch }
      : name === "reminders.listReminders"
        ? { data: state.reminders }
        : { data: undefined },
}));
const storage = vi.hoisted(() => ({
  markNotificationsRead: vi.fn(async () => ({ updated: 1 })),
  dismissNotification: vi.fn(async () => ({ dismissed: 1 })),
  clearNotifications: vi.fn(async () => ({ dismissed: 2 })),
  syncAttentionNotifications: vi.fn(async () => ({ recorded: 0 })),
}));
vi.mock("@/lib/notifications-storage", () => storage);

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
const renderCenter = (open = true) =>
  render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <NotificationCenter open={open} onClose={onClose} />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  Object.assign(state, { list: undefined, isPending: false, isError: false, reminders: undefined });
  vi.clearAllMocks();
});

const computerZone = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  process.env.TZ = computerZone;
});

describe("the notification center", () => {
  it("lists notifications newest first by day, marks the unread and words attention rows in the window's language", () => {
    const now = new Date(2026, 11, 3, 0, 10);
    vi.setSystemTime(now);
    state.list = [
      row({ id: "a", createdAt: now.getTime() - 60_000, title: "Brake pads", source: "attention", kind: "warning", body: "Out of stock", attention: { category: "low_stock", meta: { stock: 2, min: 5 } } }),
      row({ id: "b", createdAt: new Date(2026, 11, 2, 12).getTime(), title: "Sale deleted", readAt: Date.now() }),
      row({ id: "c", createdAt: new Date(2026, 11, 1, 12).getTime(), kind: "error", title: "Couldn't print" }),
    ];
    renderCenter();
    const center = screen.getByRole("complementary", { name: "Notifications" });
    const days = within(center).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(days.slice(0, 2)).toEqual(["Today", "Yesterday"]);
    expect(days).toHaveLength(3);
    const items = within(center).getAllByRole("listitem");
    expect(items.map((item) => item.hasAttribute("data-unread"))).toEqual([true, false, true]);
    expect(items[0]).toHaveTextContent("Brake pads, Unread");
    expect(items[0]).toHaveTextContent("Low stock: 2 (min 5)");
  });

  it("groups by the business's days, not the computer's", () => {
    // 00:30 on 4 December in Auckland, still 3 December on a UTC computer.
    process.env.TZ = "UTC";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T11:30:00Z"));
    state.list = [
      row({ id: "a", createdAt: Date.parse("2026-12-03T11:20:00Z"), title: "After midnight there" }),
      row({ id: "b", createdAt: Date.parse("2026-12-03T10:50:00Z"), title: "Before midnight there" }),
    ];
    render(
      <MemoryRouter>
        <NotificationCenter open onClose={onClose} />
      </MemoryRouter>,
      { wrapper: businessWrapper({ timeZone: "Pacific/Auckland" }) },
    );
    const center = screen.getByRole("complementary", { name: "Notifications" });
    expect(within(center).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Today", "Yesterday"]);
  });

  it("runs an action: opens its link's route, marks the notification read and closes", () => {
    state.list = [row({ actions: [{ to: "customer", id: "CUS-1" }] })];
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Open customer" }));
    expect(screen.getByRole("status", { name: "where" })).toHaveTextContent("/operations/customers/customer/CUS-1");
    expect(storage.markNotificationsRead).toHaveBeenCalledWith("n1");
    expect(onClose).toHaveBeenCalled();
  });

  it("dismisses one, marks all read, and clears all only once confirmed", async () => {
    state.list = [row({})];
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss: Changes saved" }));
    expect(storage.dismissNotification).toHaveBeenCalledWith("n1");
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    expect(storage.markNotificationsRead).toHaveBeenCalledWith();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(storage.clearNotifications).not.toHaveBeenCalled();
    const confirm = screen.getByRole("alertdialog", { name: "Clear all notifications?" });
    await holdToConfirm(within(confirm).getByRole("button", { name: "Hold to clear all" }));
    expect(storage.clearNotifications).toHaveBeenCalledTimes(1);
  });

  it("has nothing to mark or clear when it is empty, and says so", () => {
    state.list = [];
    renderCenter();
    expect(screen.getByText("No notifications")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all read" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear all" })).toBeDisabled();
  });

  it("shows loading, then an error it can try again", () => {
    state.isPending = true;
    const { unmount } = renderCenter();
    expect(document.querySelector("[aria-busy='true']")).not.toBeNull();
    unmount();

    state.isPending = false;
    state.isError = true;
    renderCenter();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it("closes with Escape and with Close, but not on Escape from elsewhere", () => {
    state.list = [];
    renderCenter();
    const center = screen.getByRole("complementary", { name: "Notifications" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(center, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("the attention sync", () => {
  function Sync() {
    useAttentionSync();
    return null;
  }

  it("records Needs attention once the reminders load and again only when they change", () => {
    const { rerender } = render(<Sync />);
    expect(storage.syncAttentionNotifications).not.toHaveBeenCalled();
    const loaded = { reminders: [] };
    state.reminders = loaded;
    rerender(<Sync />);
    rerender(<Sync />);
    expect(storage.syncAttentionNotifications).toHaveBeenCalledTimes(1);
    state.reminders = { reminders: [{ id: "x" }] };
    rerender(<Sync />);
    expect(storage.syncAttentionNotifications).toHaveBeenCalledTimes(2);
  });
});
