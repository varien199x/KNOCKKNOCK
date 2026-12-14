import { encodeUtf8, packWirePayload } from '../codec/header.ts';
import { createKeyedSlotCursor } from '../codec/order.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import type { PixelBuffer } from '../types.ts';
import { writeWireBitsToPlane } from './bitplane-io.ts';

/**
 * M1 · Ghost Byte (§5.1, §7.2, §7.5):
 * Identity cover transform + bit-plane 0 keyed permutation embed.
 */
export function embedGhost(
  cover: PixelBuffer,
  message: string,
  key: string
): { output: PixelBuffer; payloadBytes: number; usedBits: number } {
  const { width, height } = cover;
  const capacityBits = width * height * 3;
  const plainBytes = encodeUtf8(message);
  const wire = packWirePayload(plainBytes, key, capacityBits);
  const totalBits = wire.length * 8;

  const normalized = flattenOpaqueRgba(cover);
  const cursor = createKeyedSlotCursor(width, height, key, totalBits);
  writeWireBitsToPlane(normalized.data, wire, cursor, 0);

  return {
    output: normalized,
    payloadBytes: plainBytes.length,
    usedBits: totalBits
  };
}
