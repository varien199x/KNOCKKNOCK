import { EDGE_BUCKET_WIDTH } from '../constants.ts';
import type { ChannelSlotCursor } from '../codec/order.ts';

/**
 * Computes quantized Sobel gradient pixel ranking for M3 (Edge Camo) (§5.1, §7.4, §7.7).
 *
 * Invariance & Determinism Guarantee (GATE-D):
 *  1. Masks off bit 0 (& 0xFE) on R, G, B before computing integer luminance:
 *       Y = (77 * (R & 0xFE) + 150 * (G & 0xFE) + 29 * (B & 0xFE)) >> 8
 *     Because M3 embeds strictly into bit 0, Y(x, y) is bit-identical on cover and stego.
 *  2. Computes integer 3x3 Sobel L1 gradient magnitude |Gx| + |Gy| (range 0..2040).
 *  3. Quantizes gradient magnitude into buckets of width EDGE_BUCKET_WIDTH (= 8):
 *       bucket = Math.min(255, mag >>> 3)
 *  4. Sorts pixels in descending bucket order via O(W*H) counting sort with
 *     deterministic ascending pixel-index tie-breaking.
 *
 * Result: 100% rank stability across cover -> stego on every possible image,
 * with zero floating-point variance across CPUs/browsers.
 */
export function rankPixelsBySobelBuckets(
  data: Uint8ClampedArray,
  width: number,
  height: number
): Uint32Array {
  const pixelCount = width * height;
  if (pixelCount === 0) {
    return new Uint32Array(0);
  }

  // Step 1: Integer luminance from bit-0-masked sRGB channels
  const lum = new Uint8Array(pixelCount);
  for (let p = 0, off = 0; p < pixelCount; p++, off += 4) {
    const r = data[off] & 0xfe;
    const g = data[off + 1] & 0xfe;
    const b = data[off + 2] & 0xfe;
    lum[p] = (77 * r + 150 * g + 29 * b) >>> 8;
  }

  // Step 2: Integer Sobel L1 gradient magnitude + bucket quantization (width >= 8)
  const bucketCount = Math.floor(2040 / EDGE_BUCKET_WIDTH) + 1; // 256 buckets
  const buckets = new Uint8Array(pixelCount);
  const counts = new Uint32Array(bucketCount);
  const maxX = width - 1;
  const maxY = height - 1;

  for (let y = 0; y < height; y++) {
    const ym1 = y > 0 ? y - 1 : 0;
    const yp1 = y < maxY ? y + 1 : maxY;
    const rowTop = ym1 * width;
    const rowMid = y * width;
    const rowBot = yp1 * width;

    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < maxX ? x + 1 : maxX;

      const tl = lum[rowTop + xm1];
      const tc = lum[rowTop + x];
      const tr = lum[rowTop + xp1];
      const ml = lum[rowMid + xm1];
      const mr = lum[rowMid + xp1];
      const bl = lum[rowBot + xm1];
      const bc = lum[rowBot + x];
      const br = lum[rowBot + xp1];

      const gx = -tl + tr - (ml << 1) + (mr << 1) - bl + br;
      const gy = -tl - (tc << 1) - tr + bl + (bc << 1) + br;
      const mag = (gx < 0 ? -gx : gx) + (gy < 0 ? -gy : gy);
      const bIdx = Math.min(bucketCount - 1, Math.floor(mag / EDGE_BUCKET_WIDTH));

      const pIdx = rowMid + x;
      buckets[pIdx] = bIdx;
      counts[bIdx]++;
    }
  }

  // Step 3: Descending counting sort into ranked pixel indices
  const offsets = new Uint32Array(bucketCount);
  let running = 0;
  for (let b = bucketCount - 1; b >= 0; b--) {
    offsets[b] = running;
    running += counts[b];
  }

  const ranked = new Uint32Array(pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    const bIdx = buckets[p];
    ranked[offsets[bIdx]++] = p;
  }

  return ranked;
}

/**
 * Wraps a descending-Sobel ranked pixel list into a ChannelSlotCursor
 * yielding interleaved [px*4+0, px*4+1, px*4+2] offsets.
 */
export function createEdgeSlotCursor(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ChannelSlotCursor {
  const ranked = rankPixelsBySobelBuckets(data, width, height);
  const pixelCount = ranked.length;
  const totalSlots = pixelCount * 3;
  let pixelStep = 0;
  let channelInPixel = 3;
  let currentPixelBase = 0;

  return {
    totalSlots,
    nextSlot(): number {
      if (channelInPixel === 3) {
        if (pixelStep >= pixelCount) {
          return -1;
        }
        currentPixelBase = ranked[pixelStep] * 4;
        pixelStep++;
        channelInPixel = 0;
      }
      const offset = currentPixelBase + channelInPixel;
      channelInPixel++;
      return offset;
    }
  };
}
