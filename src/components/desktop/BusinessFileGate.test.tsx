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
