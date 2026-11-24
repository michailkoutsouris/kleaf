import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePinnedOperations } from "@/lib/operation-pins";

const mocks = vi.hoisted(() => ({
  preferences: null as null | {
    pinnedOperations: string[];
    pendingFields: { pinnedOperations?: boolean };
    setPinnedOperationsPreference: ReturnType<typeof vi.fn>;
  },
}));

vi.mock("@/context/UserPreferencesSyncContext", () => ({
  useOptionalUserPreferencesSync: () => mocks.preferences,
}));

const PINNED_OPERATIONS_STORAGE_KEY = "korvin_pinned_operations";
const PINNED_OPERATIONS_PENDING_STORAGE_KEY =
  "korvin_pinned_operations_pending";

describe("usePinnedOperations", () => {
  beforeEach(() => {
    window.localStorage.removeItem(PINNED_OPERATIONS_STORAGE_KEY);
    window.localStorage.removeItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY);
    mocks.preferences = null;
  });

  it("replays a pending local pin intent instead of accepting a stale server list", async () => {
    const setPinnedOperationsPreference = vi
      .fn()
      .mockResolvedValue({ success: true });
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["crm"]),
    );
    window.localStorage.setItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY, "1");
    mocks.preferences = {
      pinnedOperations: ["inventory"],
      pendingFields: {},
      setPinnedOperationsPreference,
    };

    const { result } = renderHook(() => usePinnedOperations());

    expect(result.current.pinnedOperations).toEqual(["crm"]);
    await waitFor(() => {
      expect(setPinnedOperationsPreference).toHaveBeenCalledWith(["crm"], {
        force: true,
      });
      expect(
        window.localStorage.getItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY),
      ).toBeNull();
    });
  });

  it("accepts the synced list when there is no pending local intent", async () => {
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["crm"]),
    );
    mocks.preferences = {
      pinnedOperations: ["inventory"],
      pendingFields: {},
      setPinnedOperationsPreference: vi.fn(),
    };

    const { result } = renderHook(() => usePinnedOperations());

    await waitFor(() => {
      expect(result.current.pinnedOperations).toEqual(["inventory"]);
      expect(
        JSON.parse(
          window.localStorage.getItem(PINNED_OPERATIONS_STORAGE_KEY) ?? "[]",
        ),
      ).toEqual(["inventory"]);
    });
  });

  it("marks a new pin intent pending until preference sync succeeds", async () => {
    const setPinnedOperationsPreference = vi
      .fn()
      .mockResolvedValue({ success: true });
    window.localStorage.setItem(
      PINNED_OPERATIONS_STORAGE_KEY,
      JSON.stringify(["inventory"]),
    );
    mocks.preferences = {
      pinnedOperations: ["inventory"],
      pendingFields: {},
      setPinnedOperationsPreference,
    };

    const { result } = renderHook(() => usePinnedOperations());

    act(() => {
      result.current.toggleOperationPin("crm");
    });

    expect(result.current.pinnedOperationSet.has("crm")).toBe(true);
    await waitFor(() => {
      expect(setPinnedOperationsPreference).toHaveBeenCalledWith(
        ["inventory", "crm"],
        {},
      );
      expect(
        window.localStorage.getItem(PINNED_OPERATIONS_PENDING_STORAGE_KEY),
      ).toBeNull();
    });
  });
});
