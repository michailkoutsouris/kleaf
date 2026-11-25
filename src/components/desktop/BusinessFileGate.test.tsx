import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DesktopGate } from "@/components/desktop/BusinessFileGate";
import type { BusinessFileStatus, KorvinDesktop } from "@/lib/desktop";

const PATH = "/home/owner/My business.korvin";

/** The preload API with one locked business file; unlocking flips what status() reports. */
function fakeDesktop(keyringUnlock: boolean, overrides: Partial<KorvinDesktop> = {}) {
  let status: BusinessFileStatus = { path: PATH, locked: true, keyringUnlock };
  const unlocked = async () => {
    status = { path: PATH, locked: false, keyringUnlock: false };
    return { status: 200, body: null };
  };
  return {
    status: vi.fn(async () => ({ status: 200, body: status })),
    onStateChanged: vi.fn(() => () => undefined),
    unlock: vi.fn(unlocked),
    unlockWithKeyring: vi.fn(unlocked),
    ...overrides,
  } as unknown as KorvinDesktop;
}

async function renderGate(api: KorvinDesktop) {
  render(
    <DesktopGate api={api}>
      <p>The records</p>
    </DesktopGate>,
  );
  return userEvent.setup();
}

describe("the unlock screen with Remember on this computer", () => {
  it("unlocks with the desktop keyring when the business file is remembered, without the passphrase", async () => {
    const api = fakeDesktop(true);
    await renderGate(api);

    expect(await screen.findByText("The records")).toBeInTheDocument();
    expect(api.unlockWithKeyring).toHaveBeenCalledTimes(1);
    expect(api.unlock).not.toHaveBeenCalled();
  });

  it("falls back to the passphrase with a clear message when the keyring can't unlock", async () => {
    const api = fakeDesktop(true, {
      unlockWithKeyring: vi.fn(async () => ({
        status: 409,
        body: { code: "KEYRING_UNAVAILABLE", message: "Your desktop keyring is locked or not available." },
      })),
    });
    const user = await renderGate(api);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your desktop keyring is locked or not available. Unlock with the passphrase or the recovery key.",
    );
    await user.type(screen.getByLabelText("Passphrase"), "the passphrase");
    await user.click(screen.getByRole("button", { name: "Unlock" }));

    expect(api.unlock).toHaveBeenCalledWith({ passphrase: "the passphrase" });
    expect(await screen.findByText("The records")).toBeInTheDocument();
  });

  it("asks for the passphrase alone when the keyring is not to be tried", async () => {
    const api = fakeDesktop(false);
    await renderGate(api);

    expect(await screen.findByLabelText("Passphrase")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.unlockWithKeyring).not.toHaveBeenCalled();
  });
});

describe("the gate's page outline", () => {
  it("gives setup one level-1 heading, its title", async () => {
    const api = fakeDesktop(false, {
      status: vi.fn(async () => ({ status: 200, body: { path: null, locked: true, keyringUnlock: false } })),
    });
    await renderGate(api);

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Create your business file");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("gives the unlock screen one level-1 heading, its title", async () => {
    await renderGate(fakeDesktop(false));

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Unlock your business file");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});

describe("a business file this version can't use", () => {
  const refusing = (code: string, message: string) =>
    fakeDesktop(false, { unlock: vi.fn(async () => ({ status: 422, body: { code, message } })) });

  async function unlockWith(api: KorvinDesktop) {
    const user = await renderGate(api);
    await user.type(await screen.findByLabelText("Passphrase"), "the passphrase");
    await user.click(screen.getByRole("button", { name: "Unlock" }));
    return user;
  }

  it("when damaged, says so and offers to restore a backup", async () => {
    const api = refusing(
      "BUSINESS_FILE_DAMAGED",
      "This business file is damaged and can't be opened. Restore your latest backup of it to keep working.",
    );
    const user = await unlockWith(api);

    expect(await screen.findByRole("heading", { name: "This business file is damaged" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Restore your latest backup of it to keep working.");
    await user.click(screen.getByRole("button", { name: "Restore a backup" }));
    expect(await screen.findByRole("heading", { name: "Restore a backup" })).toBeInTheDocument();
  });

  it("when made by a newer version, asks for an update", async () => {
    const api = refusing(
      "BUSINESS_FILE_TOO_NEW",
      "This business file was made by a newer version of LM Korvin. Update LM Korvin to open it.",
    );
    await unlockWith(api);

    expect(await screen.findByRole("heading", { name: "This business file needs a newer LM Korvin" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Update LM Korvin to open it.");
    expect(screen.queryByText("The records")).not.toBeInTheDocument();
  });

  it("when its upgrade failed, says nothing was changed and lets the person try again", async () => {
    const api = refusing(
      "BUSINESS_FILE_UPGRADE_FAILED",
      "This business file could not be upgraded to this version of LM Korvin. Nothing in it was changed, and the version you used before still opens it. Please report this problem.",
    );
    const user = await unlockWith(api);

    expect(await screen.findByRole("heading", { name: "This business file could not be upgraded" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing in it was changed");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Unlock your business file" })).toBeInTheDocument();
  });

  it("when the last business file could not even be opened at start, shows why instead of a new setup", async () => {
    const api = fakeDesktop(false, {
      status: vi.fn(async () => ({
        status: 200,
        body: {
          path: PATH,
          locked: true,
          problem: {
            code: "BUSINESS_FILE_DAMAGED",
            message: "This business file is damaged and can't be opened. Restore your latest backup of it to keep working.",
          },
        },
      })),
    });
    await renderGate(api);

    expect(await screen.findByRole("heading", { name: "This business file is damaged" })).toBeInTheDocument();
    expect(screen.getByText("My business")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Create your business file" })).not.toBeInTheDocument();
  });
});
