import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ScrollFades } from "@/components/ui/scroll-fades";

describe("ScrollFades", () => {
  it("vertically, hides the scrollbar and fades only toward hidden content", async () => {
    const { container } = render(
      <ScrollFades axis="y" viewportClassName="px-2">
        <div>Tall content</div>
      </ScrollFades>,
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
    // scrollbar is hidden, yet it can still be swiped sideways. This is a
    // VERTICAL scroller only.
    expect(viewport).toHaveClass(
      "kleaf-scrollbar-hidden",
      "overflow-y-auto",
      "overflow-x-hidden",
      "px-2",
    );
    expect(topFade).toHaveClass("from-background");
    expect(bottomFade).toHaveClass("from-background");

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

  it("horizontally, fades the side with hidden content", async () => {
    const { container } = render(
      <ScrollFades axis="x" viewportClassName="pb-2">
        <div>Wide content</div>
      </ScrollFades>,
    );
    const viewport = container.querySelector<HTMLDivElement>("[data-horizontal-scroll-viewport]");
    const leftFade = container.querySelector<HTMLDivElement>("[data-horizontal-scroll-fade='left']");
    const rightFade = container.querySelector<HTMLDivElement>("[data-horizontal-scroll-fade='right']");
    expect(viewport).toHaveClass("kleaf-scrollbar-hidden", "overflow-x-auto", "pb-2");

    Object.defineProperties(viewport, {
      clientWidth: { configurable: true, value: 800 },
      scrollLeft: { configurable: true, value: 0, writable: true },
      scrollWidth: { configurable: true, value: 1280 },
    });
    fireEvent.scroll(viewport!);
    await waitFor(() => {
      expect(leftFade).toHaveClass("opacity-0");
      expect(rightFade).toHaveClass("opacity-100");
    });

    viewport!.scrollLeft = 480;
    fireEvent.scroll(viewport!);
    await waitFor(() => {
      expect(leftFade).toHaveClass("opacity-100");
      expect(rightFade).toHaveClass("opacity-0");
    });
  });
});
