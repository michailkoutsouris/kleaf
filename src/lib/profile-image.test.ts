import { describe, expect, it } from "vitest";

import {
  clampAvatarCropToPreview,
  getAvatarPreviewGeometry,
} from "@/lib/profile-image";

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
