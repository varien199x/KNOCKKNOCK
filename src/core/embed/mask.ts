import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import { resampleGuestToHost } from '../imageops/resample.ts';
import { StegoError, type PixelBuffer } from '../types.ts';
import { STRINGS } from '../../strings.ts';

/**
 * M6 · Double Exposure (§5.1, §7.6):
 * Buries a second image at 2 bpp inside bits 1..0 of every RGB channel:
 *   host_c := (host_c & 0xFC) | (guest_c >> 6)
 */
export function embedMask(
  cover: PixelBuffer,
  guest?: PixelBuffer
): { output: PixelBuffer; guestWidth: number; guestHeight: number; usedBits: number } {
  if (!guest || guest.width <= 0 || guest.height <= 0) {
    throw new StegoError('MISSING_GUEST', STRINGS.inject.missingGuestError);
  }

  const hostNorm = flattenOpaqueRgba(cover);
  const guestNorm = flattenOpaqueRgba(guest);
  const sampledGuest = resampleGuestToHost(guestNorm, hostNorm.width, hostNorm.height);

  const hData = hostNorm.data;
  const gData = sampledGuest.data;
  const out = new Uint8ClampedArray(hData.length);

  for (let i = 0; i < hData.length; i += 4) {
    out[i] = (hData[i] & 0xfc) | (gData[i] >>> 6);
    out[i + 1] = (hData[i + 1] & 0xfc) | (gData[i + 1] >>> 6);
    out[i + 2] = (hData[i + 2] & 0xfc) | (gData[i + 2] >>> 6);
    out[i + 3] = 255;
  }

  return {
    output: { width: hostNorm.width, height: hostNorm.height, data: out },
    guestWidth: sampledGuest.width,
    guestHeight: sampledGuest.height,
    usedBits: hostNorm.width * hostNorm.height * 6
  };
}
