import { createEdgeSlotCursor } from '../edges/sobel.ts';
import { readWirePayloadFromPlane } from '../embed/bitplane-io.ts';
import type { PixelBuffer } from '../types.ts';

/**
 * M3 · Edge Camo decoder (§5.1, §7.4): recomputes quantized Sobel bucket ranking
 * directly from the stego image (no cover required) and extracts from bit-plane 0.
 */
export function decodeEdge(
  stego: PixelBuffer,
  key: string
): { text: string; byteLength: number } {
  const cursor = createEdgeSlotCursor(stego.data, stego.width, stego.height);
  return readWirePayloadFromPlane(stego.data, cursor, 0, key, true);
}
