import { SLIDER_MAX, SLIDER_MIN } from '../constants.ts';
import { encodeUtf8, packWirePayload } from '../codec/header.ts';
import { createKeyedSlotCursor } from '../codec/order.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import type { PixelBuffer } from '../types.ts';
import { writeWireBitsToPlane } from './bitplane-io.ts';

function clampShift(s: number): number {
  return Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, Math.round(s)));
}

/**
 * M4 · Spectral Fringe (§5.1, §7.5):
 * Horizontal chromatic split: R sampled at x+s, B at x-s, G intact (clamped at borders).
 * Payload embedded into bit-plane 2 using keyed permutation order — plane 0 untouched.
 */
export function embedFringe(
  cover: PixelBuffer,
  message: string,
  key: string,
  slider: number = 6
): { output: PixelBuffer; payloadBytes: number; usedBits: number } {
  const { width, height } = cover;
  const capacityBits = width * height * 3;
  const plainBytes = encodeUtf8(message);
  const wire = packWirePayload(plainBytes, key, capacityBits);
  const totalBits = wire.length * 8;

  const shift = clampShift(slider);
  const normalized = flattenOpaqueRgba(cover);
  const src = normalized.data;
  const out = new Uint8ClampedArray(src.length);
  const maxX = width - 1;

  for (let y = 0; y < height; y++) {
    const rowBase = y * width;
    for (let x = 0; x < width; x++) {
      const rx = x + shift > maxX ? maxX : x + shift;
      const bx = x - shift < 0 ? 0 : x - shift;
      const dstOff = (rowBase + x) * 4;
      out[dstOff] = src[(rowBase + rx) * 4];
      out[dstOff + 1] = src[dstOff + 1];
      out[dstOff + 2] = src[(rowBase + bx) * 4 + 2];
      out[dstOff + 3] = 255;
    }
  }

  const cursor = createKeyedSlotCursor(width, height, key, totalBits);
  writeWireBitsToPlane(out, wire, cursor, 2);

  return {
    output: { width, height, data: out },
    payloadBytes: plainBytes.length,
    usedBits: totalBits
  };
}
