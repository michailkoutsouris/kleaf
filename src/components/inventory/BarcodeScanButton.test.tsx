import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import BarcodeScanButton from "@/components/inventory/BarcodeScanButton";

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

describe("BarcodeScanButton", () => {
  beforeEach(() => {
    toast.mockClear();
    // jsdom's play() is not implemented; the dialog awaits it.
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: () => Promise.resolve(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as Record<string, unknown>).BarcodeDetector;
  });

  it("renders an icon button labelled Scan barcode", () => {
    render(<BarcodeScanButton onScan={() => undefined} />);
    expect(
      screen.getByRole("button", { name: /scan barcode/i }),
    ).toBeInTheDocument();
  });

  it("shows a destructive toast and closes when no camera API exists", async () => {
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: undefined });
    const onScan = vi.fn();
    render(<BarcodeScanButton onScan={onScan} />);

    fireEvent.click(screen.getByRole("button", { name: /scan barcode/i }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      );
    });
    expect(onScan).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByText(/point the camera/i)).not.toBeInTheDocument();
    });
  });

  it("reports a permission-denied camera as access denied", async () => {
    const getUserMedia = vi.fn().mockRejectedValue(
      new DOMException("denied", "NotAllowedError"),
    );
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    render(<BarcodeScanButton onScan={() => undefined} />);

    fireEvent.click(screen.getByRole("button", { name: /scan barcode/i }));

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Camera access denied",
          variant: "destructive",
        }),
      );
    });
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
  });

  it("fills the field via onScan when the native detector finds a code", async () => {
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] };
    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: { getUserMedia },
      vibrate: vi.fn(),
    });
    // Videos in jsdom never buffer; report "have current data" so the poll runs.
    Object.defineProperty(HTMLMediaElement.prototype, "readyState", {
      configurable: true,
      get: () => 2,
    });
    class FakeDetector {
      detect() {
        return Promise.resolve([{ rawValue: "5201234567890" }]);
      }
    }
    (globalThis as Record<string, unknown>).BarcodeDetector = FakeDetector;

    const onScan = vi.fn();
    render(<BarcodeScanButton onScan={onScan} />);
    fireEvent.click(screen.getByRole("button", { name: /scan barcode/i }));

    await waitFor(() => {
      expect(onScan).toHaveBeenCalledWith("5201234567890");
    });
    expect(toast).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(stopTrack).toHaveBeenCalled();
    });
  });
});
