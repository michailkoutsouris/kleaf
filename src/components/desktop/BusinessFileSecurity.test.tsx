import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";

import { BusinessFileKeysSection, BusinessFileSecuritySection } from "@/components/desktop/BusinessFileSecurity";
import type { KleafDesktop } from "@/shared/desktop-contract";

const toast = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const NEW_KEY = "ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567-ABCD-EFGH-IJKL-MNOP-QRST-UVWX";
const OLD_KEY = "WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ-WXYZ";
const DATABASE_KEY = "ab".repeat(32);

function fakeDesktop(overrides: Partial<KleafDesktop> = {}) {
  return {
    changePassphrase: vi.fn(async () => ({ status: 200, body: null })),
    reissueRecoveryKey: vi.fn(async () => ({ status: 200, body: { recoveryKey: NEW_KEY } })),
    confirmRecoveryKey: vi.fn(async () => ({ status: 200, body: null })),
    revealKey: vi.fn(async () => ({ status: 200, body: { databaseKey: DATABASE_KEY } })),
    keyringSettings: vi.fn(async () => ({ status: 200, body: { offered: false, on: false } })),
    rememberOnThisComputer: vi.fn(async () => ({ status: 200, body: null })),
    forgetOnThisComputer: vi.fn(async () => ({ status: 200, body: null })),
    ...overrides,
  } as unknown as KleafDesktop;
}

function setup(api = fakeDesktop()) {
  render(
    <>
      <BusinessFileSecuritySection api={api} />
      <BusinessFileKeysSection api={api} />
    </>,
  );
  return { api, user: userEvent.setup() };
}

