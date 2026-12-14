import {
  SEED_NS_ORDER,
  SPARSE_ORDER_PIXEL_THRESHOLD,
  VG2_SALT_PIXELS,
  VG2_SALT_SCATTER_SEED
} from '../constants.ts';
import { createChaCha20FloatStream } from '../crypto/chacha20.ts';
import { fnv1a32, mulberry32 } from '../prng.ts';

/**
 * Channel permutation cursor interface shared by VG v1 (mulberry32),
 * VG v2 (RFC 8439 ChaCha20), and M3 Edge Camo (Sobel bucket ranking).
 */
export interface ChannelSlotCursor {
  readonly totalSlots: number;
  nextSlot(): number;
}

/**
 * Forward Fisher-Yates cursor over pixel indices [0, W*H) driven by an arbitrary
 * deterministic [0, 1) float generator `rng`, optionally skipping excluded pixels
 * (used in VG v2 so payload slots never collide with the 43 scattered salt pixels).
 *
 * Normative shuffle direction (§7.2, pinned explicitly):
 *   for i = 0 .. N-1:
 *     j = i + floor(rng() * (N - i))
 *     swap(a[i], a[j])
 *     emit a[i] (if not excluded) -> [px*4+0, px*4+1, px*4+2]
 */
function createForwardFisherYatesCursor(
  pixelCount: number,
  rng: () => number,
  expectedSlots?: number,
  excludePixels?: ReadonlySet<number>
): ChannelSlotCursor {
  const excludedCount = excludePixels ? excludePixels.size : 0;
  const totalSlots = Math.max(0, (pixelCount - excludedCount) * 3);
  const expectedPixels =
    expectedSlots !== undefined ? Math.ceil(expectedSlots / 3) + excludedCount : 0;

  const useDense =
    pixelCount > 0 &&
    pixelCount <= SPARSE_ORDER_PIXEL_THRESHOLD &&
    expectedPixels >= pixelCount >>> 4;

  let pixelStep = 0;
  let channelInPixel = 3;
  let currentPixelBase = 0;

  if (useDense) {
    const perm = new Uint32Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      perm[i] = i;
    }

    return {
      totalSlots,
      nextSlot(): number {
        while (channelInPixel === 3) {
          if (pixelStep >= pixelCount) {
            return -1;
          }
          const remaining = pixelCount - pixelStep;
          const j = pixelStep + Math.floor(rng() * remaining);
          const chosen = perm[j];
          perm[j] = perm[pixelStep];
          perm[pixelStep] = chosen;
          pixelStep++;
          if (excludePixels && excludePixels.has(chosen)) {
            continue;
          }
          currentPixelBase = chosen * 4;
          channelInPixel = 0;
        }
        const offset = currentPixelBase + channelInPixel;
        channelInPixel++;
        return offset;
      }
    };
  }

  const swaps = new Map<number, number>();

  return {
    totalSlots,
    nextSlot(): number {
      while (channelInPixel === 3) {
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
        swaps.delete(pixelStep);
        pixelStep++;
        if (excludePixels && excludePixels.has(valJ)) {
          continue;
        }
        currentPixelBase = valJ * 4;
        channelInPixel = 0;
      }
      const offset = currentPixelBase + channelInPixel;
      channelInPixel++;
      return offset;
    }
  };
}

/**
 * VG v1 legacy keyed channel permutation (FNV-1a-32 -> mulberry32 forward Fisher-Yates).
 */
export function createKeyedSlotCursor(
  width: number,
  height: number,
  key: string,
  expectedSlots?: number
): ChannelSlotCursor {
  const pixelCount = width * height;
  const rng = mulberry32(fnv1a32(SEED_NS_ORDER + key));
  return createForwardFisherYatesCursor(pixelCount, rng, expectedSlots);
}

/**
 * VG v2 public salt scatter cursor (43 uniformly scattered pixels carrying the 16-byte CSPRNG salt).
 * Returns both the slot cursor and the Set of reserved pixel indices so payload ordering never collides.
 */
export function createVg2SaltPlacement(
  width: number,
  height: number
): { cursor: ChannelSlotCursor; saltPixels: Set<number> } {
  const pixelCount = width * height;
  const rng = mulberry32(fnv1a32(VG2_SALT_SCATTER_SEED));
  const swaps = new Map<number, number>();
  const saltPixelList: number[] = [];
  const saltPixels = new Set<number>();

  const count = Math.min(VG2_SALT_PIXELS, pixelCount);
  for (let i = 0; i < count; i++) {
    const remaining = pixelCount - i;
    const j = i + Math.floor(rng() * remaining);
    const valJ = swaps.get(j) ?? j;
    const valI = swaps.get(i) ?? i;
    if (j !== i) {
      swaps.set(j, valI);
    }
    swaps.delete(i);
    saltPixelList.push(valJ);
    saltPixels.add(valJ);
  }

  let idx = 0;
  let ch = 3;
  let base = 0;

  const cursor: ChannelSlotCursor = {
    totalSlots: count * 3,
    nextSlot(): number {
      if (ch === 3) {
        if (idx >= saltPixelList.length) return -1;
        base = saltPixelList[idx++] * 4;
        ch = 0;
      }
      return base + ch++;
    }
  };

  return { cursor, saltPixels };
}

/**
 * VG v2 cryptographic 256-bit ChaCha20 keyed channel permutation over all pixels
 * not reserved for the 16-byte salt.
 */
export function createChaCha20SlotCursor(
  width: number,
  height: number,
  orderKey: Uint8Array,
  orderNonce: Uint8Array,
  excludePixels: ReadonlySet<number>,
  expectedSlots?: number
): ChannelSlotCursor {
  const pixelCount = width * height;
  const rng = createChaCha20FloatStream(orderKey, orderNonce, 1);
  return createForwardFisherYatesCursor(pixelCount, rng, expectedSlots, excludePixels);
}

/**
 * Helper to collect the first `count` VG v1 keyed channel offsets into a Uint32Array.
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
