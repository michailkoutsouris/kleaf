import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import PersonnelTable from "@/components/personnel/PersonnelTable";
import type { Personnel } from "@/lib/storage";

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const person = {
  id: "PER-1",
  fullName: "Eleni Papadopoulou",
  employmentType: "full_time",
  employmentStatus: "active",
  taxId: "094259216",
  workLocation: "Main workshop",
  payType: "salary",
} as unknown as Personnel;

describe("PersonnelTable", () => {
  // The list used to show these under the name, department and status.
  it("keeps the tax ID, work location and pay type one click away in Columns", async () => {
    const user = userEvent.setup();
    render(<PersonnelTable personnel={[person]} onEdit={vi.fn()} />);

    expect(screen.queryByText("094259216")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Columns" }));
    for (const label of ["Tax ID", "Work Location", "Pay Type"]) {
      await user.click(screen.getByRole("menuitem", { name: label }));
    }
    await user.keyboard("{Escape}");

    expect(screen.getByText("094259216")).toBeInTheDocument();
    expect(screen.getByText("Main workshop")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Pay Type/ })).toBeInTheDocument();
  });
});
