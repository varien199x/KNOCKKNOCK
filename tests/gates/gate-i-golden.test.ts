import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { embedStego } from '../../src/core/embed/index.ts';
import { decodeStego } from '../../src/core/decode/index.ts';
import { LEGACY_SPATIAL_MODES, type AttackMode, type PixelBuffer } from '../../src/core/types.ts';
const GOLDEN_MODES: readonly AttackMode[] = [...LEGACY_SPATIAL_MODES, 'mask'];

const ROOT = resolve(import.meta.dirname, '..', '..');

function loadPngFixture(relPath: string): PixelBuffer {
  const bytes = readFileSync(resolve(ROOT, relPath));
  const parsed = PNG.sync.read(bytes);
  return {
    width: parsed.width,
    height: parsed.height,
    data: new Uint8ClampedArray(parsed.data)
  };
}

function sha256(bytes: Uint8ClampedArray): string {
  return createHash('sha256')
    .update(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    .digest('hex');
}

interface GoldenManifest {
  version: string;
  fixture: string;
  guestFixture: string;
  fixtureSha256: string;
  guestSha256: string;
  key: string;
  message: string;
  vectors: Record<
    AttackMode,
    {
      mode: AttackMode;
      slider: number;
      sha256: string;
      psnr: number | 'Infinity';
      maxChannelDelta: number;
    }
  >;
}

describe('GATE-I: Canonical Golden Vectors (fixtures/parrot.png, nightcity-2077)', () => {
  const manifest: GoldenManifest = JSON.parse(
    readFileSync(resolve(ROOT, 'tests', 'golden', 'hashes.json'), 'utf-8')
  );
  const parrot = loadPngFixture(manifest.fixture);
  const guest = loadPngFixture(manifest.guestFixture);

  it('canonical fixtures match committed SHA-256 digests', () => {
    expect(parrot.width).toBe(512);
    expect(parrot.height).toBe(512);
    expect(sha256(parrot.data)).toBe(manifest.fixtureSha256);
    expect(sha256(guest.data)).toBe(manifest.guestSha256);
  });

  for (const mode of GOLDEN_MODES) {
    it(`mode ${mode} output is byte-deterministic and matches golden SHA-256`, () => {
      const vec = manifest.vectors[mode];
      const run1 = embedStego(parrot, {
        mode,
        key: manifest.key,
        message: mode === 'mask' ? undefined : manifest.message,
        slider: vec.slider,
        guest: mode === 'mask' ? guest : undefined
      });
      const run2 = embedStego(parrot, {
        mode,
        key: manifest.key,
        message: mode === 'mask' ? undefined : manifest.message,
        slider: vec.slider,
        guest: mode === 'mask' ? guest : undefined
      });

      const h1 = sha256(run1.output.data);
      const h2 = sha256(run2.output.data);
      expect(h1).toBe(h2);
      expect(h1).toBe(vec.sha256);

      const decoded = decodeStego(run1.output, mode, manifest.key);
      if (mode === 'mask') {
        expect(decoded.kind).toBe('image');
      } else {
        expect(decoded.kind).toBe('text');
        if (decoded.kind === 'text') {
          expect(decoded.text).toBe(manifest.message);
        }
      }
    });
  }
});
