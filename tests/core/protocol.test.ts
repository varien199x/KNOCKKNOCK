import { describe, expect, it } from 'vitest';
import { fnv1a32, mulberry32, mulberry32Uint32 } from '../../src/core/prng.ts';
import { xorMask } from '../../src/core/codec/mask.ts';
import {
  encodeUtf8,
  packWirePayload,
  parseWireHeader
} from '../../src/core/codec/header.ts';
import { createKeyedSlotCursor, expandKeyedSlots } from '../../src/core/codec/order.ts';
import { computeBaseDiff, renderAmplifiedDiff } from '../../src/core/forensics/diff.ts';
import { extractBitPlane } from '../../src/core/forensics/bitplane.ts';
import { computeWorkingDimensions, flattenOpaqueRgba } from '../../src/core/imageops/normalize.ts';
import { embedStego } from '../../src/core/embed/index.ts';
import { decodeStego } from '../../src/core/decode/index.ts';
import { STRINGS } from '../../src/strings.ts';
import { makeNaturalCover } from '../helpers/synthetic.ts';

describe('Core VG v1 Protocol Invariants', () => {
  it('computes deterministic FNV-1a-32 hashes and mulberry32 streams', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('ord:nightcity-2077')).toBe(fnv1a32('ord:nightcity-2077'));
    expect(fnv1a32('ord:a')).not.toBe(fnv1a32('ord:b'));

    const u32 = mulberry32Uint32(fnv1a32('xor:test'));
    const f32 = mulberry32(fnv1a32('xor:test'));
    for (let i = 0; i < 64; i++) {
      expect(u32() >>> 24).toBe(Math.floor(f32() * 256));
    }
  });

  it('XOR keystream mask is strictly symmetric and key-sensitive', () => {
    const plain = encodeUtf8('SPECTRE//STEGO — Привет 🌍 こんにちは');
    const masked = xorMask(plain, 'secret-key');
    expect(masked).not.toEqual(plain);
    expect(xorMask(masked, 'secret-key')).toEqual(plain);
    expect(xorMask(masked, 'wrong-key')).not.toEqual(plain);
  });

  it('packs and parses normative VG v1 header (0x56 0x47 + uint24 BE length)', () => {
    const plain = encodeUtf8('HELLO');
    const wire = packWirePayload(plain, 'k1');
    expect(wire[0]).toBe(0x56);
    expect(wire[1]).toBe(0x47);
    expect(wire[2]).toBe(0);
    expect(wire[3]).toBe(0);
    expect(wire[4]).toBe(5);
    expect(wire.length).toBe(10);

    const parsed = parseWireHeader(wire.subarray(0, 5), 80);
    expect(parsed.payloadLength).toBe(5);
    expect(parsed.totalBits).toBe(80);
  });

  it('sparse and dense keyed channel permutations produce bit-for-bit identical sequences', () => {
    const w = 64;
    const h = 48;
    const totalSlots = w * h * 3;
    // expectedSlots = 40 triggers sparse path; expectedSlots = totalSlots triggers dense path
    const sparse = createKeyedSlotCursor(w, h, 'perm-check', 40);
    const dense = createKeyedSlotCursor(w, h, 'perm-check', totalSlots);

    const seen = new Set<number>();
    for (let i = 0; i < totalSlots; i++) {
      const a = sparse.nextSlot();
      const b = dense.nextSlot();
      expect(a).toBe(b);
      expect(a % 4).not.toBe(3); // Alpha channel strictly skipped (§7.2)
      seen.add(a);
    }
    expect(seen.size).toBe(totalSlots);
    expect(sparse.nextSlot()).toBe(-1);
    expect(dense.nextSlot()).toBe(-1);
  });

  it('enforces working dimension downsampling <= 1400 px (AC-01.3) and opaque alpha flattening', () => {
    const landscape = computeWorkingDimensions(2800, 1400);
    expect(landscape).toEqual({ width: 1400, height: 700, wasDownsampled: true });

    const portrait = computeWorkingDimensions(1000, 2000);
    expect(portrait).toEqual({ width: 700, height: 1400, wasDownsampled: true });

    const small = computeWorkingDimensions(800, 600);
    expect(small).toEqual({ width: 800, height: 600, wasDownsampled: false });

    const semi = flattenOpaqueRgba({
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([200, 100, 50, 128, 255, 255, 255, 0])
    });
    expect(semi.data[3]).toBe(255);
    expect(semi.data[7]).toBe(255);
    expect(semi.data[4]).toBe(0);
  });

  it('Double Exposure embeds 2 bpp and stretches 0..192 -> 0..255 cleanly (AC-08.3)', () => {
    const cover = makeNaturalCover(32, 32, 101);
    const guestData = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < guestData.length; i += 4) {
      guestData[i] = 255; // top 2 bits = 3 -> stretches to 255
      guestData[i + 1] = 128; // top 2 bits = 2 -> stretches to 170
      guestData[i + 2] = 64; // top 2 bits = 1 -> stretches to 85
      guestData[i + 3] = 255;
    }
    const embedded = embedStego(cover, {
      mode: 'mask',
      key: '',
      guest: { width: 32, height: 32, data: guestData }
    });
    const decoded = decodeStego(embedded.output, 'mask', '');
    expect(decoded.kind).toBe('image');
    if (decoded.kind === 'image') {
      expect(decoded.image.data[0]).toBe(255);
      expect(decoded.image.data[1]).toBe(170);
      expect(decoded.image.data[2]).toBe(85);
      expect(decoded.image.data[3]).toBe(255);
    }
  });

  it('formats normative export filenames spectre_{mode}_{yyyymmdd_hhmmss}.png (AC-07.1)', () => {
    const dt = new Date(2026, 11, 14, 9, 5, 7);
    expect(STRINGS.exportFilename('fringe', dt)).toBe('spectre_fringe_20261214_090507.png');
  });

  it('EQ-09: matches the worked 4-pixel forward Fisher-Yates example in docs/protocol.md', () => {
    expect(fnv1a32('ord:test')).toBe(0x8b685576);
    const slots = Array.from(expandKeyedSlots(2, 2, 'test', 12));
    expect(slots).toEqual([12, 13, 14, 0, 1, 2, 8, 9, 10, 4, 5, 6]);
  });

  it('forensic diff and bit-plane extractors preserve red=darken, green=brighten, and bilevel masks', () => {
    const orig = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255])
    };
    const mod = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([98, 100, 100, 255, 102, 100, 100, 255])
    };
    const cache = computeBaseDiff(orig, mod);
    const diffRgba = renderAmplifiedDiff(cache, 16);
    // Pixel 0 darkened -> Red boosted, Green at suppressed base
    expect(diffRgba[0]).toBeGreaterThan(diffRgba[1]);
    // Pixel 1 brightened -> Green boosted, Red at suppressed base
    expect(diffRgba[5]).toBeGreaterThan(diffRgba[4]);

    const plane0 = extractBitPlane(mod, 0, 0);
    expect(plane0[0]).toBe(0); // 98 is even
    expect(plane0[4]).toBe(0); // 102 is even
    const plane1 = extractBitPlane(mod, 0, 1);
    expect(plane1[0]).toBe(255); // 98 & 2 !== 0
    expect(plane1[4]).toBe(255); // 102 & 2 !== 0
  });
});
