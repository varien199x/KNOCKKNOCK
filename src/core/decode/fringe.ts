import { createKeyedSlotCursor } from '../codec/order.ts';
import { readWirePayloadFromPlane } from '../embed/bitplane-io.ts';
import type { PixelBuffer } from '../types.ts';

/**
 * M4 · Spectral Fringe decoder (§5.1, §7.5): reads bit-plane 2 directly from the shifted image.
 */
export function decodeFringe(
  stego: PixelBuffer,
  key: string
): { text: string; byteLength: number } {
  const cursor = createKeyedSlotCursor(stego.width, stego.height, key);
  return readWirePayloadFromPlane(stego.data, cursor, 2, key);
}
