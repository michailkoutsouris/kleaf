import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { VerticalScrollFades } from "@/components/ui/vertical-scroll-fades";

describe("VerticalScrollFades", () => {
  it("hides the scrollbar and fades only toward hidden content", async () => {
    const { container } = render(
      <VerticalScrollFades surface="sidebar" viewportClassName="px-2">
        <div>Tall content</div>
      </VerticalScrollFades>,
    );
    const viewport = container.querySelector<HTMLDivElement>(
      "[data-vertical-scroll-viewport]",
    );
    const topFade = container.querySelector<HTMLDivElement>(
      "[data-vertical-scroll-fade='top']",
    );
    const bottomFade = container.querySelector<HTMLDivElement>(
      "[data-vertical-scroll-fade='bottom']",
    );

    expect(viewport).not.toBeNull();
    // overflow-x-hidden is load-bearing, not cosmetic: setting only overflow-y
    // makes the x axis compute to `auto`, so a child even a sub-pixel wider
    // turns this into a horizontally scrollable box — invisibly, since the
    // scrollbar is hidden. That is what let the collapsed sidebar's icons be
    // swiped sideways. This is a VERTICAL scroller only.
    expect(viewport).toHaveClass(
      "korvin-scrollbar-hidden",
      "overflow-y-auto",
      "overflow-x-hidden",
      "px-2",
    );
    expect(topFade).toHaveClass("from-sidebar");
    expect(bottomFade).toHaveClass("from-sidebar");

    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 900 },
      scrollTop: { configurable: true, value: 0, writable: true },
    });
    fireEvent.scroll(viewport!);

    await waitFor(() => {
      expect(topFade).toHaveClass("opacity-0");
      expect(bottomFade).toHaveClass("opacity-100");
    });

    viewport!.scrollTop = 250;
    fireEvent.scroll(viewport!);

    await waitFor(() => {
      expect(topFade).toHaveClass("opacity-100");
      expect(bottomFade).toHaveClass("opacity-100");
    });

    viewport!.scrollTop = 500;
    fireEvent.scroll(viewport!);

    await waitFor(() => {
      expect(topFade).toHaveClass("opacity-100");
      expect(bottomFade).toHaveClass("opacity-0");
    });
  });
});
