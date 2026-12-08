import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BackupStatus } from "@/lib/desktop";

// The preload API is the boundary: the main process and the local service sit behind it.
const fake = vi.hoisted(() => {
  const state: { status: BackupStatus } = { status: { folder: null, last: null } };
  return {
    state,
    showRestoreScreen: vi.fn(),
    desktop: {
      backupStatus: vi.fn(async () => ({ status: 200, body: state.status })),
      backUp: vi.fn(),
      chooseBackupFolder: vi.fn(),
    },
  };
});
vi.mock("@/lib/desktop", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/desktop")>()),
  desktop: fake.desktop,
  showRestoreScreen: fake.showRestoreScreen,
}));
const toast = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

import { BackupSettingsCard } from "@/components/settings/BackupSettingsCard";

const at = "2026-11-24T18:30:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  fake.state.status = { folder: null, last: null };
});

describe("Settings → Backups", () => {
  it("without a backup folder says automatic backups are off and offers choosing one", async () => {
    const user = userEvent.setup();
    render(<BackupSettingsCard />);

    expect(await screen.findByText("No backup folder chosen. Automatic backups are off.")).toBeInTheDocument();
    expect(screen.getByText("No backup yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back up now" })).toBeDisabled();

    fake.desktop.chooseBackupFolder.mockImplementation(async () => {
      fake.state.status = { folder: "/Volumes/Backup drive", last: null };
      return { status: 200, body: null };
    });
    await user.click(screen.getByRole("button", { name: "Choose folder" }));
    expect(await screen.findByText("/Volumes/Backup drive")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change folder" })).toBeEnabled();
  });

  it("shows a failed automatic backup with its reason, and backs up now", async () => {
    const user = userEvent.setup();
    fake.state.status = {
      folder: "/Volumes/Backup drive",
      last: { at, ok: false, automatic: true, message: "The backup folder can't be found. Connect its drive or choose another folder." },
    };
    render(<BackupSettingsCard />);

    expect(await screen.findByText(/^Failed · .*\(automatic\): The backup folder can't be found/)).toBeInTheDocument();

    const written = { at, ok: true, automatic: false, path: "/Volumes/Backup drive/Shop.kleaf-backup" };
    fake.desktop.backUp.mockImplementation(async () => {
      fake.state.status = { ...fake.state.status, last: written };
      return { status: 200, body: written };
    });
    await user.click(screen.getByRole("button", { name: "Back up now" }));
    expect(await screen.findByText(/^Succeeded · .*\(on demand\)$/)).toBeInTheDocument();
    expect(fake.desktop.backUp).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith({ title: "Backup written" });
  });

  it("reports a failed backup now as a destructive toast", async () => {
    const user = userEvent.setup();
    fake.state.status = { folder: "/Volumes/Backup drive", last: null };
    fake.desktop.backUp.mockResolvedValue({
      status: 500,
      body: { code: "BACKUP_FAILED", message: "The backup folder's drive is full." },
    });
    render(<BackupSettingsCard />);

    await user.click(await screen.findByRole("button", { name: "Back up now" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "The backup failed",
        description: "The backup folder's drive is full.",
        variant: "destructive",
        actions: [{ label: "Try again", onClick: expect.any(Function) }],
      }),
    );
  });

  it("opens the restore screen", async () => {
    const user = userEvent.setup();
    render(<BackupSettingsCard />);
    await user.click(await screen.findByRole("button", { name: "Restore a backup" }));
    expect(fake.showRestoreScreen).toHaveBeenCalledTimes(1);
  });
});
