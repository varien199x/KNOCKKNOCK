import { mulberry32 } from '../../src/core/prng.ts';
import type { PixelBuffer } from '../../src/core/types.ts';
import { transcodeJpegIndependent } from './transport.ts';

export type CorpusClass =
  | 'photo-natural'
  | 'low-light'
  | 'flat-smooth'
  | 'random-noise'
  | 'screenshot-ui'
  | 'text-lineart'
  | 'pre-jpeg'
  | 'alpha-grayscale'
  | 'high-texture'
  | 'unusual-aspect';

export const ALL_CORPUS_CLASSES: readonly CorpusClass[] = [
  'photo-natural',
  'low-light',
  'flat-smooth',
  'random-noise',
  'screenshot-ui',
  'text-lineart',
  'pre-jpeg',
  'alpha-grayscale',
  'high-texture',
  'unusual-aspect'
] as const;

export interface CorpusItem {
  id: string;
  contentClass: CorpusClass;
  buffer: PixelBuffer;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Builds realistic diverse multi-class covers matching all 10 V3-DEEPWATER §7 classes
 * (for deterministic fast CI slicing; external real-photo datasets can also be plugged in).
 */
export async function generateCorpusSample(
  contentClass: CorpusClass,
  seed: number,
  width = 384,
  height = 384
): Promise<CorpusItem> {
  const rng = mulberry32(seed >>> 0);
  let w = width;
  let h = height;
  if (contentClass === 'unusual-aspect') {
    w = seed % 2 === 0 ? 517 : 235;
    h = seed % 2 === 0 ? 229 : 541;
  }

  const data = new Uint8ClampedArray(w * h * 4);
  const ph1 = rng() * 6.28;
  const ph2 = rng() * 6.28;

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / Math.max(1, w - 1);
      const off = (y * w + x) * 4;
      let r = 128;
      let g = 128;
      let b = 128;
      let a = 255;

      switch (contentClass) {
        case 'photo-natural':
        case 'pre-jpeg': {
          const grain = (rng() - 0.5) * 14;
          const sky = 1 - ny;
          r = 65 + 110 * sky + 42 * Math.sin(nx * 5 + ph1) + 18 * Math.cos(ny * 13 + nx * 7) + grain;
          g = 75 + 95 * sky + 36 * Math.cos(ny * 4 + ph2) + 20 * Math.sin(nx * 11 - ny * 5) + grain;
          b = 90 + 100 * sky + 30 * Math.sin((nx + ny) * 6 + ph1) + grain;
          if (Math.hypot(nx - 0.5, ny - 0.55) < 0.28) {
            r = 220 - r * 0.4 + grain * 1.5;
            g = 110 + 45 * Math.sin(nx * 24) + grain;
          }
          break;
        }
        case 'low-light': {
          const isoNoise = (rng() - 0.5) * 28;
          r = 24 + 28 * Math.sin(nx * 4 + ph1) + isoNoise;
          g = 26 + 24 * Math.cos(ny * 3 + ph2) + isoNoise;
          b = 34 + 30 * Math.sin((nx - ny) * 5) + isoNoise;
          break;
        }
        case 'flat-smooth': {
          r = 120 + 18 * nx + 10 * ny;
          g = 132 + 12 * nx + 14 * ny;
          b = 148 + 10 * ny;
          break;
        }
        case 'random-noise': {
          r = rng() * 255;
          g = rng() * 255;
          b = rng() * 255;
          break;
        }
        case 'screenshot-ui': {
          // Crisp UI dark/light panels, borders, cards
          const isHeader = y < 44;
          const isSidebar = x < 92;
          const isCard = x > 110 && x < w - 24 && y > 68 && y < h - 32;
          if (isHeader) {
            r = 22; g = 27; b = 34;
          } else if (isSidebar) {
            r = 30; g = 36; b = 46;
          } else if (isCard && ((y - 68) % 64 < 50)) {
            r = 244; g = 246; b = 250;
          } else {
            r = 228; g = 232; b = 238;
          }
          break;
        }
        case 'text-lineart': {
          // High-contrast monochrome text-like glyph strokes on paper
          const line = y % 20;
          const col = x % 14;
          const ink = line >= 4 && line <= 14 && (col === 2 || col === 8 || (line === 9 && col < 9)) && (Math.floor(x / 14) + Math.floor(y / 20)) % 3 !== 0;
          r = ink ? 18 : 246;
          g = ink ? 18 : 245;
          b = ink ? 20 : 242;
          break;
        }
        case 'alpha-grayscale': {
          const lum = 80 + 100 * Math.sin(nx * 6 + ph1) * Math.cos(ny * 6 + ph2) + (rng() - 0.5) * 10;
          r = lum; g = lum; b = lum;
          a = x < w / 4 ? 128 : 255;
          break;
        }
        case 'high-texture': {
          const tex =
            40 * Math.sin(x * 0.9 + y * 0.4) +
            35 * Math.cos(x * 0.35 - y * 0.85) +
            (rng() - 0.5) * 45;
          r = 128 + tex;
          g = 122 + tex * 0.9;
          b = 115 + tex * 0.8;
          break;
        }
        case 'unusual-aspect': {
          const gVal = (rng() - 0.5) * 16;
          r = 70 + 110 * nx + 35 * Math.sin(ny * 9 + ph1) + gVal;
          g = 80 + 95 * ny + 30 * Math.cos(nx * 8 + ph2) + gVal;
          b = 110 + 70 * (1 - nx) + gVal;
          break;
        }
      }

      data[off] = clampByte(r);
      data[off + 1] = clampByte(g);
      data[off + 2] = clampByte(b);
      data[off + 3] = a;
    }
  }

  let buffer: PixelBuffer = { width: w, height: h, data };
  if (contentClass === 'pre-jpeg') {
    buffer = await transcodeJpegIndependent(buffer, 75, 'mozjpeg');
  }

  return {
    id: `${contentClass}-${seed}`,
    contentClass,
    buffer
  };
}
