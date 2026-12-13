import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTableContactLink } from "@/components/ui/data-table-content";

describe("a table's contact cell", () => {
  it("links an email to the mail app and a phone, shown spaced, to the phone app", () => {
    render(
      <>
        <DataTableContactLink kind="email" value="maria@example.test" />
        <DataTableContactLink kind="phone" value="+302101234567" />
      </>,
    );
    expect(screen.getByRole("link", { name: "maria@example.test" })).toHaveAttribute("href", "mailto:maria@example.test");
    expect(screen.getByRole("link", { name: /^\+30 21/ })).toHaveAttribute("href", "tel:+302101234567");
  });

  it("shows text that is no address as text, and the placeholder when there is none", () => {
    const { container } = render(
      <>
        <DataTableContactLink kind="email" value="maria at example" />
        <DataTableContactLink kind="phone" value={null} />
      </>,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(container).toHaveTextContent("maria at example—");
  });
});
