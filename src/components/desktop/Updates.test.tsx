import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AboutDialog } from "@/components/AboutDialog";
import { UpdateReadyNotice } from "@/components/desktop/UpdateReadyNotice";
import { UpdateSettingsCard } from "@/components/settings/UpdateSettingsCard";
import type { KorvinDesktop, UpdateState } from "@/lib/desktop";
import { setLanguage } from "@/lib/i18n";

const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast: (...args: unknown[]) => toast(...args) }));

const STATE: UpdateState = { supported: true, on: true, lastCheck: null, ready: null };

/** The preload API (desktop/preload.ts) as far as updates go, starting at `state`. */
function fakeDesktop(state: Partial<UpdateState> = {}, restartReply = { status: 200, body: null as unknown }) {
  let listener: ((state: UpdateState) => void) | undefined;
  const api = {
    updates: vi.fn(async () => ({ ...STATE, ...state })),
    setUpdateCheck: vi.fn(async () => ({ status: 200, body: null })),
    restartToUpdate: vi.fn(async () => restartReply),
    onUpdateState: vi.fn((callback: (state: UpdateState) => void) => {
      listener = callback;
      return () => (listener = undefined);
    }),
  };
  return { api: api as unknown as KorvinDesktop, mocks: api, announce: (next: Partial<UpdateState>) => listener?.({ ...STATE, ...next }) };
}

beforeEach(() => setLanguage("en"));

describe("the update check setting", () => {
  it("is on by default, says what the check reveals, and turns off at once", async () => {
    const user = userEvent.setup();
    const { api, mocks } = fakeDesktop();
    render(<UpdateSettingsCard api={api} />);

    const toggle = screen.getByRole("switch", { name: "Check for updates automatically" });
    await waitFor(() => expect(toggle).toBeChecked());
    expect(screen.getByText(/reveals the app version and your IP address to GitHub, and no business data/)).toBeInTheDocument();

    await user.click(toggle);
    expect(mocks.setUpdateCheck).toHaveBeenCalledWith(false);
    await waitFor(() => expect(toggle).not.toBeChecked());
  });

  it("can't be turned on in a copy installed from the MSI package", async () => {
    const { api } = fakeDesktop({ supported: false, on: false });
    render(<UpdateSettingsCard api={api} />);

    await waitFor(() => expect(screen.getByRole("switch", { name: "Check for updates automatically" })).toBeDisabled());
    expect(screen.getByText("This copy was installed from the MSI package. A newer MSI package updates it.")).toBeInTheDocument();
  });
});

describe("About", () => {
  it("shows the version and that no update check has run yet", async () => {
    const { api } = fakeDesktop();
    render(<AboutDialog open onClose={() => {}} api={api} />);

    const about = screen.getByRole("dialog", { name: "About LM Korvin" });
    expect(within(about).getByText("test")).toBeInTheDocument();
    await waitFor(() => expect(within(about).getByText("Last update check").nextSibling).toHaveTextContent("Never"));
  });

  it("shows when the last update check ran, and whether it failed", async () => {
    const { api } = fakeDesktop({ lastCheck: { at: "2026-11-25T09:30:00.000Z", ok: false } });
    render(<AboutDialog open onClose={() => {}} api={api} />);

    const last = await screen.findByText(/^Failed · Nov 25, 2026/);
    expect(last).toBeInTheDocument();
  });

  it("offers Restart to update for a downloaded update", async () => {
    const user = userEvent.setup();
    const { api, mocks } = fakeDesktop({ lastCheck: { at: "2026-11-25T09:30:00.000Z", ok: true }, ready: "2.0.0" });
    render(<AboutDialog open onClose={() => {}} api={api} />);

    expect(await screen.findByText("LM Korvin 2.0.0 is ready to install.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restart to update" }));
    expect(mocks.restartToUpdate).toHaveBeenCalledTimes(1);
  });

  it("says why the update must wait when the backup before it can't be written", async () => {
    const user = userEvent.setup();
    const { api } = fakeDesktop({ ready: "2.0.0" }, { status: 409, body: { code: "NO_BACKUP_FOLDER", message: "Choose a backup folder first." } });
    render(<AboutDialog open onClose={() => {}} api={api} />);

    await user.click(await screen.findByRole("button", { name: "Restart to update" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "The update must wait", description: "Choose a backup folder first.", variant: "destructive" }),
      ),
    );
  });

  it("in the web build shows no update check", () => {
    render(<AboutDialog open onClose={() => {}} api={undefined} />);
    expect(screen.queryByText("Last update check")).not.toBeInTheDocument();
  });
});

describe("an update that finished downloading", () => {
  it("is announced once with Restart to update", async () => {
    const { api, mocks, announce } = fakeDesktop();
    render(<UpdateReadyNotice api={api} />);
    await waitFor(() => expect(mocks.onUpdateState).toHaveBeenCalled());
    expect(toast).not.toHaveBeenCalled();

    act(() => announce({ ready: "2.0.0" }));
    act(() => announce({ ready: "2.0.0", lastCheck: { at: "2026-11-26T09:00:00.000Z", ok: true } }));

    expect(toast).toHaveBeenCalledTimes(1);
    const shown = toast.mock.calls[0][0];
    expect(shown).toMatchObject({ title: "An update is ready", description: "LM Korvin 2.0.0 is ready to install." });
    shown.action.onClick();
    expect(mocks.restartToUpdate).toHaveBeenCalledTimes(1);
  });

  it("is announced when the app unlocks after it downloaded", async () => {
    const { api } = fakeDesktop({ ready: "2.0.0" });
    render(<UpdateReadyNotice api={api} />);

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "An update is ready" })));
  });
});
