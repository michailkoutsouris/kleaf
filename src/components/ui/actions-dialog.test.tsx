import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  ACTION_ACCENTS,
  ActionsDialog,
} from "@/components/ui/actions-dialog";
import { Check, CircleOff } from "@/components/ui/phosphor-icons";

function Harness({ onSubmit }: { onSubmit: () => void }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  return (
    <ActionsDialog
      open
      onClose={() => {}}
      title="Order actions"
      badge={{ label: "Draft", variant: "outline" }}
      description="POR-1"
      aria-label="Order actions"
      sections={[
        {
          key: "status",
          title: "Status",
          options: [
            {
              key: "approve",
              icon: Check,
              accent: ACTION_ACCENTS.emerald,
              title: "Approve",
              description: "Approve the order.",
            },
            {
              key: "decline",
              icon: CircleOff,
              accent: ACTION_ACCENTS.rose,
              title: "Decline",
              description: "Decline the order.",
              enabled: false,
              reason: "Not available for a draft order.",
            },
          ],
        },
      ]}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={onSubmit}
    />
  );
}

describe("ActionsDialog", () => {
  it("commits the selected option via the Apply footer and blocks disabled ones", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    // Disabled option shows its reason and cannot be chosen.
    expect(screen.getByText("Not available for a draft order.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /decline/i })).toBeDisabled();

    // Apply is inert until an enabled option is selected.
    const apply = screen.getByRole("button", { name: /apply/i });
    expect(apply).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /approve/i }));
    expect(apply).toBeEnabled();

    fireEvent.click(apply);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("renders a loading body with a Close-only footer until the record arrives", () => {
    render(
      <ActionsDialog
        open
        onClose={() => {}}
        title="Order actions"
        loading
        sections={[]}
        selectedKey={null}
        onSelect={() => {}}
        onSubmit={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /close/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /apply/i })).toBeNull();
  });
});
