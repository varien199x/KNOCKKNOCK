import type { PixelBuffer } from '../types.ts';

export type RgbChannel = 0 | 1 | 2; // 0=R, 1=G, 2=B

/**
 * Extracts a single bit-plane (0..3) of a single RGB channel (0..2) as a bilevel RGBA image (AC-06.1).
 * Optimized single-pass loop: < 10 ms at 1400^2.
 */
export function extractBitPlane(
  source: PixelBuffer,
  channel: RgbChannel,
  bit: number,
  target?: Uint8ClampedArray
): Uint8ClampedArray {
  const src = source.data;
  const len = src.length;
  const out = target && target.length === len ? target : new Uint8ClampedArray(len);
  const mask = 1 << bit;

  for (let i = 0; i < len; i += 4) {
    const v = (src[i + channel] & mask) !== 0 ? 255 : 0;
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }

  return out;
}
