import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HorizontalScrollFades } from "@/components/ui/horizontal-scroll-fades";

describe("HorizontalScrollFades", () => {
  it("shows edge fades for the directions with hidden content", async () => {
    const { container } = render(
      <HorizontalScrollFades viewportClassName="pb-2">
        <div>Wide content</div>
      </HorizontalScrollFades>,
    );
    const viewport = container.querySelector<HTMLDivElement>(
      "[data-horizontal-scroll-viewport]",
    );
    const leftFade = container.querySelector<HTMLDivElement>(
      "[data-horizontal-scroll-fade='left']",
    );
    const rightFade = container.querySelector<HTMLDivElement>(
      "[data-horizontal-scroll-fade='right']",
    );

    expect(viewport).not.toBeNull();
    expect(leftFade).not.toBeNull();
    expect(rightFade).not.toBeNull();
    expect(viewport).toHaveClass(
      "korvin-scrollbar-hidden",
      "overflow-x-auto",
      "pb-2",
    );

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

    viewport!.scrollLeft = 240;
    fireEvent.scroll(viewport!);

    await waitFor(() => {
      expect(leftFade).toHaveClass("opacity-100");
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
