import { UserPreferencesSyncProvider } from "@/context/UserPreferencesSyncContext";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { DesktopGate } from "@/components/desktop/BusinessFileGate";
import type { BusinessFileStatus, KleafDesktop } from "@/lib/desktop";

const PATH = "/home/owner/My business.kleaf";

/** The preload API with one locked business file; unlocking flips what status() reports. */
function fakeDesktop(keyringUnlock: boolean, overrides: Partial<KleafDesktop> = {}) {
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
  } as unknown as KleafDesktop;
}

async function renderGate(api: KleafDesktop) {
  render(
    <UserPreferencesSyncProvider><DesktopGate api={api}>
      <p>The records</p>
    </DesktopGate></UserPreferencesSyncProvider>,
  );
  return userEvent.setup();
}

describe("a window that loads with the business file already open", () => {
  it("opens onto the app and removes the splash", async () => {
    const splash = document.createElement("div");
    splash.id = "boot-loader";
    document.body.append(splash);
    const api = fakeDesktop(false, {
      status: vi.fn(async () => ({ status: 200, body: { path: PATH, locked: false, keyringUnlock: false } })),
    });
    await renderGate(api);

    expect(await screen.findByText("The records")).toBeInTheDocument();
    expect(document.getElementById("boot-loader")).toBeNull();
  });
});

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

/** First run: no business file yet. `create` answers with a recovery key. */
const firstRun = () =>
  fakeDesktop(false, {
    status: vi.fn(async () => ({ status: 200, body: { path: null, locked: true, keyringUnlock: false } })),
    create: vi.fn(async () => ({ status: 200, body: { recoveryKey: "AAAA-BBBB" } })),
  });

describe("setup's business-country step", () => {
  // jsdom lacks the pointer-capture methods Radix Select calls.
  beforeAll(() => {
    Object.assign(HTMLElement.prototype, {
      hasPointerCapture: () => false,
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
    });
  });

  async function finishIntro(user: ReturnType<typeof userEvent.setup>) {
    expect(await screen.findByText("Step 1 of 7")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Give the router a break" }));
    expect(screen.getByText("Step 2 of 7")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Skip my imaginary signup" }));
    expect(screen.getByText("Step 3 of 7")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Invoices first, source code later" }));
    expect(screen.getByText("Step 4 of 7")).toBeVisible();
  }

  async function chooseCountry(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(await screen.findByRole("combobox", { name: "Business country" }));
    await user.click(screen.getByRole("option", { name }));
  }

  async function createWithPassphrase(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Create your business file" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Passphrase"), "a long passphrase");
    await user.type(screen.getByLabelText("Repeat the passphrase"), "a long passphrase");
    await user.click(screen.getByRole("button", { name: "Create business file" }));
  }

  it("lists all 28 country presets by name, then Other", async () => {
    const user = await renderGate(firstRun());
    await finishIntro(user);

    expect(await screen.findByRole("heading", { level: 1, name: "Choose your business country" })).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Business country" }));
    const names = within(screen.getByRole("listbox")).getAllByRole("option").map((option) => option.textContent);

    expect(names).toHaveLength(29);
    expect(names).toEqual(expect.arrayContaining(["Greece", "Germany", "Ireland", "Malta", "United Kingdom"]));
    expect(names.at(-1)).toBe("Other");
    expect(names.slice(0, -1)).toEqual(names.slice(0, -1).sort((a, b) => a!.localeCompare(b!)));
  });

  it("creates the business file with a preset's country and no currency question", async () => {
    const api = firstRun();
    const user = await renderGate(api);
    await finishIntro(user);

    await chooseCountry(user, "Greece");
    expect(screen.queryByRole("combobox", { name: "Business currency" })).not.toBeInTheDocument();
    await createWithPassphrase(user);

    expect(api.create).toHaveBeenCalledWith("a long passphrase", { country: "GR" });
    expect(await screen.findByRole("heading", { name: "Your recovery key" })).toBeInTheDocument();
  });

  it("with Other, asks for the business currency and creates the business file with it", async () => {
    const api = firstRun();
    const user = await renderGate(api);
    await finishIntro(user);

    await chooseCountry(user, "Other");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose your business currency.");
    await user.click(screen.getByRole("combobox", { name: "Business currency" }));
    await user.type(screen.getByPlaceholderText("Search currency"), "CHF");
    await user.click(screen.getByRole("option", { name: /^CHF/ }));
    await createWithPassphrase(user);

    expect(api.create).toHaveBeenCalledWith("a long passphrase", { country: "OTHER", currency: "CHF" });
  });

  it("needs a country before the passphrase, and Back returns to it", async () => {
    const user = await renderGate(firstRun());
    await finishIntro(user);

    await user.click(await screen.findByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose your business country.");
    await chooseCountry(user, "Malta");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(await screen.findByRole("button", { name: "Back" }));

    expect(await screen.findByRole("combobox", { name: "Business country" })).toHaveTextContent("Malta");
  });
});

describe("the gate's page outline", () => {
  it("gives setup one level-1 heading, its title", async () => {
    await renderGate(firstRun());

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Your router can take the day off.");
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

  async function unlockWith(api: KleafDesktop) {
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
      "This business file was made by a newer version of kleaf. Update kleaf to open it.",
    );
    await unlockWith(api);

    expect(await screen.findByRole("heading", { name: "This business file needs a newer kleaf" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Update kleaf to open it.");
    expect(screen.queryByText("The records")).not.toBeInTheDocument();
  });

  it("when made before the baseline, says to open it with the version that made it", async () => {
    const api = refusing(
      "BUSINESS_FILE_TOO_OLD",
      "This business file was made by an earlier version of kleaf, in a format this version can't open. Open it with the version that made it.",
    );
    await unlockWith(api);

    expect(await screen.findByRole("heading", { name: "This business file is from an older kleaf" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Open it with the version that made it.");
  });

  it("when its upgrade failed, says nothing was changed and lets the person try again", async () => {
    const api = refusing(
      "BUSINESS_FILE_UPGRADE_FAILED",
      "This business file could not be upgraded to this version of kleaf. Nothing in it was changed, and the version you used before still opens it. Please report this problem.",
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
