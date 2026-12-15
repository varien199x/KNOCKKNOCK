/**
 * Pinned full-range BT.601 RGB <-> YCbCr conversion and orthonormal 8x8 2D DCT-II / IDCT
 * for M7 Deepwater (V3-DEEPWATER §3.1, docs/protocol-v3.md).
 *
 * Only luma (Y) is transformed and modified; Cb/Cr are preserved intact so JPEG 4:2:0
 * chroma subsampling does not directly corrupt embedded AC coefficients.
 */

const INV_SQRT_2 = 1 / Math.SQRT2;

// Precomputed orthonormal 1D DCT-II basis matrix C[k*8 + n] = alpha(k) * 0.5 * cos((2n+1) * k * pi / 16)
const DCT_BASIS = new Float64Array(64);
for (let k = 0; k < 8; k++) {
  const scale = k === 0 ? 0.5 * INV_SQRT_2 : 0.5;
  for (let n = 0; n < 8; n++) {
    DCT_BASIS[k * 8 + n] = scale * Math.cos(((2 * n + 1) * k * Math.PI) / 16);
  }
}

/**
 * Standard ISO/IEC 10918-1 Annex K Luminance Q50 quantization matrix (row-major).
 */
export const JPEG_LUMA_Q50 = new Uint8Array([
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99
]);

/**
 * Computes the standard IJG/MozJPEG luminance quantization table for quality in [1, 100].
 */
export function jpegLumaQuantTable(quality: number): Uint8Array {
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q;
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const val = Math.floor((JPEG_LUMA_Q50[i] * scale + 50) / 100);
    out[i] = Math.max(1, Math.min(255, val));
  }
  return out;
}

/**
 * Separable orthonormal 8x8 forward 2D DCT-II.
 * Input `spatial` (64 values, level-shifted y - 128) -> Output `coeffs` (64 values, row-major [v*8 + u]).
 */
export function dct8x8(
  spatial: Float64Array,
  outCoeffs?: Float64Array,
  scratch?: Float64Array
): Float64Array {
  const tmp = scratch ?? new Float64Array(64);
  const out = outCoeffs ?? new Float64Array(64);

  // Row 1D DCT
  for (let row = 0; row < 8; row++) {
    const rOff = row * 8;
    for (let u = 0; u < 8; u++) {
      const bOff = u * 8;
      let sum = 0;
      for (let x = 0; x < 8; x++) {
        sum += spatial[rOff + x] * DCT_BASIS[bOff + x];
      }
      tmp[rOff + u] = sum;
    }
  }

  // Column 1D DCT
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      const bOff = v * 8;
      let sum = 0;
      for (let y = 0; y < 8; y++) {
        sum += tmp[y * 8 + u] * DCT_BASIS[bOff + y];
      }
      out[v * 8 + u] = sum;
    }
  }

  return out;
}

/**
 * Separable orthonormal 8x8 inverse 2D DCT-II.
 * Exact inverse of dct8x8 (||idct8x8(dct8x8(x)) - x||_inf < 1e-11).
 */
export function idct8x8(
  coeffs: Float64Array,
  outSpatial?: Float64Array,
  scratch?: Float64Array
): Float64Array {
  const tmp = scratch ?? new Float64Array(64);
  const out = outSpatial ?? new Float64Array(64);

  // Column 1D IDCT
  for (let u = 0; u < 8; u++) {
    for (let y = 0; y < 8; y++) {
      let sum = 0;
      for (let v = 0; v < 8; v++) {
        sum += coeffs[v * 8 + u] * DCT_BASIS[v * 8 + y];
      }
      tmp[y * 8 + u] = sum;
    }
  }

  // Row 1D IDCT
  for (let y = 0; y < 8; y++) {
    const rOff = y * 8;
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let u = 0; u < 8; u++) {
        sum += tmp[rOff + u] * DCT_BASIS[u * 8 + x];
      }
      out[rOff + x] = sum;
    }
  }

  return out;
}

export interface YCbCrPlanes {
  width: number;
  height: number;
  y: Float64Array;
  cb: Float64Array;
  cr: Float64Array;
}

/**
 * Full-range BT.601 RGB -> YCbCr extraction (exact JFIF matrix).
 */
export function rgbaToYCbCr(data: Uint8ClampedArray, width: number, height: number): YCbCrPlanes {
  const n = width * height;
  const y = new Float64Array(n);
  const cb = new Float64Array(n);
  const cr = new Float64Array(n);

  for (let p = 0, off = 0; p < n; p++, off += 4) {
    const r = data[off];
    const g = data[off + 1];
    const b = data[off + 2];
    y[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    cb[p] = -0.168736 * r - 0.331264 * g + 0.5 * b + 128;
    cr[p] = 0.5 * r - 0.418688 * g - 0.081312 * b + 128;
  }

  return { width, height, y, cb, cr };
}

/**
 * Full-range BT.601 YCbCr -> opaque RGBA conversion (clamped [0, 255], alpha = 255).
 */
export function yCbCrToRgba(planes: YCbCrPlanes): Uint8ClampedArray {
  const { width, height, y, cb, cr } = planes;
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);

  for (let p = 0, off = 0; p < n; p++, off += 4) {
    const yv = y[p];
    const cbShift = cb[p] - 128;
    const crShift = cr[p] - 128;
    out[off] = Math.round(yv + 1.402 * crShift);
    out[off + 1] = Math.round(yv - 0.344136 * cbShift - 0.714136 * crShift);
    out[off + 2] = Math.round(yv + 1.772 * cbShift);
    out[off + 3] = 255;
  }

  return out;
}

/**
 * Extracts only the BT.601 luma plane (fast path for M7 decode).
 */
export function rgbaToLuma(data: Uint8ClampedArray, width: number, height: number): Float64Array {
  const n = width * height;
  const y = new Float64Array(n);
  for (let p = 0, off = 0; p < n; p++, off += 4) {
    y[p] = 0.299 * data[off] + 0.587 * data[off + 1] + 0.114 * data[off + 2];
  }
  return y;
}
