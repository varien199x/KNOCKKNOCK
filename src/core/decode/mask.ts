import type { PixelBuffer } from '../types.ts';

/**
 * M6 · Double Exposure decoder (§5.1, §7.6):
 * Extracts bits 1..0 from every RGB channel and stretches 0..192 -> 0..255:
 *   buried_c := round(((host_c & 3) << 6) * 255 / 192)
 */
export function decodeMask(stego: PixelBuffer): PixelBuffer {
  const { width, height, data } = stego;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = Math.round((((data[i] & 3) << 6) * 255) / 192);
    out[i + 1] = Math.round((((data[i + 1] & 3) << 6) * 255) / 192);
    out[i + 2] = Math.round((((data[i + 2] & 3) << 6) * 255) / 192);
    out[i + 3] = 255;
  }
  return { width, height, data: out };
}
