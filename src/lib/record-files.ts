// A record's photos and PDFs: a picked file as the business file keeps it, and the calls that list, add,
// read and delete them. Every backup holds every file, so a photo is made smaller here, before it is
// sent, and its original is not kept. A PDF goes as it is.
import { downloadBlob } from "@/lib/download";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { blobToBase64 } from "@/lib/profile-image";
import { api, type RpcResult } from "@/lib/rpc-api";
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { RECORD_FILE_MAX } from "@/shared/field-limits";

export type RecordFile = RpcResult<"files.listRecordFiles">[number];

/** What the file picker offers. HEIC is among it so that picking one says why it can't be added. */
export const RECORD_FILE_ACCEPT = "image/*,.heic,.heif,application/pdf";

/** A stored photo's long side, in pixels. */
const PHOTO_SIDE = 1600;
const PHOTO_QUALITY = 0.85;

/** The photo as a JPEG of at most PHOTO_SIDE pixels, upright as the camera held it. */
async function smallerPhoto(file: File): Promise<Blob> {
  const photo = await createImageBitmap(file).catch(() => {
    throw new Error("The image could not be decoded.");
  });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(photo.width, photo.height));
  const [width, height] = [photo.width, photo.height].map((side) => Math.max(1, Math.round(side * scale)));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  // A JPEG has no transparency: what was see-through is white, not black.
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(photo, 0, 0, width, height);
  photo.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: PHOTO_QUALITY });
}

/** A picked file as it is stored; throws what to tell the person when it can't be. */
async function prepared(file: File) {
  if (file.type === "application/pdf") {
    if (file.size > RECORD_FILE_MAX.megabytes * 1024 * 1024) {
      throw new Error(t("This PDF is larger than {{size}} MB.", { size: formatNumber(RECORD_FILE_MAX.megabytes) }));
    }
    return { name: file.name, file: { mimeType: file.type, data: await blobToBase64(file) } } as const;
  }
  // The type is empty where the system does not know the format.
  if (/^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
    throw new Error("kleaf can't read HEIC photos. Save the photo as a JPEG and add that.");
  }
  if (!file.type.startsWith("image/")) throw new Error("Only photos and PDF files can be added.");
  const name = `${file.name.replace(/\.[^.]*$/, "").slice(0, RECORD_FILE_MAX.name - 4)}.jpg`;
  return { name, file: { mimeType: "image/jpeg", data: await blobToBase64(await smallerPhoto(file)) } } as const;
}

export const addRecordFile = async (recordId: string, file: File) =>
  rpcMutation(api.files.addRecordFile, { recordId, ...(await prepared(file)) });

/** Deletes a file for good. */
export const deleteRecordFile = (id: string) => rpcMutation(api.files.deleteRecordFile, { id });

/** Saves a copy of a file where the person chooses. */
export async function saveRecordFile({ id, name }: RecordFile) {
  const { mimeType, data } = await rpcQuery(api.files.getFile, { id });
  downloadBlob(name, new Blob([Uint8Array.from(atob(data), (char) => char.charCodeAt(0))], { type: mimeType }));
}
