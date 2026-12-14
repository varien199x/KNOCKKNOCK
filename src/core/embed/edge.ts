import { EDGE_TOP_FRACTION } from '../constants.ts';
import { encodeUtf8, packWirePayload } from '../codec/header.ts';
import { createEdgeSlotCursor } from '../edges/sobel.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import type { PixelBuffer } from '../types.ts';
import { writeWireBitsToPlane } from './bitplane-io.ts';

/**
 * M3 · Edge Camo (§5.1, §7.4):
 * Computes quantized Sobel gradient buckets (width = 8) on bit-0-masked integer luminance,
 * ranks all pixels descending, and consumes interleaved R,G,B slots in ranked order on bit 0.
 * Payloads <= 35% of total slots stay strictly inside the top-35% edge pixels, leaving flat regions untouched.
 */
export function embedEdge(
  cover: PixelBuffer,
  message: string,
  key: string
): {
  output: PixelBuffer;
  payloadBytes: number;
  usedBits: number;
  edgePurityTop35: boolean;
} {
  const { width, height } = cover;
  const capacityBits = width * height * 3;
  const plainBytes = encodeUtf8(message);
  const wire = packWirePayload(plainBytes, key, capacityBits);
  const totalBits = wire.length * 8;

  const normalized = flattenOpaqueRgba(cover);
  const cursor = createEdgeSlotCursor(normalized.data, width, height);
  writeWireBitsToPlane(normalized.data, wire, cursor, 0);

  return {
    output: normalized,
    payloadBytes: plainBytes.length,
    usedBits: totalBits,
    edgePurityTop35: totalBits <= Math.floor(EDGE_TOP_FRACTION * capacityBits)
  };
}
