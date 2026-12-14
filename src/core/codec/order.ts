import { SEED_NS_ORDER, SPARSE_ORDER_PIXEL_THRESHOLD } from '../constants.ts';
import { fnv1a32, mulberry32 } from '../prng.ts';

/**
 * Normative keyed channel permutation cursor (§7.2).
 *
 * Uses forward Fisher-Yates over pixel domain [0, W*H) seeded with
 * fnv1a32("ord:" + key) through mulberry32. Each permuted pixel px yields
 * 3 RGBA channel offsets [px*4 + 0, px*4 + 1, px*4 + 2] (alpha skipped).
 *
 * Performance & Memory (§8):
 *  - When total needed pixels is small or W*H > 4 MP, uses a lazy sparse Map
 *    so permutation cost is O(neededPixels) with zero giant Int32Array allocation.
 *  - When dense traversal is cheaper (neededPixels >= N/16 and N <= 4 MP),
 *    uses a flat Uint32Array(N).
 *  - Both paths draw the EXACT same mulberry32 sequence and perform the EXACT
 *    same forward Fisher-Yates swaps, producing bit-for-bit identical output.
 */
export interface ChannelSlotCursor {
  readonly totalSlots: number;
  nextSlot(): number;
}

export function createKeyedSlotCursor(
  width: number,
  height: number,
  key: string,
  expectedSlots?: number
): ChannelSlotCursor {
  const pixelCount = width * height;
  const totalSlots = pixelCount * 3;
  const seed = fnv1a32(SEED_NS_ORDER + key);
  const rng = mulberry32(seed);

  const expectedPixels =
    expectedSlots !== undefined ? Math.ceil(expectedSlots / 3) : 0;

  const useDense =
    pixelCount > 0 &&
    pixelCount <= SPARSE_ORDER_PIXEL_THRESHOLD &&
    expectedPixels >= pixelCount >>> 4;

  let pixelStep = 0;
  let channelInPixel = 3; // forces immediate fetch of pixel 0
  let currentPixelBase = 0;

  if (useDense) {
    const perm = new Uint32Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      perm[i] = i;
    }

    return {
      totalSlots,
      nextSlot(): number {
        if (channelInPixel === 3) {
          if (pixelStep >= pixelCount) {
            return -1;
          }
          const remaining = pixelCount - pixelStep;
          const j = pixelStep + Math.floor(rng() * remaining);
          const chosen = perm[j];
          perm[j] = perm[pixelStep];
          perm[pixelStep] = chosen;
          currentPixelBase = chosen * 4;
          pixelStep++;
          channelInPixel = 0;
        }
        const offset = currentPixelBase + channelInPixel;
        channelInPixel++;
        return offset;
      }
    };
  }

  // Sparse forward Fisher-Yates: exact mathematical identity with dense path.
  const swaps = new Map<number, number>();

  return {
    totalSlots,
    nextSlot(): number {
      if (channelInPixel === 3) {
        if (pixelStep >= pixelCount) {
          return -1;
        }
        const remaining = pixelCount - pixelStep;
        const j = pixelStep + Math.floor(rng() * remaining);
        const valJ = swaps.get(j) ?? j;
        const valI = swaps.get(pixelStep) ?? pixelStep;
        if (j !== pixelStep) {
          swaps.set(j, valI);
        }
        // pixelStep will never be read again, so delete any prior entry to keep Map bounded
        swaps.delete(pixelStep);
        currentPixelBase = valJ * 4;
        pixelStep++;
        channelInPixel = 0;
      }
      const offset = currentPixelBase + channelInPixel;
      channelInPixel++;
      return offset;
    }
  };
}

/**
 * Helper to collect the first `count` keyed channel offsets into a Uint32Array
 * (primarily used in tests and diagnostics).
 */
export function expandKeyedSlots(
  width: number,
  height: number,
  key: string,
  count: number
): Uint32Array {
  const cursor = createKeyedSlotCursor(width, height, key, count);
  const n = Math.min(count, cursor.totalSlots);
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = cursor.nextSlot();
  }
  return out;
}
