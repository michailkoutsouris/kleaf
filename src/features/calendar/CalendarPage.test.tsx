import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PageActionsProvider, usePageActions } from "@/context/PageActionsContext";
import { setFormatOverride } from "@/lib/formats";
import { queryClient, refreshAfterChange } from "@/lib/query-client";
import type { CalendarPageData } from "./calendar-events";
import { preferenceKey } from "@/shared/preferences";

const changeViewMock = vi.fn();

// FullCalendar draws nothing in jsdom: a stand-in lists its events and, like
// the real one, reports the dates it shows through datesSet when it steps.
vi.mock("@fullcalendar/react", async () => {
  const React = await import("react");
  type Props = {
    events?: Array<{ id?: string; title?: string }>;
    initialView?: string;
    firstDay?: number;
    locale?: string;
    datesSet?: (arg: unknown) => void;
  };
  return {
    default: React.forwardRef<{ getApi: () => Record<string, unknown> }, Props>((props, ref) => {
      const latest = React.useRef(props);
      latest.current = props;
      React.useImperativeHandle(ref, () => {
        let shown = new Date();
        const step = (months: number) => {
          shown = new Date(shown.getFullYear(), shown.getMonth() + months, 1);
          latest.current.datesSet?.({ start: shown, view: { type: latest.current.initialView, title: "", calendar: { getDate: () => shown } } });
        };
        return {
          getApi: () => ({ changeView: changeViewMock, prev: () => step(-1), next: () => step(1), today: () => undefined, updateSize: () => undefined }),
        };
      });
      const { events = [], initialView, firstDay, locale } = props;
      return (
        <div data-testid="full-calendar" data-view={initialView} data-first-day={firstDay} data-locale={locale}>
          {events.map((event) => (
            <div key={event.id}>{event.title}</div>
          ))}
        </div>
      );
    }),
  };
});

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

import CalendarPage from "./CalendarPage";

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

/**
 * The local service: `answer` gives the calendar page's data for a range (a
 * Response is a refusal). Returns what the page sent to an RPC.
 */
function serve(answer: (range: { from: string; to: string }) => CalendarPageData | Response = () => CALENDAR_DATA) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const args = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("calendar.listCalendarPageData")) {
      const data = answer(args);
      return data instanceof Response ? data : Response.json(data);
    }
    if (url.endsWith("calendar.upsertCalendar")) return Response.json({ id: args.id, title: args.title });
    return Response.json(url.endsWith("settings.getSettings") ? { currency: "EUR" } : []);
  });
  vi.stubGlobal("fetch", fetchMock);
  return (rpc: string) => fetchMock.mock.calls.filter(([url]) => url === `/api/rpc/${rpc}`).map(([, init]) => JSON.parse(String(init?.body)));
}

const offline = () => Response.json({ code: "INTERNAL_ERROR", message: "offline" }, { status: 500 });

/** The page head's actions, where the app shell shows them. */
const PageHead = () => <header aria-label="Page head">{usePageActions()}</header>;

const renderPage = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <PageActionsProvider>
        <PageHead />
        <CalendarPage />
      </PageActionsProvider>
    </QueryClientProvider>,
  );

