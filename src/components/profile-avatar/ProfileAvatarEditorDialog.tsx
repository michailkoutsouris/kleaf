import { useEffect, useMemo, useRef, useState } from "react";
import { ImageBrokenIcon, ImageSquareIcon, UploadIcon, XIcon } from "@/components/ui/phosphor-icons";

import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldHint, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Slider } from "@/components/ui/slider";
import { EmptyState } from "@/components/ui/state";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { type LocalAvatarKind } from "@/lib/local-media";
import {
  AVATAR_PREVIEW_SIZE,
  type AvatarCropState,
  type AvatarImageSource,
  type AvatarPreviewSize,
  clampAvatarCropToPreview,
  createAvatarImageSource,
  getAvatarPreviewFrameSize,
  getAvatarPreviewGeometry,
  renderAvatarBlob,
  revokeAvatarImageSource,
} from "@/lib/profile-image";

interface ProfileAvatarEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  localImage?: {
    kind: LocalAvatarKind;
    id: string;
  };
  /** Stores the cropped image (the page calls its avatar domain function). */
  onSave: (image: Blob, localImageUrl: string) => Promise<void>;
  shape?: "circle" | "square";
}

const DEFAULT_CROP: AvatarCropState = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export function ProfileAvatarEditorDialog({
  open,
  onOpenChange,
  title,
  localImage,
  onSave,
}: ProfileAvatarEditorDialogProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const [source, setSource] = useState<AvatarImageSource | null>(null);
  const [crop, setCrop] = useState<AvatarCropState>(DEFAULT_CROP);
  const [previewSize, setPreviewSize] = useState<AvatarPreviewSize | null>(null);
  const [isLoadingSource, setIsLoadingSource] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const plannedPreviewSize = useMemo(
    () => (source ? getAvatarPreviewFrameSize(source) : null),
    [source],
  );
  const previewGeometry = useMemo(
    () =>
      getAvatarPreviewGeometry(
        previewSize ??
          plannedPreviewSize ?? {
            width: AVATAR_PREVIEW_SIZE,
            height: AVATAR_PREVIEW_SIZE,
          },
      ),
    [plannedPreviewSize, previewSize],
  );

  useEffect(() => {
    if (open) {
      return;
    }

    setCrop(DEFAULT_CROP);
    setPreviewSize(null);
    setIsLoadingSource(false);
    setIsSaving(false);
    setSource((current) => {
      revokeAvatarImageSource(current);
      return null;
    });
  }, [open]);

  const replaceSource = (nextSource: AvatarImageSource) => {
    setSource((current) => {
      revokeAvatarImageSource(current);
      return nextSource;
    });
    setCrop(DEFAULT_CROP);
    setPreviewSize(null);
  };

  useEffect(() => {
    if (!source || !previewRef.current) {
      return;
    }

    const element = previewRef.current;
    const updatePreviewSize = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (width > 0 && height > 0) {
        setPreviewSize({ width, height });
      }
    };

    updatePreviewSize();
    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const resizeObserver = new ResizeObserver(updatePreviewSize);
    resizeObserver.observe(element);

    return () => {
      resizeObserver.disconnect();
    };
  }, [source]);

  useEffect(() => {
    if (!source) {
      return;
    }

    setCrop((current) => clampAvatarCropToPreview(current, previewGeometry));
  }, [previewGeometry, source]);

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setIsLoadingSource(true);
    try {
      replaceSource(await createAvatarImageSource(file, file.name));
    } catch (error) {
      toast({
        title: t("Couldn't load image"),
        description:
          error instanceof Error ? t(error.message) : t("The image could not be loaded."),
        variant: "destructive",
      });
    } finally {
      setIsLoadingSource(false);
    }
  };

  const handleSave = async () => {
    if (!source) {
      return;
    }

    setIsSaving(true);
    try {
      const blob = await renderAvatarBlob(source, crop, previewGeometry);
      const localImageUrl = await blobToDataUrl(blob);
      if (!localImageUrl) {
        throw new Error("The avatar image could not be cached.");
      }

      await onSave(blob, localImageUrl);
      toast({
        title: t("Avatar updated"),
        description: t("The profile photo has been saved."),
      });
      onOpenChange(false);
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error ? t(error.message) : t("The avatar image could not be saved."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!source) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!source || !dragRef.current) {
      return;
    }

    const dx = event.clientX - dragRef.current.x;
    const dy = event.clientY - dragRef.current.y;
    dragRef.current = { x: event.clientX, y: event.clientY };
    setCrop((current) =>
      clampAvatarCropToPreview(
        {
          ...current,
          offsetX: current.offsetX + dx,
          offsetY: current.offsetY + dy,
        },
        previewGeometry,
      ),
    );
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!source) {
      return;
    }

    event.preventDefault();
    const direction = event.deltaY > 0 ? -1 : 1;
    setCrop((current) =>
      clampAvatarCropToPreview(
        {
          ...current,
          zoom: clampZoom(current.zoom + direction * 0.08),
        },
        previewGeometry,
      ),
    );
  };

  const uploadButton = (
    <Button
      type="button"
      variant="outline"
      onClick={() => fileInputRef.current?.click()}
      loading={isLoadingSource}
      disabled={isSaving}
    >
      <UploadIcon />
      {source ? t("Choose another image") : t("Upload image")}
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell contentClassName="max-w-xl" title={title}>
        <div className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={handleFileChange}
          />

          {/* The stage: the picture under its round crop, or the invitation to choose one. */}
          <div className="relative flex min-h-[18rem] w-full items-center justify-center overflow-hidden rounded-lg border border-border bg-fill-sunken p-6 sm:min-h-[20rem]">
            {!source ? (
              <EmptyState
                density="compact"
                icon={<ImageBrokenIcon aria-hidden="true" />}
                title={t("No image uploaded yet")}
                description={t("PNG, JPEG or WebP. You place the round crop after choosing it.")}
                action={uploadButton}
              />
            ) : (
              <div
                ref={previewRef}
                className="relative max-w-full touch-none cursor-grab overflow-hidden rounded-lg border border-border-strong bg-background active:cursor-grabbing"
                style={{
                  width: plannedPreviewSize
                    ? `${plannedPreviewSize.width}px`
                    : `${AVATAR_PREVIEW_SIZE}px`,
                  aspectRatio: `${source.width} / ${source.height}`,
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onWheel={handleWheel}
              >
                <img
                  src={source.objectUrl}
                  alt=""
                  className="h-full w-full select-none"
                  draggable={false}
                  style={{
                    transform: `translate(${crop.offsetX}px, ${crop.offsetY}px) scale(${crop.zoom})`,
                  }}
                  referrerPolicy="no-referrer"
                />
                {/* What falls outside the circle is veiled; the circle is what is saved. */}
                <span
                  className="pointer-events-none absolute left-1/2 top-1/2 block rounded-full shadow-[0_0_0_999px_hsl(var(--background)_/_0.55)] border border-white/80"
                  style={{
                    width: `${previewGeometry.cropSize}px`,
                    height: `${previewGeometry.cropSize}px`,
                    transform: "translate(-50%, -50%)",
                  }}
                />
              </div>
            )}
          </div>

          {source ? (
            <>
              <Field>
                <FieldLabel htmlFor="avatar-zoom">{t("Zoom")}</FieldLabel>
                <div className="flex h-[var(--control-h)] items-center gap-3">
                  <Slider
                    id="avatar-zoom"
                    min={MIN_ZOOM}
                    max={MAX_ZOOM}
                    step={0.01}
                    value={[crop.zoom]}
                    onValueChange={([value]) =>
                      setCrop((current) =>
                        clampAvatarCropToPreview(
                          {
                            ...current,
                            zoom: clampZoom(value ?? current.zoom),
                          },
                          previewGeometry,
                        ),
                      )
                    }
                    aria-label={t("Zoom")}
                    disabled={isSaving}
                  />
                  <span className="w-11 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {Math.round(crop.zoom * 100)}%
                  </span>
                </div>
                <FieldHint>{t("Drag the picture to place it; scroll or use the slider to zoom.")}</FieldHint>
              </Field>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <FieldHint className="min-w-0 truncate">
                  <span className="font-mono text-foreground">
                    {source.width} x {source.height}
                  </span>
                  {source.name ? <> · {source.name}</> : null}
                </FieldHint>
                {uploadButton}
              </div>
            </>
          ) : null}
        </div>

        <FormDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            loading={isSaving} loadingLabel={t("Saving…")}
            disabled={!source || isLoadingSource}
          >
            <ImageSquareIcon />
            {t("Save photo")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }
      reject(new Error("The avatar image could not be cached."));
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("The avatar image could not be cached."));
    };
    reader.readAsDataURL(blob);
  });
}

function clampZoom(value: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}
