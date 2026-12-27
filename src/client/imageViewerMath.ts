export interface Size {
  width: number;
  height: number;
}

export interface Offset {
  x: number;
  y: number;
}

export interface ViewerState {
  scale: number;
  offset: Offset;
}

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_SCALE;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** Fit inside the viewport, never upscaling past 100 % and never below MIN_SCALE. */
export function fitScaleFor(image: Size, viewport: Size): number {
  if (image.width <= 0 || image.height <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    return 1;
  }
  return clampScale(Math.min(viewport.width / image.width, viewport.height / image.height, 1));
}

/** Maximum pan distance in each axis so the image cannot be dragged out of view. */
export function maxOffset(image: Size, viewport: Size, scale: number): Offset {
  return {
    x: Math.max(0, (image.width * scale - viewport.width) / 2),
    y: Math.max(0, (image.height * scale - viewport.height) / 2),
  };
}

function clamp(value: number, low: number, high: number): number {
  const result = Math.min(high, Math.max(low, value));
  return result === 0 ? 0 : result;
}

export function clampOffset(offset: Offset, image: Size, viewport: Size, scale: number): Offset {
  const max = maxOffset(image, viewport, scale);
  return {
    x: clamp(offset.x, -max.x, max.x),
    y: clamp(offset.y, -max.y, max.y),
  };
}

/** Zoom about `anchor` (viewport coordinates relative to its centre), keeping that image point fixed. */
export function zoomAtPoint(
  currentScale: number,
  nextScale: number,
  offset: Offset,
  anchor: Offset,
): ViewerState {
  const from = clampScale(currentScale);
  const scale = clampScale(nextScale);
  const ratio = scale / from;
  const offsetNext: Offset = {
    x: anchor.x - (anchor.x - offset.x) * ratio,
    y: anchor.y - (anchor.y - offset.y) * ratio,
  };
  return { scale, offset: offsetNext };
}
