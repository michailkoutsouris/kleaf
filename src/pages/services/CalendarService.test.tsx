import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setFormatOverride } from "@/lib/formats";
import { setLanguage } from "@/lib/i18n";
import type { CalendarPageData } from "@/lib/calendar-events";
import { preferenceKey } from "@/shared/preferences";

const useRpcQueryMock = vi.fn();
const saveCalendarMock = vi.hoisted(() => vi.fn());
const changeViewMock = vi.fn();
const navigateMock = vi.fn();

vi.mock("@fullcalendar/react", async () => {
  const React = await import("react");

  return {
    default: React.forwardRef<
      { getApi: () => Record<string, () => void> },
      {
        events?: Array<{ id?: string; title?: string }>;
        initialView?: string;
        firstDay?: number;
        locale?: string;
      }
    >(({ events = [], initialView, firstDay, locale }, ref) => {
      React.useImperativeHandle(ref, () => ({
        getApi: () => ({
          changeView: changeViewMock,
          prev: navigateMock,
          next: navigateMock,
          today: navigateMock,
          updateSize: () => undefined,
        }),
      }));

      return (
        <div
          data-testid="full-calendar"
          data-view={initialView}
          data-first-day={firstDay}
          data-locale={locale}
        >
          {events.map((event) => (
            <div key={event.id}>{event.title}</div>
          ))}
        </div>
      );
    }),
  };
});

// The page's actions go to the top bar; here the mocked shell shows them.
const pageActions = vi.hoisted(() => ({ current: null as ReactNode }));
vi.mock("@/context/PageActionsContext", () => ({
  useSetPageActions: (actions: ReactNode) => {
    pageActions.current = actions;
  },
}));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/lib/calendar-storage", () => ({
  saveCalendarEvent: vi.fn(),
  deleteCalendarEvent: vi.fn(),
  saveCalendar: (...args: unknown[]) => saveCalendarMock(...args),
  deleteCalendar: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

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
      {pageActions.current}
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

import CalendarService from "@/pages/services/CalendarService";

const CALENDAR_DATA: CalendarPageData = {
  calendars: [
    {
      id: "sales",
      title: "Sales",
      color: "#f43f5e",
      defaultVisible: true,
    },
    {
      id: "customers",
      title: "Customers",
      color: "#06b6d4",
      defaultVisible: false,
    },
    {
      id: "custom",
      title: "Custom Events",
      color: "#64748b",
      defaultVisible: true,
    },
  ],
  events: [
    {
      id: "sale:SAL-001",
      calendarId: "sales",
      title: "Sale: Anna",
      start: "2026-05-01",
      allDay: true,
      editable: false,
      source: "operation",
      recordId: "SAL-001",
      recordTable: "customerSales",
    },
    {
      id: "customer:CUS-001",
      calendarId: "customers",
      title: "Customer since: Anna",
      start: "2026-05-02",
      allDay: true,
      editable: false,
      source: "operation",
      recordId: "CUS-001",
      recordTable: "customers",
    },
    {
      id: "custom:CAL-001",
      calendarId: "custom",
      title: "Team planning",
      start: "2026-05-03T09:00:00.000Z",
      end: "2026-05-03T10:00:00.000Z",
      allDay: false,
      editable: true,
      source: "custom",
      recordId: "CAL-001",
      recordTable: "calendarEvents",
      location: "Office",
    },
  ],
  metrics: {
    totalEvents: 3,
    customEvents: 1,
    operationEvents: 2,
    upcomingEvents: 2,
  },
};

