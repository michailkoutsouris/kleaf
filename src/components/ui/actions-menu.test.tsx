import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ACTION_TONES } from "@/components/ui/actions-dialog";
import { ActionsMenu } from "@/components/ui/actions-menu";
import { Mail, Trash2 } from "@/components/ui/phosphor-icons";

describe("ActionsMenu", () => {
  it("lists every group with a rule between them, skips an empty one, and runs the pick after closing", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(
      <ActionsMenu
        onAction={onAction}
        sections={[
          { key: "send", title: "Send", options: [{ key: "email", icon: Mail, accent: ACTION_TONES.neutral, title: "Email", description: "" }] },
          { key: "none", title: "Nothing", options: [] },
          {
            key: "record",
            title: "Record",
            options: [
              { key: "delete", icon: Trash2, accent: ACTION_TONES.danger, title: "Delete", description: "", enabled: false, reason: "It has payments." },
            ],
          },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.getAllByRole("group")).toHaveLength(2);
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute("data-tip", "It has payments.");

    await user.click(screen.getByRole("menuitem", { name: "Email" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onAction).toHaveBeenCalledWith("email");
  });
});
