import type { PixelBuffer } from '../types.ts';

/**
 * Normative Double Exposure guest normalization (§7.6):
 *  - If guest exceeds host on either axis, center-crop that axis to host size first.
 *  - Nearest-neighbor sample the cropped region to host (targetW x targetH).
 *  - Deterministic integer math, alpha forced to 255.
 */
export function resampleGuestToHost(
  guest: PixelBuffer,
  targetW: number,
  targetH: number
): PixelBuffer {
  const cropW = Math.min(guest.width, targetW);
  const cropH = Math.min(guest.height, targetH);
  const cropX = Math.floor((guest.width - cropW) / 2);
  const cropY = Math.floor((guest.height - cropH) / 2);

  const out = new Uint8ClampedArray(targetW * targetH * 4);
  const src = guest.data;
  const srcW = guest.width;

  for (let y = 0; y < targetH; y++) {
    const sy = cropY + Math.floor((y * cropH) / targetH);
    const srcRow = sy * srcW;
    const dstRow = y * targetW;
    for (let x = 0; x < targetW; x++) {
      const sx = cropX + Math.floor((x * cropW) / targetW);
      const sOff = (srcRow + sx) * 4;
      const dOff = (dstRow + x) * 4;
      out[dOff] = src[sOff];
      out[dOff + 1] = src[sOff + 1];
      out[dOff + 2] = src[sOff + 2];
      out[dOff + 3] = 255;
    }
  }

  return { width: targetW, height: targetH, data: out };
}
