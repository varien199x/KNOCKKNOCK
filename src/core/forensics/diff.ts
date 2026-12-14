import type { PixelBuffer } from '../types.ts';

/**
 * Precomputed signed per-pixel delta cache so the gain slider updates live
 * without recomputing base diff (AC-05.2).
 * Stores signed luminance/channel darken & brighten magnitudes per pixel:
 *  - dark[p]: max(0, sum of negative deltas) / 3 or max negative delta
 *  - bright[p]: max(0, sum of positive deltas) / 3 or max positive delta
 *  - baseLum[p]: suppressed base luminance (0..255)
 */
export interface CachedBaseDiff {
  width: number;
  height: number;
  darken: Uint8Array;
  brighten: Uint8Array;
  baseLum: Uint8Array;
}

export function computeBaseDiff(
  original: PixelBuffer,
  stego: PixelBuffer
): CachedBaseDiff {
  const { width, height } = original;
  const pixelCount = width * height;
  const darken = new Uint8Array(pixelCount);
  const brighten = new Uint8Array(pixelCount);
  const baseLum = new Uint8Array(pixelCount);

  const a = original.data;
  const b = stego.data;

  for (let p = 0, off = 0; p < pixelCount; p++, off += 4) {
    const dr = b[off] - a[off];
    const dg = b[off + 1] - a[off + 1];
    const db = b[off + 2] - a[off + 2];

    let neg = 0;
    let pos = 0;
    if (dr < 0) neg = Math.max(neg, -dr);
    else if (dr > 0) pos = Math.max(pos, dr);

    if (dg < 0) neg = Math.max(neg, -dg);
    else if (dg > 0) pos = Math.max(pos, dg);

    if (db < 0) neg = Math.max(neg, -db);
    else if (db > 0) pos = Math.max(pos, db);

    darken[p] = neg;
    brighten[p] = pos;
    // Suppressed base luminance (~14% intensity) for spatial orientation
    baseLum[p] = ((77 * a[off] + 150 * a[off + 1] + 29 * a[off + 2]) >>> 11);
  }

  return { width, height, darken, brighten, baseLum };
}

/**
 * Renders amplified forensic diff (AC-05.1):
 *  - Red channel = darken-only deltas scaled by gain
 *  - Green channel = brighten-only deltas scaled by gain
 *  - Base luminance suppressed in background so alterations pop immediately.
 */
export function renderAmplifiedDiff(
  cache: CachedBaseDiff,
  gain: number,
  target?: Uint8ClampedArray
): Uint8ClampedArray {
  const pixelCount = cache.width * cache.height;
  const out = target && target.length === pixelCount * 4
    ? target
    : new Uint8ClampedArray(pixelCount * 4);
  const { darken, brighten, baseLum } = cache;

  for (let p = 0, off = 0; p < pixelCount; p++, off += 4) {
    const base = baseLum[p];
    const rDelta = darken[p] * gain;
    const gDelta = brighten[p] * gain;

    out[off] = rDelta > 0 ? Math.min(255, base + rDelta) : base;
    out[off + 1] = gDelta > 0 ? Math.min(255, base + gDelta) : base;
    out[off + 2] = base;
    out[off + 3] = 255;
  }

  return out;
}
