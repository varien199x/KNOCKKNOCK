import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { embedStego } from '../src/core/embed/index.ts';
import { decodeStego } from '../src/core/decode/index.ts';
import { ATTACK_MODES, MODE_CATALOG, type AttackMode, type PixelBuffer } from '../src/core/types.ts';

const ROOT = resolve(import.meta.dirname, '..');
const FIXTURES_DIR = resolve(ROOT, 'fixtures');
const GOLDEN_DIR = resolve(ROOT, 'tests', 'golden');

export const GOLDEN_KEY = 'nightcity-2077';
export const GOLDEN_MSG = 'MEET AT SECTOR 7.';

/**
 * Generates a deterministic 512x512 rich photographic-like synthetic fixture (parrot.png)
 * combining smooth sky gradients, vibrant feathered arcs, sharp edge contours, and subtle microtexture.
 */
function buildParrotFixture(width = 512, height = 512): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const off = (y * width + x) * 4;

      // Smooth sky/canopy background
      let r = 28 + Math.round(40 * (1 - ny) + 18 * Math.sin(nx * 6.28318));
      let g = 74 + Math.round(82 * (1 - ny) + 22 * Math.cos(ny * 4.5));
      let b = 104 + Math.round(95 * (1 - ny));

      // Parrot silhouette & plumage arcs centered around (0.52, 0.54)
      const dx = nx - 0.52;
      const dy = ny - 0.54;
      const dist = Math.hypot(dx * 1.15, dy * 0.85);
      const angle = Math.atan2(dy, dx);

      if (dist < 0.34) {
        const featherWave = Math.sin(dist * 95 + angle * 6) * 18;
        if (dy < -0.04) {
          // Crimson head plumage
          r = 212 + Math.round(featherWave);
          g = 46 + Math.round(Math.abs(featherWave) * 0.7);
          b = 42 + Math.round(Math.cos(angle * 4) * 14);
        } else if (dx < 0.05) {
          // Gold wing band
          r = 232 + Math.round(featherWave * 0.6);
          g = 186 + Math.round(featherWave * 0.8);
          b = 34 + Math.round(Math.sin(nx * 40) * 12);
        } else {
          // Cobalt/emerald tail & wing feathers
          r = 26 + Math.round(Math.abs(featherWave) * 0.5);
          g = 152 + Math.round(featherWave);
          b = 204 + Math.round(Math.cos(dist * 70) * 20);
        }
      }

      // Sharp beak + eye detail for crisp high-gradient Sobel edges
      const eyeDist = Math.hypot(nx - 0.45, ny - 0.34);
      if (eyeDist < 0.042) {
        r = 242;
        g = 240;
        b = 232;
        if (eyeDist < 0.018) {
          r = 16;
          g = 18;
          b = 22;
        }
      }

      // Subtle deterministic diagonal perch bar
      if (Math.abs(ny - (0.78 + 0.08 * (nx - 0.5))) < 0.025) {
        r = 92 + ((x * 7 + y * 3) % 24);
        g = 62 + ((x * 5 + y * 2) % 16);
        b = 38 + ((x * 3) % 12);
      }

      data[off] = Math.max(0, Math.min(255, r));
      data[off + 1] = Math.max(0, Math.min(255, g));
      data[off + 2] = Math.max(0, Math.min(255, b));
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

/**
 * Generates a deterministic 256x256 geometric target pattern fixture (guest.png) for M6 Double Exposure.
 */
function buildGuestFixture(width = 256, height = 256): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const off = (y * width + x) * 4;
      const cx = x - width / 2;
      const cy = y - height / 2;
      const rDist = Math.hypot(cx, cy);
      const ring = Math.floor(rDist / 20) % 2 === 0;
      const cross = Math.abs(cx) < 6 || Math.abs(cy) < 6;
      data[off] = cross ? 245 : ring ? 220 : 24;
      data[off + 1] = cross ? 245 : ring ? 40 : 196;
      data[off + 2] = cross ? 245 : ring ? 70 : 160;
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

function writePng(path: string, buf: PixelBuffer): void {
  const png = new PNG({ width: buf.width, height: buf.height });
  Buffer.from(buf.data.buffer, buf.data.byteOffset, buf.data.byteLength).copy(png.data);
  const out = PNG.sync.write(png);
  writeFileSync(path, out);
}

function sha256(bytes: Uint8ClampedArray): string {
  return createHash('sha256')
    .update(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    .digest('hex');
}

function main(): void {
  mkdirSync(FIXTURES_DIR, { recursive: true });
  mkdirSync(GOLDEN_DIR, { recursive: true });

  const parrot = buildParrotFixture(512, 512);
  const guest = buildGuestFixture(256, 256);

  writePng(resolve(FIXTURES_DIR, 'parrot.png'), parrot);
  writePng(resolve(FIXTURES_DIR, 'guest.png'), guest);

  const hashes: Record<
    string,
    {
      mode: AttackMode;
      slider: number;
      sha256: string;
      psnr: number | 'Infinity';
      maxChannelDelta: number;
    }
  > = {};

  for (const mode of ATTACK_MODES) {
    const slider = MODE_CATALOG[mode].sliderDefault;
    const res = embedStego(parrot, {
      mode,
      key: GOLDEN_KEY,
      message: mode === 'mask' ? undefined : GOLDEN_MSG,
      slider,
      guest: mode === 'mask' ? guest : undefined
    });

    // Verify immediate decode before freezing golden hash
    const dec = decodeStego(res.output, mode, GOLDEN_KEY);
    if (mode !== 'mask') {
      if (dec.kind !== 'text' || dec.text !== GOLDEN_MSG) {
        throw new Error(`Golden self-check failed for mode ${mode}`);
      }
    }

    hashes[mode] = {
      mode,
      slider,
      sha256: sha256(res.output.data),
      psnr: Number.isFinite(res.stats.psnr) ? Number(res.stats.psnr.toFixed(4)) : 'Infinity',
      maxChannelDelta: res.stats.maxChannelDelta
    };
  }

  const manifest = {
    version: 'VG-v1',
    fixture: 'fixtures/parrot.png',
    guestFixture: 'fixtures/guest.png',
    fixtureSha256: sha256(parrot.data),
    guestSha256: sha256(guest.data),
    key: GOLDEN_KEY,
    message: GOLDEN_MSG,
    vectors: hashes
  };

  writeFileSync(
    resolve(GOLDEN_DIR, 'hashes.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf-8'
  );
  console.log('Generated fixtures/parrot.png, fixtures/guest.png, and tests/golden/hashes.json');
}

main();
