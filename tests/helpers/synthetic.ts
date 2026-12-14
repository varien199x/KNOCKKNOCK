import { mulberry32 } from '../../src/core/prng.ts';
import type { PixelBuffer } from '../../src/core/types.ts';

/**
 * Generates a realistic photographic-like synthetic cover image with smooth multi-harmonic
 * gradients, organic illumination slopes, sharp object boundaries, and realistic PoV histograms.
 */
export function makeNaturalCover(width: number, height: number, seed: number): PixelBuffer {
  const rng = mulberry32(seed >>> 0);
  const data = new Uint8ClampedArray(width * height * 4);

  const fx1 = 1 + rng() * 3.5;
  const fy1 = 1 + rng() * 3.5;
  const fx2 = 2 + rng() * 6;
  const fy2 = 2 + rng() * 6;
  const phaseR = rng() * Math.PI * 2;
  const phaseG = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const biasR = 40 + rng() * 140;
  const biasG = 40 + rng() * 140;
  const biasB = 40 + rng() * 140;
  const boxX = Math.floor(width * (0.2 + rng() * 0.4));
  const boxY = Math.floor(height * (0.2 + rng() * 0.4));
  const boxW = Math.max(4, Math.floor(width * (0.15 + rng() * 0.25)));
  const boxH = Math.max(4, Math.floor(height * (0.15 + rng() * 0.25)));
  // Natural camera exposure bias (slight quantization/gamma curve ensures non-50/50 PoV pairs)
  const gamma = 0.72 + rng() * 0.56;

  for (let y = 0; y < height; y++) {
    const ny = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const nx = x / Math.max(1, width - 1);
      const off = (y * width + x) * 4;

      let r =
        biasR +
        55 * Math.sin(nx * fx1 + phaseR) +
        30 * Math.cos(ny * fy1 + nx * fx2);
      let g =
        biasG +
        55 * Math.cos(ny * fy2 + phaseG) +
        28 * Math.sin(nx * fx1 - ny * fy1);
      let b =
        biasB +
        50 * Math.sin((nx + ny) * fx1 + phaseB) +
        25 * Math.cos(nx * fx2);

      if (x >= boxX && x < boxX + boxW && y >= boxY && y < boxY + boxH) {
        r = 255 - r * 0.6;
        g = g * 0.7 + 40;
        b = b * 0.8 + 30;
      }

      // Apply gamma transfer curve (typical sRGB ISP output creates natural histogram structure)
      const nr = Math.pow(Math.max(0, Math.min(255, r)) / 255, gamma) * 255;
      const ng = Math.pow(Math.max(0, Math.min(255, g)) / 255, gamma) * 255;
      const nb = Math.pow(Math.max(0, Math.min(255, b)) / 255, gamma) * 255;

      data[off] = Math.round(nr);
      data[off + 1] = Math.round(ng);
      data[off + 2] = Math.round(nb);
      data[off + 3] = 255;
    }
  }

  return { width, height, data };
}

/**
 * Generates a uniform random pixel buffer (stress test for edge cases and fuzzing).
 */
export function makeRandomCover(width: number, height: number, seed: number): PixelBuffer {
  const rng = mulberry32(seed >>> 0);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.floor(rng() * 256);
    data[i + 1] = Math.floor(rng() * 256);
    data[i + 2] = Math.floor(rng() * 256);
    data[i + 3] = 255;
  }
  return { width, height, data };
}
