import { createKeyedSlotCursor } from '../codec/order.ts';
import { readWirePayloadFromPlane } from '../embed/bitplane-io.ts';
import type { PixelBuffer } from '../types.ts';

/**
 * M1 · Ghost Byte decoder (§5.1): reverses keyed permutation and reads bit-plane 0.
 */
export function decodeGhost(
  stego: PixelBuffer,
  key: string
): { text: string; byteLength: number } {
  const cursor = createKeyedSlotCursor(stego.width, stego.height, key);
  return readWirePayloadFromPlane(stego.data, cursor, 0, key);
}
