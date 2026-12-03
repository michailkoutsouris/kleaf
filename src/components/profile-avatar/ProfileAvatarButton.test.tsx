import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { setLanguage } from "@/lib/i18n";

const useLocalAvatarUrlMock = vi.fn();

vi.mock("@/lib/local-media", () => ({
  useLocalAvatarUrl: (...args: unknown[]) => useLocalAvatarUrlMock(...args),
}));

describe("ProfileAvatarButton", () => {
  beforeEach(() => {
    setLanguage("en");
    useLocalAvatarUrlMock.mockReset().mockReturnValue(null);
  });

  it("opens update and remove actions from the avatar trigger", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const onRemove = vi.fn();

    useLocalAvatarUrlMock.mockReturnValue("https://example.com/avatar.png");

    render(
      <ProfileAvatarButton
        imageUrl="https://example.com/avatar.png"
        name="Ada Lovelace"
        fallback="AL"
        onUpdate={onUpdate}
        onRemove={onRemove}
        ariaLabel="Change profile photo"
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Change profile photo" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Update" }));

    expect(onUpdate).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Change profile photo" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));

    expect(onRemove).not.toHaveBeenCalled();
    const confirm = await screen.findByRole("alertdialog", { name: "Remove profile photo?" });
    await holdToConfirm(within(confirm).getByRole("button", { name: "Hold to remove photo" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("disables remove when there is no avatar image to clear", async () => {
    const user = userEvent.setup();

    render(
      <ProfileAvatarButton
        name="Ada Lovelace"
        fallback="AL"
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
        ariaLabel="Change profile photo"
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Change profile photo" }),
    );

    expect(
      await screen.findByRole("menuitem", { name: "Remove" }),
    ).toHaveAttribute("aria-disabled", "true");
  });
});
