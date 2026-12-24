import { beforeEach, describe, expect, it, vi } from "vitest";

import { serveRpc } from "@/test/service";
import { addRecordFile, saveRecordFile } from "./record-files";

/** What the canvas was given, and the photo it hands back. */
const drawn: { width: number; height: number; quality?: number; type?: string; fill?: unknown }[] = [];
/** A camera photo of `width` by `height`: jsdom decodes no image and has no canvas. */
const photograph = (width: number, height: number) => {
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width, height, close: () => undefined })));
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
      constructor(public width: number, public height: number) {}
      getContext = () => this.context;
      convertToBlob = async (options: { type: string; quality: number }) => {
        drawn.push({ width: this.width, height: this.height, ...options, fill: this.context.fillStyle });
        return new Blob(["small"], { type: options.type });
      };
    },
  );
};
const file = (name: string, type: string, content = "x") => new File([content], name, { type });

let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  drawn.length = 0;
  service = serveRpc({ "files.addRecordFile": (args) => ({ id: "f-1", name: args.name }) });
});

describe("adding a file to a record", () => {
  it.each([
    [4000, 3000, 1600, 1200],
    [3000, 4000, 1200, 1600],
    [800, 600, 800, 600],
    [20_000, 4, 1600, 1],
  ])("sends a photo of %d by %d as a JPEG of %d by %d", async (width, height, smallerWidth, smallerHeight) => {
    photograph(width, height);
    await addRecordFile("VEH-AAAA0001", file("left door.png", "image/png"));
    expect(drawn).toEqual([{ width: smallerWidth, height: smallerHeight, type: "image/jpeg", quality: 0.85, fill: "white" }]);
    expect(service.sent("files.addRecordFile")).toEqual([
      { recordId: "VEH-AAAA0001", name: "left door.jpg", file: { mimeType: "image/jpeg", data: btoa("small") }, clientMutationId: expect.any(String) },
    ]);
  });

  it("sends a PDF as it is, up to 10 MB", async () => {
    await addRecordFile("POR-AAAA0001", file("receipt.pdf", "application/pdf", "%PDF-1.7"));
    expect(service.sent("files.addRecordFile")).toEqual([expect.objectContaining({ name: "receipt.pdf", file: { mimeType: "application/pdf", data: btoa("%PDF-1.7") } })]);

    const large = file("scan.pdf", "application/pdf");
    Object.defineProperty(large, "size", { value: 10 * 1024 * 1024 + 1 });
    await expect(addRecordFile("POR-AAAA0001", large)).rejects.toThrow("This PDF is larger than 10 MB.");
    expect(service.sent("files.addRecordFile")).toHaveLength(1);
  });

  it("says why another file can't be added, and sends nothing", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.reject(new DOMException("", "InvalidStateError"))));
    const heic = "kleaf can't read HEIC photos. Save the photo as a JPEG and add that.";
    await expect(addRecordFile("CUS-AAAA0001", file("IMG_0001.HEIC", ""))).rejects.toThrow(heic);
    await expect(addRecordFile("CUS-AAAA0001", file("photo", "image/heif"))).rejects.toThrow(heic);
    await expect(addRecordFile("CUS-AAAA0001", file("offer.docx", "application/msword"))).rejects.toThrow("Only photos and PDF files can be added.");
    await expect(addRecordFile("CUS-AAAA0001", file("broken.jpg", "image/jpeg"))).rejects.toThrow("The image could not be decoded.");
    expect(service.calls()).toEqual([]);
  });
});

describe("a copy of a file", () => {
  it("is handed over under its name with the bytes the business file holds", async () => {
    service.answer({ "files.getFile": { mimeType: "application/pdf", data: btoa("%PDF-\u00ff") } });
    let saved: Blob | undefined;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => ((saved = blob), "blob:copy"), revokeObjectURL: () => undefined }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("receipt.pdf");
    });
    await saveRecordFile({ id: "f-1", name: "receipt.pdf", mimeType: "application/pdf", size: 6, createdAt: 0, url: "/api/files/f-1" });
    expect(click).toHaveBeenCalledTimes(1);
    expect(saved).toMatchObject({ type: "application/pdf", size: 6 });
  });
});
