import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DiscreetModeToggle } from "@/components/discreet/DiscreetModeToggle";
import type { KleafDesktop } from "@/shared/desktop-contract";
import { requestDiscreetOff } from "@/lib/discreet-mode";
import { isDiscreet, setDiscreet } from "@/lib/formats";

const PASSPHRASE = "correct horse";

/** The preload API (desktop/preload.ts), with the business file's passphrase as above. */
const fakeDesktop = () =>
  ({
    checkPassphrase: vi.fn(async (given: string) =>
      given === PASSPHRASE
        ? { status: 200, body: { ok: true } }
        : { status: 401, body: { code: "WRONG_PASSPHRASE", message: "That passphrase is not right." } },
    ),
  }) as unknown as KleafDesktop & { checkPassphrase: ReturnType<typeof vi.fn> };

afterEach(() => act(() => setDiscreet(false)));

describe("the top bar's discreet mode switch", () => {
  it("turns the mode on at one click, with nothing to confirm", async () => {
    const user = userEvent.setup();
    render(<DiscreetModeToggle api={fakeDesktop()} />);
    const toggle = screen.getByRole("button", { name: "Discreet mode" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    await user.click(toggle);

    expect(isDiscreet()).toBe(true);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("turns off only with the passphrase: a wrong one keeps it on", async () => {
    const user = userEvent.setup();
    const api = fakeDesktop();
    setDiscreet(true);
    render(<DiscreetModeToggle api={api} />);

    await user.click(screen.getByRole("button", { name: "Discreet mode" }));
    const dialog = screen.getByRole("dialog", { name: "Turn off discreet mode" });
    expect(isDiscreet()).toBe(true);
    const show = screen.getByRole("button", { name: "Show amounts" });
    expect(show).toBeDisabled();

    await user.type(screen.getByLabelText("Passphrase"), "a guess");
    await user.click(show);
    await waitFor(() => expect(api.checkPassphrase).toHaveBeenCalledWith("a guess"));
    expect(isDiscreet()).toBe(true);
    expect(dialog).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Passphrase"));
    await user.type(screen.getByLabelText("Passphrase"), PASSPHRASE);
    await user.click(show);
    await waitFor(() => expect(isDiscreet()).toBe(false));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens the same passphrase dialog when a notice asks for the mode to be turned off", async () => {
    setDiscreet(true);
    render(<DiscreetModeToggle api={fakeDesktop()} />);

    act(() => requestDiscreetOff());

    expect(await screen.findByRole("dialog", { name: "Turn off discreet mode" })).toBeInTheDocument();
    expect(isDiscreet()).toBe(true);
  });
});
