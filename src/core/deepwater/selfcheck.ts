import type { PixelBuffer } from '../types.ts';
import {
  dct8x8,
  idct8x8,
  jpegLumaQuantTable,
  rgbaToYCbCr,
  yCbCrToRgba
} from './dct.ts';

/**
 * Standard ISO/IEC 10918-1 Annex K Chrominance Q50 quantization matrix (row-major).
 */
const JPEG_CHROMA_Q50 = new Uint8Array([
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99
]);

function jpegChromaQuantTable(quality: number): Uint8Array {
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q;
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const val = Math.floor((JPEG_CHROMA_Q50[i] * scale + 50) / 100);
    out[i] = Math.max(1, Math.min(255, val));
  }
  return out;
}

/**
 * Quantizes an 8x8 plane in place using JPEG Annex K DCT quantization (with MCU edge replication).
 */
function quantizePlaneDct(
  plane: Float64Array,
  width: number,
  height: number,
  qTable: Uint8Array
): void {
  const bxCount = Math.ceil(width / 8);
  const byCount = Math.ceil(height / 8);
  const spatial = new Float64Array(64);
  const coeffs = new Float64Array(64);
  const scratch = new Float64Array(64);

  for (let by = 0; by < byCount; by++) {
    const y0 = by * 8;
    for (let bx = 0; bx < bxCount; bx++) {
      const x0 = bx * 8;

      for (let r = 0; r < 8; r++) {
        const sy = Math.min(height - 1, y0 + r);
        const rowOff = sy * width;
        const sOff = r * 8;
        for (let c = 0; c < 8; c++) {
          const sx = Math.min(width - 1, x0 + c);
          spatial[sOff + c] = plane[rowOff + sx] - 128;
        }
      }

      dct8x8(spatial, coeffs, scratch);
      for (let i = 0; i < 64; i++) {
        const q = qTable[i];
        coeffs[i] = Math.round(coeffs[i] / q) * q;
      }
      idct8x8(coeffs, spatial, scratch);

      for (let r = 0; r < 8; r++) {
        const dy = y0 + r;
        if (dy >= height) break;
        const rowOff = dy * width;
        const sOff = r * 8;
        for (let c = 0; c < 8; c++) {
          const dx = x0 + c;
          if (dx >= width) break;
          const v = spatial[sOff + c] + 128;
          plane[rowOff + dx] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
  }
}

/**
 * Downsamples a chroma plane 2x2 (4:2:0), applies JPEG DCT quantization on the subsampled
 * blocks, and upsamples back to full resolution.
 */
function simulateChroma420(
  plane: Float64Array,
  width: number,
  height: number,
  qTable: Uint8Array
): void {
  const cw = Math.ceil(width / 2);
  const ch = Math.ceil(height / 2);
  const sub = new Float64Array(cw * ch);

  for (let cy = 0; cy < ch; cy++) {
    const y0 = cy * 2;
    const y1 = Math.min(height - 1, y0 + 1);
    for (let cx = 0; cx < cw; cx++) {
      const x0 = cx * 2;
      const x1 = Math.min(width - 1, x0 + 1);
      sub[cy * cw + cx] =
        0.25 *
        (plane[y0 * width + x0] +
          plane[y0 * width + x1] +
          plane[y1 * width + x0] +
          plane[y1 * width + x1]);
    }
  }

  quantizePlaneDct(sub, cw, ch, qTable);

  for (let y = 0; y < height; y++) {
    const cy = y >> 1;
    const rowOff = y * width;
    const cRowOff = cy * cw;
    for (let x = 0; x < width; x++) {
      plane[rowOff + x] = sub[cRowOff + (x >> 1)];
    }
  }
}

/**
 * Pure-TypeScript deterministic ISO/IEC 10918-1 JPEG 4:2:0 loss simulator used for
 * M7 Deepwater's closed-loop pre-export verification (V3-DEEPWATER §3.6).
 *
 * Models every lossy stage of baseline JPEG 4:2:0 (RGB->YCbCr, 4:2:0 chroma subsampling,
 * Annex K luma & chroma 8x8 DCT quantization/dequantization, and YCbCr->RGB clamping)
 * with zero Node Buffer or HTMLCanvasElement dependencies, so behavior is identical in
 * Web Workers across Chromium, Firefox, Safari, and Node.
 */
export function simulateJpegTransport(buffer: PixelBuffer, quality: number): PixelBuffer {
  const { width, height, data } = buffer;
  const planes = rgbaToYCbCr(data, width, height);
  const qLuma = jpegLumaQuantTable(quality);
  const qChroma = jpegChromaQuantTable(quality);

  quantizePlaneDct(planes.y, width, height, qLuma);
  simulateChroma420(planes.cb, width, height, qChroma);
  simulateChroma420(planes.cr, width, height, qChroma);

  return {
    width,
    height,
    data: yCbCrToRgba(planes)
  };
}
