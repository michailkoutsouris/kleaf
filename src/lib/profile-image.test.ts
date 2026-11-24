import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clampAvatarCropToPreview,
  fetchAvatarImageBlob,
  getAvatarPreviewGeometry,
} from "@/lib/profile-image";

const fetchMock = vi.fn();

describe("fetchAvatarImageBlob", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("loads remote avatar images through the authenticated proxy route", async () => {
    const blob = new Blob(["avatar"], { type: "image/png" });
    fetchMock.mockResolvedValue({
      ok: true,
      blob: vi.fn().mockResolvedValue(blob),
    });

    await expect(
      fetchAvatarImageBlob("https://example.com/photo.png"),
    ).resolves.toBe(blob);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/media/avatar-source?url=https%3A%2F%2Fexample.com%2Fphoto.png",
      {
        credentials: "include",
      },
    );
  });

  it("rejects invalid URLs before calling the proxy", async () => {
    await expect(fetchAvatarImageBlob("notaurl")).rejects.toThrow(
      "Please use a valid http or https image link.",
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("getAvatarPreviewGeometry", () => {
  it("uses the full smaller preview dimension as the max crop size", () => {
    expect(getAvatarPreviewGeometry({ width: 448, height: 320 })).toEqual({
      width: 448,
      height: 320,
      cropSize: 320,
    });
    expect(getAvatarPreviewGeometry({ width: 240, height: 360 })).toEqual({
      width: 240,
      height: 360,
      cropSize: 240,
    });
  });
});

describe("clampAvatarCropToPreview", () => {
  it("allows panning across the larger axis while keeping the full max square", () => {
    expect(
      clampAvatarCropToPreview(
        {
          zoom: 1,
          offsetX: 999,
          offsetY: 999,
        },
        getAvatarPreviewGeometry({ width: 448, height: 320 }),
      ),
    ).toEqual({
      zoom: 1,
      offsetX: 64,
      offsetY: 0,
    });
  });
});
