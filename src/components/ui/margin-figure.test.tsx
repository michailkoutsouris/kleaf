import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { MarginFigure } from "./margin-figure";
import { setFormatOverride } from "@/lib/formats";

beforeEach(() => setFormatOverride("en-US"));

describe("MarginFigure", () => {
  it("shows a dash, and no Low margin badge, when there is no cost to compare", () => {
    const { container } = render(<MarginFigure price={10} cost={0} />);
    expect(container).toHaveTextContent(/^—$/);
  });

  it("marks a thin margin as Low margin", () => {
    render(<MarginFigure price={10} cost={9} />);
    expect(screen.getByText("10.0%")).toBeInTheDocument();
    expect(screen.getByText("Low margin")).toBeInTheDocument();
  });

  it("draws a loss in the danger colour, without the Low margin badge", () => {
    render(<MarginFigure price={10} cost={12.5} />);
    expect(screen.getByText("-25.0%")).toHaveClass("text-destructive");
    expect(screen.queryByText("Low margin")).not.toBeInTheDocument();
  });

  it("shows a healthy margin plainly", () => {
    render(<MarginFigure price={10} cost={5} />);
    expect(screen.getByText("50.0%")).not.toHaveClass("text-destructive");
    expect(screen.queryByText("Low margin")).not.toBeInTheDocument();
  });
});
