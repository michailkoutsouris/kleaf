import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Barcode, X } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";

// Minimal typing for the native detector (not yet in lib.dom).
interface DetectedBarcode {
  rawValue: string;
}
interface NativeBarcodeDetector {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
type NativeBarcodeDetectorCtor = new (options?: {
  formats?: string[];
}) => NativeBarcodeDetector;

const NATIVE_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "code_93",
  "itf",
  "codabar",
  "qr_code",
  "data_matrix",
];

const getNativeDetectorCtor = (): NativeBarcodeDetectorCtor | null => {
  const ctor = (globalThis as Record<string, unknown>).BarcodeDetector;
  return typeof ctor === "function" ? (ctor as NativeBarcodeDetectorCtor) : null;
};

interface BarcodeScannerDialogProps {
  open: boolean;
  onClose: () => void;
  onScan: (value: string) => void;
}

const BarcodeScannerDialog = ({
  open,
  onClose,
  onScan,
}: BarcodeScannerDialogProps) => {
  const { toast } = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReady(false);

    let cancelled = false;
    let stream: MediaStream | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let stopZxing: (() => void) | null = null;

    const cleanup = () => {
      if (pollTimer != null) clearTimeout(pollTimer);
      stopZxing?.();
      stream?.getTracks().forEach((track) => track.stop());
      const video = videoRef.current;
      if (video) video.srcObject = null;
    };

    const found = (value: string) => {
      if (cancelled || !value) return;
      cancelled = true;
      cleanup();
      navigator.vibrate?.(60);
      onScan(value);
    };

    const cameraFailed = (error: unknown) => {
      if (cancelled) return;
      cancelled = true;
      cleanup();
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        toast({
          title: t("Camera access denied"),
          description: t(
            "Allow camera access in your browser settings and try again.",
          ),
          variant: "destructive",
        });
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        toast({
          title: t("No camera found"),
          description: t("No usable camera was found on this device."),
          variant: "destructive",
        });
      } else {
        toast({
          title: t("Couldn't start the camera"),
          description:
            error instanceof Error ? error.message : t("Please try again."),
          variant: "destructive",
        });
      }
      onClose();
    };

    const scanWithNativeDetector = (ctor: NativeBarcodeDetectorCtor) => {
      let detector: NativeBarcodeDetector;
      try {
        detector = new ctor({ formats: NATIVE_FORMATS });
      } catch {
        detector = new ctor();
      }
      const tick = async () => {
        if (cancelled) return;
        const video = videoRef.current;
        if (video && video.readyState >= 2) {
          try {
            const codes = await detector.detect(video);
            const value = codes[0]?.rawValue;
            if (value) return found(value);
          } catch {
            // Detection can fail transiently while the stream warms up.
          }
        }
        pollTimer = setTimeout(tick, 150);
      };
      pollTimer = setTimeout(tick, 150);
    };

    const scanWithZxing = async (video: HTMLVideoElement, media: MediaStream) => {
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
        await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      if (cancelled) return;
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
        BarcodeFormat.CODE_39,
        BarcodeFormat.CODE_93,
        BarcodeFormat.ITF,
        BarcodeFormat.CODABAR,
        BarcodeFormat.QR_CODE,
        BarcodeFormat.DATA_MATRIX,
      ]);
      const reader = new BrowserMultiFormatReader(hints);
      const controls = await reader.decodeFromStream(media, video, (result) => {
        if (result) found(result.getText());
      });
      if (cancelled) controls.stop();
      else stopZxing = () => controls.stop();
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        cameraFailed(new Error(t("Camera is not supported in this browser.")));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch (error) {
        cameraFailed(error);
        return;
      }
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const video = videoRef.current;
      if (!video) return;

      const native = getNativeDetectorCtor();
      try {
        if (native) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
          if (cancelled) return;
          setReady(true);
          scanWithNativeDetector(native);
        } else {
          // ZXing attaches the stream to the video element itself.
          await scanWithZxing(video, stream);
          if (!cancelled) setReady(true);
        }
      } catch (error) {
        cameraFailed(error);
      }
    };

    void start();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [open, onClose, onScan, toast]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <FormDialogShell
        module="inventory"
        contentClassName="max-w-md"
        title={t("Scan barcode")}
        description={t("Point the camera at the barcode.")}
        allowDismiss
      >
        <div className="relative overflow-hidden rounded-md border border-border bg-black">
          <video
            ref={videoRef}
            className="aspect-[4/3] w-full object-cover"
            muted
            playsInline
            autoPlay
          />
          {!ready ? (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-white/70">
              {t("Starting camera…")}
            </p>
          ) : (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-8 top-1/2 h-16 -translate-y-1/2 rounded-md border-2 border-white/60"
            />
          )}
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <X className="h-4 w-4" />
            {t("Cancel")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

interface BarcodeScanButtonProps {
  /** Receives the decoded barcode text. */
  onScan: (value: string) => void;
  disabled?: boolean;
}

/** Icon button that opens a camera dialog and decodes the first barcode seen.
 *  Uses the native BarcodeDetector where available, ZXing (lazy chunk)
 *  elsewhere (iOS Safari, Firefox). */
const BarcodeScanButton = ({ onScan, disabled }: BarcodeScanButtonProps) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label={t("Scan barcode")}
        title={t("Scan barcode")}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Barcode className="h-4 w-4" />
      </Button>
      {open ? (
        <BarcodeScannerDialog
          open={open}
          onClose={() => setOpen(false)}
          onScan={(value) => {
            setOpen(false);
            onScan(value);
          }}
        />
      ) : null}
    </>
  );
};

export default BarcodeScanButton;
