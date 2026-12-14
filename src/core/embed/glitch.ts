import { SEED_NS_GLITCH, SLIDER_MAX, SLIDER_MIN } from '../constants.ts';
import { encodeUtf8, packWirePayload } from '../codec/header.ts';
import { createKeyedSlotCursor } from '../codec/order.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import { fnv1a32, mulberry32 } from '../prng.ts';
import type { PixelBuffer } from '../types.ts';
import { writeWireBitsToPlane } from './bitplane-io.ts';

function clampIntensity(s: number): number {
  return Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, Math.round(s)));
}

/**
 * M5 · Datamosh Veil (§5.1):
 * Cover transform: N horizontal band shifts + channel rotations seeded by fnv1a32("glitch:" + key),
 * scaled by intensity slider (1..14).
 * THEN Ghost Byte embed into bit-plane 0 of keyed channel order.
 */
export function embedGlitch(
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

  const intensity = clampIntensity(slider);
  const normalized = flattenOpaqueRgba(cover);
  const src = normalized.data;
  const out = new Uint8ClampedArray(src);
  const rng = mulberry32(fnv1a32(SEED_NS_GLITCH + key));

  const bandCount = Math.max(2, Math.min(height, intensity * 2 + 2));
  const maxShift = Math.max(2, Math.floor((width * intensity) / 40));
  const minBandH = Math.max(1, Math.floor(height / 48));
  const maxBandH = Math.max(minBandH + 1, Math.floor((height * (intensity + 3)) / 90));

  for (let b = 0; b < bandCount; b++) {
    const yStart = Math.floor(rng() * height);
    const bandH = minBandH + Math.floor(rng() * (maxBandH - minBandH + 1));
    const yEnd = Math.min(height, yStart + bandH);
    const rawShift = Math.floor(rng() * (maxShift * 2 + 1)) - maxShift;
    const dx = rawShift === 0 ? 1 : rawShift;
    const rot = Math.floor(rng() * 3); // 0: RGB, 1: GBR, 2: BRG

    for (let y = yStart; y < yEnd; y++) {
      const rowBase = y * width;
      for (let x = 0; x < width; x++) {
        let sx = (x + dx) % width;
        if (sx < 0) sx += width;
        const sOff = (rowBase + sx) * 4;
        const dOff = (rowBase + x) * 4;
        const r = src[sOff];
        const g = src[sOff + 1];
        const bl = src[sOff + 2];
        if (rot === 0) {
          out[dOff] = r;
          out[dOff + 1] = g;
          out[dOff + 2] = bl;
        } else if (rot === 1) {
          out[dOff] = g;
          out[dOff + 1] = bl;
          out[dOff + 2] = r;
        } else {
          out[dOff] = bl;
          out[dOff + 1] = r;
          out[dOff + 2] = g;
        }
        out[dOff + 3] = 255;
      }
    }
  }

  const cursor = createKeyedSlotCursor(width, height, key, totalBits);
  writeWireBitsToPlane(out, wire, cursor, 0);

  return {
    output: { width, height, data: out },
    payloadBytes: plainBytes.length,
    usedBits: totalBits
  };
}
