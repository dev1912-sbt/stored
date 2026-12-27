import { describe, expect, it } from "vitest";
import {
  clampOffset,
  clampScale,
  fitScaleFor,
  MAX_SCALE,
  MIN_SCALE,
  zoomAtPoint,
} from "../../src/client/imageViewerMath";

describe("clampScale", () => {
  it("clamps to 10 %–800 %", () => {
    expect(clampScale(0)).toBe(MIN_SCALE);
    expect(clampScale(0.05)).toBe(MIN_SCALE);
    expect(clampScale(1)).toBe(1);
    expect(clampScale(100)).toBe(MAX_SCALE);
  });
});

describe("fitScaleFor", () => {
  const viewport = { width: 800, height: 600 };

  it("fits the larger dimension without upscaling past 100 %", () => {
    expect(fitScaleFor({ width: 400, height: 300 }, viewport)).toBe(1);
    expect(fitScaleFor({ width: 1600, height: 600 }, viewport)).toBeCloseTo(0.5);
    expect(fitScaleFor({ width: 800, height: 1200 }, viewport)).toBeCloseTo(0.5);
  });

  it("never goes below the minimum scale", () => {
    expect(fitScaleFor({ width: 100000, height: 100000 }, viewport)).toBe(MIN_SCALE);
  });

  it("returns 1 for empty dimensions", () => {
    expect(fitScaleFor({ width: 0, height: 100 }, viewport)).toBe(1);
    expect(fitScaleFor({ width: 100, height: 100 }, { width: 0, height: 0 })).toBe(1);
  });
});

describe("zoomAtPoint", () => {
  it("keeps the image point under the cursor fixed when unclamped", () => {
    const offset = { x: 30, y: -20 };
    const anchor = { x: 100, y: -50 };
    const from = 0.5;
    const to = 1.25;
    const result = zoomAtPoint(from, to, offset, anchor);

    expect(result.scale).toBe(to);
    expect((anchor.x - result.offset.x) / result.scale).toBeCloseTo(
      (anchor.x - offset.x) / from,
      10,
    );
    expect((anchor.y - result.offset.y) / result.scale).toBeCloseTo(
      (anchor.y - offset.y) / from,
      10,
    );
  });

  it("stops at the zoom bounds", () => {
    expect(zoomAtPoint(MAX_SCALE, 100, { x: 0, y: 0 }, { x: 0, y: 0 }).scale).toBe(MAX_SCALE);
    expect(zoomAtPoint(MIN_SCALE, 0.01, { x: 0, y: 0 }, { x: 0, y: 0 }).scale).toBe(MIN_SCALE);
  });
});

describe("clampOffset", () => {
  const viewport = { width: 800, height: 600 };

  it("zeroes the offset when the image fits the viewport", () => {
    const image = { width: 400, height: 300 };
    expect(clampOffset({ x: 200, y: -100 }, image, viewport, 1)).toEqual({ x: 0, y: 0 });
  });

  it("bounds the offset so the image cannot leave the viewport", () => {
    const image = { width: 1600, height: 1200 };
    expect(clampOffset({ x: 9999, y: -9999 }, image, viewport, 1)).toEqual({
      x: 400,
      y: -300,
    });
    expect(clampOffset({ x: -9999, y: 9999 }, image, viewport, 1)).toEqual({
      x: -400,
      y: 300,
    });
  });
});
