import type { PixelBuffer } from '../types.ts';

export interface ImageDeltaStats {
  psnr: number;
  maxChannelDelta: number;
  alteredPixels: number;
  totalPixels: number;
  alteredPercent: number;
  mse: number;
}

/**
 * Computes PSNR (dB, Infinity when identical), max channel delta, and % pixels altered
 * between original cover and embedded output (AC-04.2).
 */
export function computeDeltaStats(
  original: PixelBuffer,
  stego: PixelBuffer
): ImageDeltaStats {
  const a = original.data;
  const b = stego.data;
  const totalPixels = original.width * original.height;
  const totalChannels = totalPixels * 3;

  let sumSq = 0;
  let maxDelta = 0;
  let alteredPixels = 0;

  for (let i = 0; i < a.length; i += 4) {
    const dr = Math.abs(b[i] - a[i]);
    const dg = Math.abs(b[i + 1] - a[i + 1]);
    const db = Math.abs(b[i + 2] - a[i + 2]);
    if (dr !== 0 || dg !== 0 || db !== 0) {
      alteredPixels++;
      sumSq += dr * dr + dg * dg + db * db;
      if (dr > maxDelta) maxDelta = dr;
      if (dg > maxDelta) maxDelta = dg;
      if (db > maxDelta) maxDelta = db;
    }
  }

  const mse = totalChannels > 0 ? sumSq / totalChannels : 0;
  const psnr = mse === 0 ? Number.POSITIVE_INFINITY : 10 * Math.log10((255 * 255) / mse);
  const alteredPercent = totalPixels > 0 ? (alteredPixels / totalPixels) * 100 : 0;

  return {
    psnr,
    maxChannelDelta: maxDelta,
    alteredPixels,
    totalPixels,
    alteredPercent,
    mse
  };
}

/**
 * Computes mean SSIM over luminance using 8x8 non-overlapping blocks (Wang et al. 2004).
 * Used in GATE-B visual invisibility verification.
 */
export function computeSsim(a: PixelBuffer, b: PixelBuffer): number {
  const { width, height } = a;
  const blockSize = 8;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;

  const blocksX = Math.max(1, Math.floor(width / blockSize));
  const blocksY = Math.max(1, Math.floor(height / blockSize));

  let ssimSum = 0;
  let count = 0;

  for (let by = 0; by < blocksY; by++) {
    const y0 = by * blockSize;
    const y1 = Math.min(height, y0 + blockSize);
    for (let bx = 0; bx < blocksX; bx++) {
      const x0 = bx * blockSize;
      const x1 = Math.min(width, x0 + blockSize);
      const n = (y1 - y0) * (x1 - x0);
      if (n === 0) continue;

      let sumA = 0;
      let sumB = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const off = (y * width + x) * 4;
          const la = 0.299 * a.data[off] + 0.587 * a.data[off + 1] + 0.114 * a.data[off + 2];
          const lb = 0.299 * b.data[off] + 0.587 * b.data[off + 1] + 0.114 * b.data[off + 2];
          sumA += la;
          sumB += lb;
        }
      }
      const meanA = sumA / n;
      const meanB = sumB / n;

      let varA = 0;
      let varB = 0;
      let covAB = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const off = (y * width + x) * 4;
          const da =
            0.299 * a.data[off] + 0.587 * a.data[off + 1] + 0.114 * a.data[off + 2] - meanA;
          const db =
            0.299 * b.data[off] + 0.587 * b.data[off + 1] + 0.114 * b.data[off + 2] - meanB;
          varA += da * da;
          varB += db * db;
          covAB += da * db;
        }
      }
      varA /= n;
      varB /= n;
      covAB /= n;

      const num = (2 * meanA * meanB + c1) * (2 * covAB + c2);
      const den = (meanA * meanA + meanB * meanB + c1) * (varA + varB + c2);
      ssimSum += den === 0 ? 1 : num / den;
      count++;
    }
  }

  return count === 0 ? 1 : ssimSum / count;
}
