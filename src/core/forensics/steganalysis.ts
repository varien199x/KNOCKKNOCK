import { dct8x8, rgbaToLuma } from '../deepwater/dct.ts';
import type { PixelBuffer } from '../types.ts';
import { runPlane0ChiSquareTest } from './chisquare.ts';

/**
 * Generalized bit-plane Pairs-of-Values (PoV) chi-square statistic for ANY plane p ∈ {0, 1, 2}.
 * Eliminates the plane-0-only blind spot on M4 Spectral Fringe (V3-DEEPWATER §10).
 */
export function runPlaneChiSquareScore(image: PixelBuffer, plane: 0 | 1 | 2): number {
  if (plane === 0) {
    return runPlane0ChiSquareTest(image).pValue;
  }
  // Group values that differ solely in bit `plane` (mask = 1 << plane)
  const hist = new Uint32Array(256);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    hist[data[i]]++;
    hist[data[i + 1]]++;
    hist[data[i + 2]]++;
  }
  const bitMask = 1 << plane;
  let chiSq = 0;
  let dof = 0;
  for (let v = 0; v < 256; v++) {
    if ((v & bitMask) !== 0) continue;
    const c0 = hist[v];
    const c1 = hist[v | bitMask];
    const expected = (c0 + c1) / 2;
    if (expected >= 5) {
      const d = c0 - expected;
      chiSq += (2 * d * d) / expected;
      dof++;
    }
  }
  if (dof === 0) return 0;
  // Return normalized score in (0, 1] where closer to 1 indicates uniform plane-p parity
  const reduced = chiSq / dof;
  return Math.exp(-0.5 * Math.max(0, reduced - 1));
}

/**
 * Spatial RS-style smoothness asymmetry metric (Fridrich et al. 2001):
 * Compares Regular/Singular group ratios under positive (+1) vs negative (-1) LSB flipping.
 * Higher absolute asymmetry indicates spatial LSB disruption.
 */
export function computeRsAsymmetry(image: PixelBuffer): number {
  const { width, height, data } = image;
  const flipPos = (v: number): number => (v & 1 ? v - 1 : v + 1);
  const flipNeg = (v: number): number =>
    v === 0 ? 1 : v === 255 ? 254 : v & 1 ? v + 1 : v - 1;

  let rm = 0;
  let sm = 0;
  let rNeg = 0;
  let sNeg = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x + 3 < width; x += 4) {
      const base = (y * width + x) * 4;
      // Red channel 4-pixel group, mask M = [0, 1, 1, 0]
      const g0 = data[base];
      const g1 = data[base + 4];
      const g2 = data[base + 8];
      const g3 = data[base + 12];

      const fOrig = Math.abs(g1 - g0) + Math.abs(g2 - g1) + Math.abs(g3 - g2);
      const p1 = flipPos(g1);
      const p2 = flipPos(g2);
      const fPos = Math.abs(p1 - g0) + Math.abs(p2 - p1) + Math.abs(g3 - p2);

      const n1 = flipNeg(g1);
      const n2 = flipNeg(g2);
      const fNeg = Math.abs(n1 - g0) + Math.abs(n2 - n1) + Math.abs(g3 - n2);

      if (fPos > fOrig) rm++;
      else if (fPos < fOrig) sm++;

      if (fNeg > fOrig) rNeg++;
      else if (fNeg < fOrig) sNeg++;
    }
  }

  const total = Math.max(1, rm + sm + rNeg + sNeg);
  // Natural images satisfy R_M ≈ R_{-M} and S_M ≈ S_{-M}; LSB embedding breaks symmetry
  return (Math.abs(rm - rNeg) + Math.abs(sm - sNeg)) / total;
}

/**
 * M7 Deepwater DCT AC STDM periodicity detector:
 * Measures mean closeness of the 4 STDM differential projections to integer multiples of `delta`.
 * Natural images yield ~0.50; heavily embedded M7 images yield > 0.55..0.95.
 */
export function computeM7DctPeriodicity(image: PixelBuffer, delta = 14): number {
  const { width, height, data } = image;
  const bx = Math.floor(width / 8);
  const by = Math.floor(height / 8);
  if (bx === 0 || by === 0) return 0.5;

  const yPlane = rgbaToLuma(data, width, height);
  const pairs: readonly [number, number][] = [
    [1, 8],
    [2, 16],
    [9, 17],
    [10, 3]
  ];
  const invSqrt2 = 1 / Math.SQRT2;
  const spatial = new Float64Array(64);
  const coeffs = new Float64Array(64);
  const scratch = new Float64Array(64);

  let sumCloseness = 0;
  let count = 0;
  const step = Math.max(1, Math.floor((bx * by) / 512));

  for (let b = 0; b < bx * by; b += step) {
    const x0 = (b % bx) * 8;
    const y0 = Math.floor(b / bx) * 8;
    for (let r = 0; r < 8; r++) {
      const rowOff = (y0 + r) * width + x0;
      const sOff = r * 8;
      for (let c = 0; c < 8; c++) spatial[sOff + c] = yPlane[rowOff + c] - 128;
    }
    dct8x8(spatial, coeffs, scratch);
    for (const [ia, ib] of pairs) {
      const proj = (coeffs[ia] - coeffs[ib]) * invSqrt2;
      const frac = Math.abs(proj / delta - Math.round(proj / delta));
      sumCloseness += 1 - 2 * frac;
      count++;
    }
  }
  return count === 0 ? 0.5 : sumCloseness / count;
}

/**
 * Computes exact Mann-Whitney / trapezoidal ROC AUC from cover (negative) and stego (positive) scores.
 */
export function computeRocAuc(coverScores: number[], stegoScores: number[]): number {
  if (coverScores.length === 0 || stegoScores.length === 0) return 0.5;
  let wins = 0;
  let ties = 0;
  for (const s of stegoScores) {
    for (const c of coverScores) {
      if (s > c) wins++;
      else if (s === c) ties++;
    }
  }
  return (wins + 0.5 * ties) / (coverScores.length * stegoScores.length);
}