describe("/operations/calendar", () => {
  beforeEach(() => window.localStorage.removeItem(preferenceKey("calendarView")));
  afterEach(() => {
    queryClient.clear();
    setFormatOverride(null);
  });

  it("counts the events shown and shows only default-visible calendars initially", async () => {
    serve();
    renderPage();

    // The server's upcoming count stays in view beside what is shown.
    expect(await screen.findByText("Showing 2 of 3 events · Upcoming: 2")).toBeInTheDocument();
    expect(screen.getByText("Sale: Anna")).toBeInTheDocument();
    expect(screen.getByText("Team planning")).toBeInTheDocument();
    expect(screen.queryByText("Customer since: Anna")).not.toBeInTheDocument();
  });

  it("filters rendered events from calendar checkboxes and search", async () => {
    const user = userEvent.setup();
    serve();
    renderPage();
    await screen.findByText("Sale: Anna");

    // Faceted "Calendars" filter — a popover of option rows, not a menu.
    // expanded:false picks the popover trigger over its own "Clear" reset.
    await user.click(screen.getByRole("button", { name: /Calendars/, expanded: false }));
    await user.click(await screen.findByRole("option", { name: /Sales/ }));
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByText("Sale: Anna")).not.toBeInTheDocument());
    expect(screen.getByText("Team planning")).toBeInTheDocument();

    // Search is collapsed behind its button until opened.
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.type(screen.getByPlaceholderText("Search events"), "office");

    await waitFor(() => expect(screen.getByText("Team planning")).toBeInTheDocument());
    expect(screen.queryByText("Customer since: Anna")).not.toBeInTheDocument();
  });

  it("starts the week on the format locale's first day and formats in that locale", async () => {
    serve();
    setFormatOverride("en-US");
    const { unmount } = renderPage();
    const calendar = await screen.findByTestId("full-calendar");
    expect(calendar).toHaveAttribute("data-first-day", "0");
    expect(calendar).toHaveAttribute("data-locale", "en-US");
    unmount();

    setFormatOverride("de-DE");
    renderPage();
    expect(await screen.findByTestId("full-calendar")).toHaveAttribute("data-first-day", "1");
  });

  it("changes FullCalendar views from the shared view controls, with no staff timeline", async () => {
    const user = userEvent.setup();
    serve();
    renderPage();
    await screen.findByTestId("full-calendar");

    expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Month", "Week", "Day", "Agenda"]);
    await user.click(screen.getByRole("radio", { name: "Month" }));
    expect(changeViewMock).toHaveBeenCalledWith("dayGridMonth");

    await user.click(screen.getByRole("radio", { name: "Agenda" }));
    expect(changeViewMock).toHaveBeenCalledWith("listWeek");
  });

  it("shows a newly added local calendar's events, as it shows by default", async () => {
    let data = CALENDAR_DATA;
    serve(() => data);
    renderPage();
    await screen.findByText("Team planning");

    data = {
      ...CALENDAR_DATA,
      calendars: [...CALENDAR_DATA.calendars, { id: "CLS-1", title: "Workshop", color: "#0f766e", defaultVisible: true, version: 1 }],
      events: [
        ...CALENDAR_DATA.events,
        { id: "custom:CAL-002", calendarId: "CLS-1", title: "Lift inspection", start: "2026-05-04", allDay: true, editable: true, source: "custom", recordId: "CAL-002" },
      ],
    };
    // The service announces the commit, as it does for every write.
    act(() => refreshAfterChange("records"));

    expect(await screen.findByText("Lift inspection")).toBeInTheDocument();
    expect(screen.queryByText("Customer since: Anna")).not.toBeInTheDocument();
  });

  it("keeps the last range's events under the stale-data notice when a new range fails", async () => {
    const user = userEvent.setup();
    const first = { from: "", to: "" };
    serve((range) => {
      if (!first.from) Object.assign(first, range);
      return range.from === first.from ? CALENDAR_DATA : offline();
    });
    renderPage();
    await screen.findByText("Team planning");

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("This list couldn't be refreshed. It shows what was loaded last.")).toBeInTheDocument();
    expect(screen.getByText("Team planning")).toBeInTheDocument();
    expect(screen.queryByText("Unable to load data. Please try again.")).not.toBeInTheDocument();
  });

  it("shows the error state when the first load fails", async () => {
    serve(offline);
    renderPage();

    expect(await screen.findByText("Unable to load data. Please try again.")).toBeInTheDocument();
  });

  it("lists only the local calendars and saves an edit to one with its version", async () => {
    const user = userEvent.setup();
    const sent = serve(() => ({
      ...CALENDAR_DATA,
      calendars: [...CALENDAR_DATA.calendars, { id: "CLS-1", title: "Workshop", color: "#0f766e", defaultVisible: true, version: 3 }],
    }));
    renderPage();
    await screen.findByText("Team planning");

    await user.click(within(screen.getByRole("banner", { name: "Page head" })).getByRole("button", { name: "Local calendars" }));
    const dialog = await screen.findByRole("dialog", { name: "Local calendars" });
    expect(within(dialog).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Workshop"]);

    await user.click(within(dialog).getByRole("button", { name: "Edit calendar" }));
    const form = await screen.findByRole("dialog", { name: "Edit calendar" });
    await user.clear(within(form).getByLabelText(/Calendar name/));
    await user.type(within(form).getByLabelText(/Calendar name/), "Garage");
    await user.click(within(form).getByRole("switch", { name: "Show by default" }));
    await user.click(within(form).getByRole("button", { name: /Save/ }));

    await waitFor(() =>
      expect(sent("calendar.upsertCalendar")).toEqual([
        { id: "CLS-1", expectedVersion: 3, title: "Garage", color: "#0f766e", defaultVisible: false, clientMutationId: expect.any(String) },
      ]),
    );
  });

  it("restores and persists the cached calendar view", async () => {
    const user = userEvent.setup();
    serve();
    window.localStorage.setItem(preferenceKey("calendarView"), JSON.stringify("dayGridMonth"));
    renderPage();

    expect(await screen.findByTestId("full-calendar")).toHaveAttribute("data-view", "dayGridMonth");

    await user.click(screen.getByRole("radio", { name: "Day" }));

    expect(window.localStorage.getItem(preferenceKey("calendarView"))).toBe(JSON.stringify("timeGridDay"));
  });

  it("opens on the week view when the cached view was the removed staff timeline", async () => {
    serve();
    window.localStorage.setItem(preferenceKey("calendarView"), JSON.stringify("resourceTimelineMonth"));
    renderPage();

    expect(await screen.findByTestId("full-calendar")).toHaveAttribute("data-view", "timeGridWeek");
  });
});