describe("/operations/calendar", () => {
  beforeEach(() => {
    setLanguage("en");
    window.localStorage.removeItem(preferenceKey("calendarView"));
    changeViewMock.mockReset();
    navigateMock.mockReset();
    useRpcQueryMock.mockReset();
    useRpcQueryMock.mockReturnValue({
      data: CALENDAR_DATA,
      isPending: false,
      hasResolvedOnce: true,
    });
  });

  it("counts the events shown and shows only default-visible calendars initially", async () => {
    render(<CalendarService />);

    // The server's upcoming count stays in view beside what is shown.
    expect(await screen.findByText("Showing 2 of 3 events · Upcoming: 2")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Sale: Anna")).toBeInTheDocument();
      expect(screen.getByText("Team planning")).toBeInTheDocument();
    });
    expect(screen.queryByText("Customer since: Anna")).not.toBeInTheDocument();
  });

  it("filters rendered events from calendar checkboxes and search", async () => {
    const user = userEvent.setup();

    render(<CalendarService />);

    await waitFor(() => {
      expect(screen.getByText("Sale: Anna")).toBeInTheDocument();
    });

    // Faceted "Calendars" filter — a popover of option rows, not a menu.
    // expanded:false picks the popover trigger over its own "Clear" reset.
    await user.click(
      screen.getByRole("button", { name: /Calendars/, expanded: false }),
    );
    await user.click(await screen.findByRole("option", { name: /Sales/ }));
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByText("Sale: Anna")).not.toBeInTheDocument();
      expect(screen.getByText("Team planning")).toBeInTheDocument();
    });

    // Search is collapsed behind its button until opened.
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.type(screen.getByPlaceholderText("Search events"), "office");

    await waitFor(() => {
      expect(screen.getByText("Team planning")).toBeInTheDocument();
      expect(screen.queryByText("Customer since: Anna")).not.toBeInTheDocument();
    });
  });

  it("starts the week on the format locale's first day and formats in that locale", async () => {
    setFormatOverride("en-US");
    const { unmount } = render(<CalendarService />);
    const calendar = await screen.findByTestId("full-calendar");
    expect(calendar).toHaveAttribute("data-first-day", "0");
    expect(calendar).toHaveAttribute("data-locale", "en-US");
    unmount();

    setFormatOverride("de-DE");
    render(<CalendarService />);
    expect(await screen.findByTestId("full-calendar")).toHaveAttribute("data-first-day", "1");
    setFormatOverride(null);
  });

  it("changes FullCalendar views from the shared view controls, with no staff timeline", async () => {
    const user = userEvent.setup();

    render(<CalendarService />);

    expect(
      screen.getAllByRole("radio").map((radio) => radio.textContent),
    ).toEqual(["Month", "Week", "Day", "Agenda"]);
    await user.click(screen.getByRole("radio", { name: "Month" }));
    expect(changeViewMock).toHaveBeenCalledWith("dayGridMonth");

    await user.click(screen.getByRole("radio", { name: "Agenda" }));
    expect(changeViewMock).toHaveBeenCalledWith("listWeek");
  });

  it("shows a newly added local calendar's events, as it shows by default", async () => {
    const { rerender } = render(<CalendarService />);
    await screen.findByText("Team planning");

    useRpcQueryMock.mockReturnValue({
      data: {
        ...CALENDAR_DATA,
        calendars: [
          ...CALENDAR_DATA.calendars,
          { id: "CLS-1", title: "Workshop", color: "#0f766e", defaultVisible: true, version: 1 },
        ],
        events: [
          ...CALENDAR_DATA.events,
          {
            id: "custom:CAL-002",
            calendarId: "CLS-1",
            title: "Lift inspection",
            start: "2026-05-04",
            allDay: true,
            editable: true,
            source: "custom",
            recordId: "CAL-002",
          },
        ],
      },
      isPending: false,
      hasResolvedOnce: true,
    });
    rerender(<CalendarService />);

    expect(await screen.findByText("Lift inspection")).toBeInTheDocument();
    expect(screen.queryByText("Customer since: Anna")).not.toBeInTheDocument();
  });

  it("keeps the last range's events under the stale-data notice when a new range fails", async () => {
    const { rerender } = render(<CalendarService />);
    await screen.findByText("Team planning");

    // A new range's failed query has no data: placeholderData only covers pending.
    useRpcQueryMock.mockReturnValue({ data: undefined, isPending: false, error: new Error("offline") });
    rerender(<CalendarService />);

    expect(screen.getByText("This list couldn't be refreshed. It shows what was loaded last.")).toBeInTheDocument();
    expect(screen.getByText("Team planning")).toBeInTheDocument();
    expect(screen.queryByText("Unable to load data. Please try again.")).not.toBeInTheDocument();
  });

  it("shows the error state when the first load fails", () => {
    useRpcQueryMock.mockReturnValue({ data: undefined, isPending: false, error: new Error("offline") });
    render(<CalendarService />);

    expect(screen.getByText("Unable to load data. Please try again.")).toBeInTheDocument();
  });

  it("lists only the local calendars and saves an edit to one with its version", async () => {
    const user = userEvent.setup();
    saveCalendarMock.mockResolvedValue({ id: "CLS-1", title: "Garage" });
    useRpcQueryMock.mockReturnValue({
      data: {
        ...CALENDAR_DATA,
        calendars: [
          ...CALENDAR_DATA.calendars,
          { id: "CLS-1", title: "Workshop", color: "#0f766e", defaultVisible: true, version: 3 },
        ],
      },
      isPending: false,
      hasResolvedOnce: true,
    });

    render(<CalendarService />);
    await user.click(screen.getByRole("button", { name: "Local calendars" }));
    const dialog = await screen.findByRole("dialog", { name: "Local calendars" });
    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Workshop"]);

    await user.click(within(dialog).getByRole("button", { name: "Edit calendar" }));
    const form = await screen.findByRole("dialog", { name: "Edit calendar" });
    await user.clear(within(form).getByLabelText(/Calendar name/));
    await user.type(within(form).getByLabelText(/Calendar name/), "Garage");
    await user.click(within(form).getByRole("switch", { name: "Show by default" }));
    await user.click(within(form).getByRole("button", { name: /Save/ }));

    await waitFor(() =>
      expect(saveCalendarMock).toHaveBeenCalledWith({
        id: "CLS-1",
        expectedVersion: 3,
        title: "Garage",
        color: "#0f766e",
        defaultVisible: false,
      }),
    );
  });

  it("restores and persists the cached calendar view", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(preferenceKey("calendarView"), JSON.stringify("dayGridMonth"));

    render(<CalendarService />);

    expect(await screen.findByTestId("full-calendar")).toHaveAttribute(
      "data-view",
      "dayGridMonth",
    );

    await user.click(screen.getByRole("radio", { name: "Day" }));

    expect(window.localStorage.getItem(preferenceKey("calendarView"))).toBe(
      JSON.stringify("timeGridDay"),
    );
  });

  it("opens on the week view when the cached view was the removed staff timeline", async () => {
    window.localStorage.setItem(
      preferenceKey("calendarView"),
      JSON.stringify("resourceTimelineMonth"),
    );

    render(<CalendarService />);

    expect(await screen.findByTestId("full-calendar")).toHaveAttribute(
      "data-view",
      "timeGridWeek",
    );
  });
});
