import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";

describe("ProfileAvatarEditorDialog", () => {
  it("takes the photo only from a file chosen on the computer, never from a link", () => {
    render(
      <ProfileAvatarEditorDialog open onOpenChange={vi.fn()} title="Profile photo" onSave={vi.fn()} />,
    );

    expect(screen.getByRole("button", { name: "Upload image" })).toBeEnabled();
    const fileInputs = document.querySelectorAll<HTMLInputElement>('input[type="file"]');
    expect(fileInputs).toHaveLength(1);
    expect(fileInputs[0].accept).toBe("image/png,image/jpeg,image/webp");

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /link/i })).not.toBeInTheDocument();
  });
});