describe("Business file security settings", () => {
  it("changes the passphrase after recovering with the recovery key, and says how backups are affected", async () => {
    const { api, user } = setup();
    await user.click(screen.getByRole("button", { name: "Change passphrase" }));
    const dialog = screen.getByRole("dialog");

    await user.click(within(dialog).getByRole("button", { name: "Use the recovery key instead" }));
    await user.type(within(dialog).getByLabelText("Recovery key"), OLD_KEY);
    await user.type(within(dialog).getByLabelText("New passphrase"), "a new passphrase");
    await user.type(within(dialog).getByLabelText("Repeat the new passphrase"), "a new passphrase");
    await user.click(within(dialog).getByRole("button", { name: "Change passphrase" }));

    expect(api.changePassphrase).toHaveBeenCalledWith({ recoveryKey: OLD_KEY }, "a new passphrase");
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Passphrase changed",
        description:
          "Backups made before this change still open with the old passphrase or the recovery key. The next backup uses the new passphrase.",
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says clearly when the current passphrase is wrong, and keeps the dialog open", async () => {
    const api = fakeDesktop({
      changePassphrase: vi.fn(async () => ({ status: 401, body: { code: "WRONG_PASSPHRASE" as const } })),
    });
    const { user } = setup(api);
    await user.click(screen.getByRole("button", { name: "Change passphrase" }));
    const dialog = screen.getByRole("dialog");

    await user.type(within(dialog).getByLabelText("Current passphrase"), "not it");
    await user.type(within(dialog).getByLabelText("New passphrase"), "a new passphrase");
    await user.type(within(dialog).getByLabelText("Repeat the new passphrase"), "a new passphrase");
    await user.click(within(dialog).getByRole("button", { name: "Change passphrase" }));

    expect(api.changePassphrase).toHaveBeenCalledWith({ passphrase: "not it" }, "a new passphrase");
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        description: "The passphrase is not correct. Check it and try again.",
      }),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("issues a new recovery key, shows it with the safe-keeping reminder, and stores it only once confirmed", async () => {
    const { api, user } = setup();
    await user.click(screen.getByRole("button", { name: "Issue new recovery key" }));
    const dialog = screen.getByRole("dialog");

    await user.type(within(dialog).getByLabelText("Passphrase"), "the passphrase");
    await user.click(within(dialog).getByRole("button", { name: "Issue new recovery key" }));

    expect(api.reissueRecoveryKey).toHaveBeenCalledWith("the passphrase");
    const shown = await screen.findByRole("alertdialog", { name: "Your new recovery key" });
    expect(within(shown).getByLabelText("Recovery key")).toHaveTextContent(NEW_KEY);
    expect(within(shown).getByText(/keep it somewhere safe/)).toBeInTheDocument();
    expect(within(shown).getByRole("button", { name: "Print recovery key" })).toBeInTheDocument();
    const confirm = within(shown).getByRole("button", { name: "Hold to confirm" });
    expect(confirm).toBeDisabled();

    await user.click(within(shown).getByLabelText("I have stored my recovery key somewhere safe"));
    await holdToConfirm(confirm);

    expect(api.confirmRecoveryKey).toHaveBeenCalledWith(NEW_KEY);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "New recovery key stored",
        description:
          "Backups made before this change still open with the old recovery key or the passphrase. The next backup uses the new recovery key.",
      }),
    );
  });

  it("reveals the database key only after the passphrase, with its warnings and the SQLCipher steps", async () => {
    const { api, user } = setup();
    await user.click(screen.getByRole("button", { name: "Reveal database key" }));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByText(DATABASE_KEY, { exact: false })).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Passphrase"), "the passphrase");
    await user.click(within(dialog).getByRole("button", { name: "Reveal key" }));

    expect(api.revealKey).toHaveBeenCalledWith("the passphrase");
    expect(within(dialog).getByLabelText("Database key")).toHaveTextContent(`x'${DATABASE_KEY}'`);
    expect(within(dialog).getByText(/Anyone who has this key can read your business file without the passphrase/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Changing the passphrase does not change this key/)).toBeInTheDocument();
    expect(within(dialog).getByText(`PRAGMA key = "x'${DATABASE_KEY}'";`)).toBeInTheDocument();

    // Closing forgets it: opening the dialog again asks for the passphrase again.
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Reveal database key" }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByText(DATABASE_KEY, { exact: false })).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Passphrase")).toHaveValue("");
  });

  describe("Remember on this computer", () => {
    const keyring = (offered: boolean, on: boolean) =>
      vi.fn(async () => ({ status: 200, body: { offered, on } }));

    it("is hidden unless the shell has identified a real desktop keyring", async () => {
      const api = fakeDesktop();
      setup(api);
      await waitFor(() => expect(api.keyringSettings).toHaveBeenCalled());
      expect(screen.getByRole("button", { name: "Change passphrase" })).toBeInTheDocument();
      expect(screen.queryByText("Remember on this computer")).not.toBeInTheDocument();
      expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    });

    it("is off by default, and turning it on explains the trade-off and asks for the passphrase", async () => {
      const api = fakeDesktop({ keyringSettings: keyring(true, false) });
      const { user } = setup(api);
      const toggle = await screen.findByRole("switch", { name: "Remember on this computer" });
      expect(toggle).not.toBeChecked();

      await user.click(toggle);
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText(/a convenience that trades some protection for speed/)).toBeInTheDocument();
      expect(
        within(dialog).getByText(/anyone who can use this desktop session, and any program you run, can open this business file/),
      ).toBeInTheDocument();
      expect(within(dialog).getByText(/Backups still open only with the passphrase or the recovery key/)).toBeInTheDocument();
      expect(api.rememberOnThisComputer).not.toHaveBeenCalled();

      await user.type(within(dialog).getByLabelText("Passphrase"), "the passphrase");
      await user.click(within(dialog).getByRole("button", { name: "Turn on" }));

      expect(api.rememberOnThisComputer).toHaveBeenCalledWith("the passphrase");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByRole("switch", { name: "Remember on this computer" })).toBeChecked();
    });

    it("stays off when the passphrase is wrong, and says so", async () => {
      const api = fakeDesktop({
        keyringSettings: keyring(true, false),
        rememberOnThisComputer: vi.fn(async () => ({ status: 401, body: { code: "WRONG_PASSPHRASE" as const } })),
      });
      const { user } = setup(api);
      await user.click(await screen.findByRole("switch", { name: "Remember on this computer" }));
      const dialog = screen.getByRole("dialog");
      await user.type(within(dialog).getByLabelText("Passphrase"), "not it");
      await user.click(within(dialog).getByRole("button", { name: "Turn on" }));

      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive", description: "The passphrase is not correct. Check it and try again." }),
      );
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(screen.getByRole("switch", { name: "Remember on this computer" })).not.toBeChecked();
    });

    it("turning it off removes it at once", async () => {
      const api = fakeDesktop({ keyringSettings: keyring(true, true) });
      const { user } = setup(api);
      const toggle = await screen.findByRole("switch", { name: "Remember on this computer" });
      expect(toggle).toBeChecked();

      await user.click(toggle);

      expect(api.forgetOnThisComputer).toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("switch", { name: "Remember on this computer" })).not.toBeChecked());
      expect(toast).toHaveBeenCalledWith({ title: "Changes saved" });
    });
  });
});
