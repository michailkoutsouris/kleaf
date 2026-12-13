import { act, render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GlideHighlight } from "@/components/ui/glide-highlight";

describe("GlideHighlight", () => {
  it("marks its list while a row is highlighted, so rows drop their own wash", async () => {
    const { container } = render(
      <div className="kleaf-glide">
        <GlideHighlight />
        <div className="kleaf-option">One</div>
        <div className="kleaf-option" aria-disabled="true">Two</div>
      </div>,
    );
    const list = container.firstElementChild as HTMLElement;
    const [one, two] = Array.from(list.querySelectorAll<HTMLElement>(".kleaf-option"));
    expect(list.hasAttribute("data-glide-active")).toBe(false);

    act(() => one.setAttribute("data-highlighted", ""));
    await waitFor(() => expect(list.hasAttribute("data-glide-active")).toBe(true));

    // A disabled row never takes the highlight.
    act(() => {
      one.removeAttribute("data-highlighted");
      two.setAttribute("data-highlighted", "");
    });
    await waitFor(() => expect(list.hasAttribute("data-glide-active")).toBe(false));
  });
});
