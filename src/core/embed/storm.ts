import { SEED_NS_STORM, SLIDER_MAX, SLIDER_MIN } from '../constants.ts';
import { encodeUtf8, packWirePayload } from '../codec/header.ts';
import { createKeyedSlotCursor } from '../codec/order.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import { fnv1a32, mulberry32 } from '../prng.ts';
import type { PixelBuffer } from '../types.ts';
import { writeWireBitsToPlane } from './bitplane-io.ts';

function clampSlider(s: number): number {
  return Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, Math.round(s)));
}

/**
 * M2 · Adversarial Storm (§5.1):
 * Deterministic per-pixel noise on all RGB channels seeded by fnv1a32("storm:" + key),
 * THEN Ghost Byte embed into bit-plane 0 on the transformed pixels.
 * At default slider = 1, exact ±1 perturbation per channel.
 */
export function embedStorm(
  cover: PixelBuffer,
  message: string,
  key: string,
  slider: number = 1
): { output: PixelBuffer; payloadBytes: number; usedBits: number } {
  const { width, height } = cover;
  const capacityBits = width * height * 3;
  const plainBytes = encodeUtf8(message);
  const wire = packWirePayload(plainBytes, key, capacityBits);
  const totalBits = wire.length * 8;

  const amp = clampSlider(slider);
  const normalized = flattenOpaqueRgba(cover);
  const data = normalized.data;
  const rng = mulberry32(fnv1a32(SEED_NS_STORM + key));

  if (amp === 1) {
    for (let i = 0; i < data.length; i += 4) {
      const dr = rng() < 0.5 ? -1 : 1;
      const dg = rng() < 0.5 ? -1 : 1;
      const db = rng() < 0.5 ? -1 : 1;
      data[i] = data[i] + dr;
      data[i + 1] = data[i + 1] + dg;
      data[i + 2] = data[i + 2] + db;
    }
  } else {
    for (let i = 0; i < data.length; i += 4) {
      const dr = (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * amp));
      const dg = (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * amp));
      const db = (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * amp));
      data[i] = data[i] + dr;
      data[i + 1] = data[i + 1] + dg;
      data[i + 2] = data[i + 2] + db;
    }
  }

  const cursor = createKeyedSlotCursor(width, height, key, totalBits);
  writeWireBitsToPlane(data, wire, cursor, 0);

  return {
    output: normalized,
    payloadBytes: plainBytes.length,
    usedBits: totalBits
  };
}
