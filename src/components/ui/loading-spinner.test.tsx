import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoadingSpinner } from "@/components/ui/loading-spinner";

describe("LoadingSpinner", () => {
  it("spins the Fade Arc only when the OS allows motion", () => {
    render(<LoadingSpinner aria-label="Loading records" />);

    const spinner = screen.getByLabelText("Loading records");
    const glyph = spinner.querySelector("svg");

    expect(spinner).toHaveAttribute("data-loading-spinner");
    expect(spinner).not.toHaveAttribute("aria-hidden");
    expect(glyph?.querySelectorAll("linearGradient")).toHaveLength(2);
    expect(glyph?.querySelectorAll("path")).toHaveLength(2);
    // `motion-safe:` compiles to `prefers-reduced-motion: no-preference`.
    expect(glyph).toHaveClass("motion-safe:animate-spin");
  });

  it("removes the legacy CSS rotation class so the glyph does not spin twice", () => {
    const { container } = render(
      <LoadingSpinner className="mr-2 h-5 w-5 animate-spin text-primary" />,
    );

    const spinner = container.querySelector("[data-loading-spinner]");
    expect(spinner).toHaveClass("mr-2", "h-5", "w-5", "text-primary");
    expect(spinner).not.toHaveClass("animate-spin");
    expect(spinner).toHaveAttribute("aria-hidden", "true");
  });
});
