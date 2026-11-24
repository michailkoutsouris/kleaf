const AVATAR_OUTPUT_SIZE = 320;
export const AVATAR_PREVIEW_SIZE = 256;
const AVATAR_PREVIEW_MAX_WIDTH = 448;
const AVATAR_PREVIEW_MAX_HEIGHT = 320;
const AVATAR_MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const AVATAR_SOURCE_PROXY_PATH = "/api/media/avatar-source";
const AVATAR_ACCEPTED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export type AvatarImageSource = {
  objectUrl: string;
  width: number;
  height: number;
  type: string;
  name?: string;
};

export type AvatarCropState = {
  zoom: number;
  offsetX: number;
  offsetY: number;
};

export type AvatarPreviewSize = {
  width: number;
  height: number;
};

type AvatarPreviewGeometry = AvatarPreviewSize & {
  cropSize: number;
};

function validateAvatarBlob(blob: Blob) {
  if (!AVATAR_ACCEPTED_TYPES.has(blob.type)) {
    throw new Error("Please use a JPG, PNG, or WebP image.");
  }

  if (blob.size > AVATAR_MAX_SOURCE_BYTES) {
    throw new Error("Please use an image smaller than 8 MB.");
  }
}

export function getAvatarPreviewFrameSize(
  source: Pick<AvatarImageSource, "width" | "height">,
): AvatarPreviewSize {
  const aspectRatio = getSafeAspectRatio(source.width, source.height);
  const maxAspectRatio = AVATAR_PREVIEW_MAX_WIDTH / AVATAR_PREVIEW_MAX_HEIGHT;

  if (aspectRatio >= maxAspectRatio) {
    return {
      width: AVATAR_PREVIEW_MAX_WIDTH,
      height: AVATAR_PREVIEW_MAX_WIDTH / aspectRatio,
    };
  }

  return {
    width: AVATAR_PREVIEW_MAX_HEIGHT * aspectRatio,
    height: AVATAR_PREVIEW_MAX_HEIGHT,
  };
}

export function getAvatarPreviewGeometry(
  size: AvatarPreviewSize,
): AvatarPreviewGeometry {
  const width = Math.max(1, size.width);
  const height = Math.max(1, size.height);

  return {
    width,
    height,
    cropSize: Math.max(1, Math.min(width, height)),
  };
}

export function clampAvatarCropToPreview(
  crop: AvatarCropState,
  preview: AvatarPreviewGeometry,
): AvatarCropState {
  const zoom = Math.max(1, crop.zoom);
  const maxOffsetX = Math.max(0, (preview.width * zoom - preview.cropSize) / 2);
  const maxOffsetY = Math.max(0, (preview.height * zoom - preview.cropSize) / 2);

  return {
    zoom,
    offsetX: clamp(crop.offsetX, -maxOffsetX, maxOffsetX),
    offsetY: clamp(crop.offsetY, -maxOffsetY, maxOffsetY),
  };
}

export async function createAvatarImageSource(
  blob: Blob,
  name?: string,
): Promise<AvatarImageSource> {
  validateAvatarBlob(blob);
  const objectUrl = URL.createObjectURL(blob);

  try {
    const image = await loadHtmlImage(objectUrl);
    return {
      objectUrl,
      width: image.naturalWidth,
      height: image.naturalHeight,
      type: blob.type,
      name,
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

export async function fetchAvatarImageSource(
  imageUrl: string,
): Promise<AvatarImageSource> {
  const parsedUrl = parseAvatarRemoteUrl(imageUrl);
  const blob = await fetchAvatarImageBlob(parsedUrl.toString());
  return createAvatarImageSource(blob, parsedUrl.hostname);
}

export async function fetchAvatarImageBlob(imageUrl: string): Promise<Blob> {
  const parsedUrl = parseAvatarRemoteUrl(imageUrl);
  const response = await fetch(buildAvatarSourceProxyUrl(parsedUrl.toString()), {
    credentials: "include",
  });
  if (!response.ok) {
    let message = "The image link could not be loaded.";

    try {
      const payload = (await response.json()) as { error?: string };
      if (typeof payload.error === "string" && payload.error.trim()) {
        message = payload.error;
      }
    } catch {
      // Keep the default user-facing message when the proxy body is not JSON.
    }

    throw new Error(message);
  }

  return response.blob();
}

export function revokeAvatarImageSource(source: AvatarImageSource | null) {
  if (source?.objectUrl) {
    URL.revokeObjectURL(source.objectUrl);
  }
}

export async function renderAvatarBlob(
  source: AvatarImageSource,
  crop: AvatarCropState,
  preview: AvatarPreviewGeometry = {
    width: AVATAR_PREVIEW_SIZE,
    height: AVATAR_PREVIEW_SIZE,
    cropSize: AVATAR_PREVIEW_SIZE,
  },
): Promise<Blob> {
  const image = await loadHtmlImage(source.objectUrl);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_OUTPUT_SIZE;
  canvas.height = AVATAR_OUTPUT_SIZE;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Image processing is not available in this browser.");
  }

  const zoom = Math.max(1, crop.zoom);
  const sourceToPreviewScale = Math.min(
    preview.width / image.naturalWidth,
    preview.height / image.naturalHeight,
  ) * zoom;
  const cropSize = Math.min(
    preview.cropSize / sourceToPreviewScale,
    image.naturalWidth,
    image.naturalHeight,
  );
  const halfCropSize = cropSize / 2;
  const sourceCenterX = clamp(
    image.naturalWidth / 2 - crop.offsetX / sourceToPreviewScale,
    halfCropSize,
    image.naturalWidth - halfCropSize,
  );
  const sourceCenterY = clamp(
    image.naturalHeight / 2 - crop.offsetY / sourceToPreviewScale,
    halfCropSize,
    image.naturalHeight - halfCropSize,
  );

  ctx.clearRect(0, 0, AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE);
  ctx.drawImage(
    image,
    sourceCenterX - halfCropSize,
    sourceCenterY - halfCropSize,
    cropSize,
    cropSize,
    0,
    0,
    AVATAR_OUTPUT_SIZE,
    AVATAR_OUTPUT_SIZE,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("The avatar image could not be prepared."));
          return;
        }
        resolve(blob);
      },
      "image/webp",
      0.86,
    );
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image could not be decoded."));
    image.src = src;
  });
}

function getSafeAspectRatio(width: number, height: number) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return 1;
  }

  return width / height;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function buildAvatarSourceProxyUrl(imageUrl: string) {
  const params = new URLSearchParams({
    url: imageUrl,
  });
  return `${AVATAR_SOURCE_PROXY_PATH}?${params.toString()}`;
}

function parseAvatarRemoteUrl(imageUrl: string) {
  try {
    const parsedUrl = new URL(imageUrl);
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error("Please use a valid http or https image link.");
    }
    return parsedUrl;
  } catch {
    throw new Error("Please use a valid http or https image link.");
  }
}
