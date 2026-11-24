import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toastSpy = vi.fn();
const fetchMock = vi.fn();
const addPasskeyMock = vi.fn();
const useSessionMock = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: toastSpy,
  }),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    passkey: {
      addPasskey: (...args: unknown[]) => addPasskeyMock(...args),
    },
  },
  useSession: () => useSessionMock(),
}));

import PasskeySettingsCard from "@/components/PasskeySettingsCard";

interface MockPasskeyRecord {
  id: string;
  name?: string;
  credentialID: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
}

const PASSKEYS: MockPasskeyRecord[] = [
  {
    id: "pk-1",
    name: "Alpha Key",
    credentialID: "cred-1",
    deviceType: "singleDevice",
    backedUp: false,
    createdAt: "2026-03-01T00:00:00.000Z",
  },
  {
    id: "pk-2",
    name: "Beta Key",
    credentialID: "cred-2",
    deviceType: "multiDevice",
    backedUp: true,
    createdAt: "2026-03-02T00:00:00.000Z",
  },
];

const getJsonResponse = (payload: unknown, ok = true) => ({
  ok,
  json: vi.fn().mockResolvedValue(payload),
});

describe("PasskeySettingsCard", () => {
  beforeEach(() => {
    toastSpy.mockReset();
    fetchMock.mockReset();
    addPasskeyMock.mockReset();
    useSessionMock.mockReset();

    localStorage.clear();
    localStorage.setItem("language", "en");

    useSessionMock.mockReturnValue({
      data: {
        user: {
          id: "user-1",
        },
      },
      isPending: false,
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  it("clears the previously selected passkey name when the delete dialog is cancelled", async () => {
    const user = userEvent.setup();

    fetchMock.mockResolvedValueOnce(getJsonResponse(PASSKEYS));

    render(<PasskeySettingsCard />);

    expect(await screen.findByText("Alpha Key")).toBeInTheDocument();
    expect(screen.getByText("Beta Key")).toBeInTheDocument();

    const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
    await user.click(deleteButtons[0]);

    const firstDialog = await screen.findByRole("alertdialog");
    expect(
      within(firstDialog).getByText(
        "This passkey will be permanently removed. You won't be able to use it to sign in.",
      ),
    ).toBeInTheDocument();
    expect(within(firstDialog).getByText("Alpha Key")).toBeInTheDocument();

    await user.click(within(firstDialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    await user.click(screen.getAllByRole("button", { name: "Delete" })[1]);

    const secondDialog = await screen.findByRole("alertdialog");
    expect(within(secondDialog).getByText("Beta Key")).toBeInTheDocument();
    expect(within(secondDialog).queryByText("Alpha Key")).not.toBeInTheDocument();
  });

  it("deletes the selected passkey and refreshes the list", async () => {
    const user = userEvent.setup();
    let nextPasskeys = [...PASSKEYS];

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url === "/api/auth/passkey/list-user-passkeys") {
        return getJsonResponse(nextPasskeys);
      }

      if (url === "/api/auth/passkey/delete-passkey") {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        nextPasskeys = nextPasskeys.filter((passkey) => passkey.id !== body.id);
        return getJsonResponse({});
      }

      throw new Error(`Unexpected fetch request: ${url}`);
    });

    render(<PasskeySettingsCard />);

    expect(await screen.findByText("Alpha Key")).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Delete" })[0]);

    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/passkey/delete-passkey",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
        }),
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.queryByText("Alpha Key")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Beta Key")).toBeInTheDocument();

    expect(toastSpy).toHaveBeenCalledWith({
      title: "Passkey removed",
      description: "Passkey deleted",
    });
  });
});
