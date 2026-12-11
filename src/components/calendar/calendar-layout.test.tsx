import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type FullCalendar from "@fullcalendar/react";

import { useCalendarLayout } from "@/components/calendar/calendar-layout";
import { getPreference } from "@/lib/preferences";
import { parsePreference } from "@/shared/preferences";

const updateSize = vi.fn();

// jsdom has no PointerEvent: a mouse event with a pointer id stands in.
class TestPointerEvent extends MouseEvent {
  pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}
window.PointerEvent = TestPointerEvent as typeof PointerEvent;

function Harness() {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const calendarRef = useRef({ getApi: () => ({ updateSize }) } as unknown as FullCalendar);
  const layout = useCalendarLayout({ view: "timeGridWeek", shellRef, calendarRef });
  return (
    <div ref={shellRef} data-testid="shell" style={layout.style}>
      <table>
        <thead>
          <tr>
            <th>{layout.dayHeaderContent({ text: "Mon" })}</th>
          </tr>
        </thead>
      </table>
    </div>
  );
}

describe("calendar layout", () => {
  beforeEach(() => {
    localStorage.clear();
    updateSize.mockClear();
    Element.prototype.setPointerCapture = () => undefined;
  });

  it("sets the day columns' width by dragging a divider, keeps it per view, and resets it on double-click", () => {
    render(<Harness />);
    const divider = screen.getByRole("separator");
    const shell = screen.getByTestId("shell");

    fireEvent.pointerDown(divider, { pointerId: 1, button: 0, clientX: 100 });
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: 250 });
    expect(shell.style.getPropertyValue("--kleaf-calendar-col")).toBe("150px");
    expect(updateSize).toHaveBeenCalled();
    fireEvent.pointerUp(divider, { pointerId: 1, clientX: 300 });

    expect(shell.style.getPropertyValue("--kleaf-calendar-col")).toBe("200px");
    expect(getPreference("calendarLayout")).toEqual({ timeGridWeek: { col: 200 } });

    fireEvent.doubleClick(divider);
    expect(shell.style.getPropertyValue("--kleaf-calendar-col")).toBe("");
    expect(getPreference("calendarLayout")).toEqual({});
  });

  it("reads only the numbers of a stored layout", () => {
    expect(parsePreference("calendarLayout", JSON.stringify({ timeGridWeek: { col: 200, row: "tall" }, dayGridMonth: { cols: { a: 1 } } }))).toEqual({
      timeGridWeek: { col: 200 },
      dayGridMonth: {},
    });
  });
});
