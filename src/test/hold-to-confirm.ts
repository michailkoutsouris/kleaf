import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

import { HOLD_TIME } from "@/components/ui/hold-button";

export async function holdToConfirm(button: HTMLElement) {
  vi.useFakeTimers();
  try {
    fireEvent.keyDown(button, { key: " " });
    await act(async () => vi.advanceTimersByTimeAsync(HOLD_TIME));
    fireEvent.keyUp(button, { key: " " });
  } finally {
    vi.useRealTimers();
  }
}
