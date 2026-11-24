import { useEffect, useMemo, useRef, useState } from "react";
import { ImageOff, ImageUp, Link2, Loader2, Upload, X } from "@/components/ui/phosphor-icons";

import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";
import { rpcApi, rpcMutation } from "@/lib/rpc-client";
import { t } from "@/lib/i18n";
import { type LocalAvatarKind } from "@/lib/local-media";
import {
  AVATAR_PREVIEW_SIZE,
  type AvatarCropState,
  type AvatarImageSource,
  type AvatarPreviewSize,
  clampAvatarCropToPreview,
  createAvatarImageSource,
  fetchAvatarImageSource,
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
  onSave: (storageId: string, localImageUrl: string) => Promise<void>;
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
  const [imageUrl, setImageUrl] = useState("");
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

    setImageUrl("");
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

  const handleLoadUrl = async () => {
    const nextUrl = imageUrl.trim();
    if (!nextUrl) {
      return;
    }

    setIsLoadingSource(true);
    try {
      replaceSource(await fetchAvatarImageSource(nextUrl));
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
      const uploadUrl = await rpcMutation<string>(
        rpcApi.media.generateAvatarUploadUrl,
        {},
      );
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": blob.type },
        body: blob,
      });
      if (!response.ok) {
        throw new Error("The avatar image could not be uploaded.");
      }

      const { storageId } = (await response.json()) as { storageId?: string };
      if (!storageId) {
        throw new Error("The avatar image could not be uploaded.");
      }

      const localImageUrl = await blobToDataUrl(blob);
      if (!localImageUrl) {
        throw new Error("The avatar image could not be cached.");
      }

      await onSave(storageId, localImageUrl);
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell contentClassName="max-w-xl" title={title}>
        <div className="space-y-5">
          <div className="space-y-5">
            <div className="relative flex min-h-[18rem] w-full items-center justify-center overflow-hidden rounded-lg border border-border bg-secondary/40 p-6 sm:min-h-[20rem]">
              {!source ? (
                <p className="relative z-10 flex flex-col items-center gap-3 text-center text-sm text-muted-foreground">
                  <ImageOff className="h-10 w-10" aria-hidden="true" />
                  <span>{t("No image uploaded yet")}</span>
                </p>
              ) : null}
              {source ? (
                <div
                  ref={previewRef}
                  className="relative max-w-full touch-none cursor-grab overflow-hidden rounded-lg border-4 border-white bg-background shadow-[0_0_0_1px_hsl(var(--foreground)_/_0.16),0_18px_60px_hsl(var(--foreground)_/_0.28)] active:cursor-grabbing"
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
                  <div
                    className="pointer-events-none absolute left-1/2 top-1/2 rounded-full shadow-[0_0_0_999px_hsl(var(--background)_/_0.38)] ring-1 ring-inset ring-white/80"
                    style={{
                      width: `${previewGeometry.cropSize}px`,
                      height: `${previewGeometry.cropSize}px`,
                      transform: "translate(-50%, -50%)",
                    }}
                  >
                    <div className="absolute left-0 top-0 h-6 w-6 border-l-4 border-t-4 border-white" />
                    <div className="absolute right-0 top-0 h-6 w-6 border-r-4 border-t-4 border-white" />
                    <div className="absolute bottom-0 left-0 h-6 w-6 border-b-4 border-l-4 border-white" />
                    <div className="absolute bottom-0 right-0 h-6 w-6 border-b-4 border-r-4 border-white" />
                  </div>
                </div>
              ) : null}
            </div>

            <div className="min-w-0 space-y-4">
              <div className="grid gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={handleFileChange}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-center"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isLoadingSource || isSaving}
                >
                  <Upload className="h-4 w-4" />
                  {t("Upload image")}
                </Button>
              </div>

              <Field>
                <FieldLabel htmlFor="avatar-image-url">
                  {t("Image link")}
                </FieldLabel>
                <div className="grid gap-2">
                  <Input
                    id="avatar-image-url"
                    type="url"
                    value={imageUrl}
                    onChange={(event) => setImageUrl(event.target.value)}
                    placeholder={t("https://example.com/photo.jpg")}
                    disabled={isLoadingSource || isSaving}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full justify-center"
                    onClick={handleLoadUrl}
                    disabled={isLoadingSource || isSaving || !imageUrl.trim()}
                    aria-label={t("Load image link")}
                    title={t("Load image link")}
                  >
                    {isLoadingSource ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Link2 className="h-4 w-4" />
                    )}
                    {t("Load image link")}
                  </Button>
                </div>
              </Field>

              {source ? (
                <>
                  <Field>
                    <FieldLabel htmlFor="avatar-zoom">{t("Zoom")}</FieldLabel>
                    <div className="korvin-field-control flex items-center gap-3 rounded-md border border-input bg-input px-3 py-3">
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
                  </Field>

                  <div className="rounded-md border border-border bg-secondary/25 px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {source.width} x {source.height}
                    </span>{" "}
                    {source.name ? <span>{source.name}</span> : null}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <FormDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            <X className="h-4 w-4" />
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={!source || isLoadingSource || isSaving}
          >
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ImageUp className="h-4 w-4" />
            )}
            {isSaving ? t("Saving...") : t("Save photo")}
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
