import { beforeEach, describe, expect, it, vi } from "vitest";

const sonner = vi.hoisted(() => {
  const fn = vi.fn(() => 1) as ReturnType<typeof vi.fn> & { error: ReturnType<typeof vi.fn>; dismiss: ReturnType<typeof vi.fn> };
  fn.error = vi.fn(() => 2);
  fn.dismiss = vi.fn();
  return fn;
});
vi.mock("sonner", () => ({ toast: sonner, useSonner: () => ({ toasts: [] }) }));

import { CONFIRMATION_MS, toast } from "./use-toast";

describe("toast durations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lets a confirmation fade on its own", () => {
    toast({ title: "Saved" });
    expect(sonner).toHaveBeenCalledWith("Saved", expect.objectContaining({ duration: CONFIRMATION_MS }));
  });

  it("keeps an error until it is dismissed", () => {
    toast({ title: "Failed", variant: "destructive" });
    expect(sonner.error).toHaveBeenCalledWith("Failed", expect.objectContaining({ duration: Infinity }));
  });

  it("keeps a toast with an action until it is dismissed", () => {
    toast({ title: "Deleted", action: { label: "Undo", onClick: () => {} } });
    expect(sonner).toHaveBeenCalledWith("Deleted", expect.objectContaining({ duration: Infinity }));
  });

  it("honours an explicit duration", () => {
    toast({ title: "Copied", duration: 2000 });
    expect(sonner).toHaveBeenCalledWith("Copied", expect.objectContaining({ duration: 2000 }));
  });
});
