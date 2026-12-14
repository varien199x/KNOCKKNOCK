import type { PixelBuffer } from '../types.ts';

export interface ChiSquareScanResult {
  chiSquare: number;
  degreesOfFreedom: number;
  pValue: number;
  classification: 'natural' | 'embedded';
}

/**
 * Regularized upper incomplete gamma Q(a, x) for chi-square p-value computation.
 * Uses series expansion for x < a + 1 and Lentz's continued fraction for x >= a + 1.
 */
function logGamma(z: number): number {
  const coeffs = [
    76.18009172947146,
    -86.50532032941678,
    24.01409824083091,
    -1.231739572450155,
    0.1208650973866179e-2,
    -0.5395239384953e-5
  ];
  const x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < coeffs.length; j++) {
    ser += coeffs[j] / ++y;
  }
  return -tmp + Math.log((2.5066282746310007 * ser) / x);
}

function upperIncompleteGammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (a <= 0) return 0;
  const gln = logGamma(a);
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-7) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.max(0, Math.min(1, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-7) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h));
}

/**
 * Westfeld & Pfitzmann Pairs-of-Values (PoV) Chi-Square Plane-0 LSB Steganalysis Test.
 * Measures whether adjacent pairs (2k, 2k+1) exhibit unnatural parity equalization
 * caused by uniform-entropy bit-0 embedding (GATE-C).
 */
export function runPlane0ChiSquareTest(image: PixelBuffer): ChiSquareScanResult {
  const hist = new Uint32Array(256);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    hist[data[i]]++;
    hist[data[i + 1]]++;
    hist[data[i + 2]]++;
  }

  let chiSquare = 0;
  let dof = 0;
  for (let k = 0; k < 128; k++) {
    const cEven = hist[2 * k];
    const cOdd = hist[2 * k + 1];
    const expected = (cEven + cOdd) / 2;
    if (expected >= 5) {
      const diff = cEven - expected;
      chiSquare += (2 * diff * diff) / expected;
      dof++;
    }
  }

  // Each independent PoV pair (2k, 2k+1) with fixed pair sum contributes 1 df.
  const effectiveDof = Math.max(1, dof);
  const pValue = upperIncompleteGammaQ(effectiveDof / 2, chiSquare / 2);

  // Under H0 (uniform bit-0 embedding), p ~ Uniform(0,1); standard alpha = 0.01
  // classifies p >= 0.01 as embedded (~99% sensitivity), while natural images have p << 0.01.
  return {
    chiSquare,
    degreesOfFreedom: effectiveDof,
    pValue,
    classification: pValue >= 0.01 ? 'embedded' : 'natural'
  };
}
