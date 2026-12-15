import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  embedStego,
  embedStegoAsync,
  computeTextCapacityBytes
} from '../../src/core/embed/index.ts';
import { decodeStego, decodeStegoAsync } from '../../src/core/decode/index.ts';
import { encodeUtf8 } from '../../src/core/codec/header.ts';
import type { AttackMode } from '../../src/core/types.ts';
import { makeNaturalCover, makeRandomCover } from '../helpers/synthetic.ts';

const TEXT_MODES: readonly AttackMode[] = ['ghost', 'storm', 'edge', 'fringe', 'glitch'];

const SIX_SCRIPT_SAMPLES = [
  'Meet at Pier 9 @ 23:45 UTC.', // Latin
  'Встреча в секторе 7 — проверьте канал.', // Cyrillic
  'Συνάντηση στον τομέα 7 με κλειδί.', // Greek
  'اللقاء في القطاع ٧ الساعة التاسعة.', // Arabic
  'सेक्टर 7 में सुरक्षित डेटा सत्यापन।', // Devanagari
  '第七区画で暗号鍵を確認してください。秘密情報。', // CJK
  '🔐🛰️👾🧪🏴‍☠️✨🚀🔥🌈👨‍👩‍👧‍👦', // Emoji + ZWJ sequence
  'A', // 1-byte minimal
  'Mix: 日本語 + العربية + Ελληνικά + Кириллица + हिन्दी + 🛡️🎯'
];

// E1: True randomized exploration by default; exact replay via GATE_A_SEED=<int>
const BASE_SEED = process.env.GATE_A_SEED
  ? Number(process.env.GATE_A_SEED)
  : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;

describe(`GATE-A: Property-Based Round-Trip Truth (seed=${BASE_SEED})`, () => {
  it('100% decode == original across 10,000 randomized cases (all 5 text modes × keys × lengths × 6-script Unicode)', () => {
    const keyArb = fc.oneof(
      fc.constant(''),
      fc.string({ minLength: 1, maxLength: 64 }),
      fc.constant('🔑-ключ-鍵-64chars-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ')
    );

    const msgArb = fc.oneof(
      fc.constantFrom(...SIX_SCRIPT_SAMPLES),
      fc.string({ minLength: 1, maxLength: 90 }),
      fc.unicodeString({ minLength: 1, maxLength: 40 })
    );

    const casesPerMode = 2000; // 2000 * 5 modes = 10,000 randomized cases

    for (const mode of TEXT_MODES) {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 1_000_000 }),
          fc.integer({ min: 16, max: 32 }),
          fc.integer({ min: 16, max: 32 }),
          fc.integer({ min: 1, max: 14 }),
          fc.boolean(),
          keyArb,
          msgArb,
          (seed, w, h, slider, useRandom, key, rawMsg) => {
            const cover = useRandom
              ? makeRandomCover(w, h, seed)
              : makeNaturalCover(w, h, seed);
            const capBytes = computeTextCapacityBytes(w, h, 'v1');

            let msg = rawMsg;
            if (encodeUtf8(msg).length > capBytes) {
              const chars = Array.from(msg);
              let acc = '';
              for (const ch of chars) {
                if (encodeUtf8(acc + ch).length > capBytes) break;
                acc += ch;
              }
              msg = acc.length > 0 ? acc : 'X';
            }

            const embedded = embedStego(cover, { mode, key, message: msg, slider });
            const decoded = decodeStego(embedded.output, mode, key);
            expect(decoded.kind).toBe('text');
            if (decoded.kind === 'text') {
              expect(decoded.text).toBe(msg);
            }
          }
        ),
        { numRuns: casesPerMode, seed: BASE_SEED + TEXT_MODES.indexOf(mode) }
      );
    }
  });

  it('VG v2 authenticated property exploration across all 5 text modes with randomized seeds', async () => {
    for (const mode of TEXT_MODES) {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 500_000 }),
          fc.integer({ min: 20, max: 40 }),
          fc.integer({ min: 20, max: 40 }),
          fc.integer({ min: 1, max: 14 }),
          fc.string({ minLength: 16, maxLength: 48 }),
          fc.oneof(fc.constantFrom(...SIX_SCRIPT_SAMPLES), fc.string({ minLength: 1, maxLength: 60 })),
          async (seed, w, h, slider, rawKey, rawMsg) => {
            const key = `strong-vg2-${rawKey}-98`;
            const cover = makeNaturalCover(w, h, seed);
            const capBytes = computeTextCapacityBytes(w, h, 'v2');
            let msg = rawMsg;
            if (encodeUtf8(msg).length > capBytes) {
              msg = 'A'.repeat(Math.max(1, capBytes));
            }
            const embedded = await embedStegoAsync(cover, {
              mode,
              key,
              message: msg,
              slider,
              kdfIterations: 1000,
              allowWeakPassphrase: true
            });
            const decoded = await decodeStegoAsync(embedded.output, mode, key, {
              kdfIterations: 1000
            });
            expect(decoded.kind).toBe('text');
            if (decoded.kind === 'text') {
              expect(decoded.protocolVersion).toBe('v2');
              expect(decoded.authenticated).toBe(true);
              expect(decoded.text).toBe(msg);
            }
          }
        ),
        { numRuns: 40, seed: BASE_SEED + 100 + TEXT_MODES.indexOf(mode) }
      );
    }
  });

  it('E1 realistic large-image capacity stress: 250 KB VG v2 payload across 1400x1400 covers', async () => {
    const cover = makeNaturalCover(1400, 1400, BASE_SEED & 0xffff);
    const largePayload = 'SPECTRE_250KB_STRESS_BLOCK_日本語_🔐_'.repeat(6200);
    const byteLen = encodeUtf8(largePayload).length;
    expect(byteLen).toBeGreaterThan(250_000);

    for (const mode of ['ghost', 'edge', 'fringe'] as const) {
      const embedded = await embedStegoAsync(cover, {
        mode,
        key: 'large-stress-passphrase',
        message: largePayload,
        kdfIterations: 10_000
      });
      const decoded = await decodeStegoAsync(embedded.output, mode, 'large-stress-passphrase', {
        kdfIterations: 10_000
      });
      expect(decoded.kind).toBe('text');
      if (decoded.kind === 'text') {
        expect(decoded.authenticated).toBe(true);
        expect(decoded.byteLength).toBe(byteLen);
        expect(decoded.text).toBe(largePayload);
      }
    }
  });

  it('preserves UTF-8 BOM (U+FEFF) verbatim across VG v1 and VG v2 for all 5 text modes', async () => {
    const cover = makeNaturalCover(48, 48, 2026);
    const bomPayloads = [
      '\uFEFF',
      '\uFEFFabc',
      'abc\uFEFF',
      '\uFEFF\uFEFF',
      '\uFEFF日本語 + Кириллица + العربية + हिन्दी + 🔐\uFEFF'
    ];
    const strongKey = 'amber-falcon-quartz-velvet-84';

    for (const payload of bomPayloads) {
      for (const mode of TEXT_MODES) {
        const v1 = embedStego(cover, { mode, key: 'bom-v1-key', message: payload, slider: 4 });
        const v1Dec = decodeStego(v1.output, mode, 'bom-v1-key');
        expect(v1Dec.kind).toBe('text');
        if (v1Dec.kind === 'text') {
          expect(v1Dec.text).toBe(payload);
        }

        const v2 = await embedStegoAsync(cover, {
          mode,
          key: strongKey,
          message: payload,
          slider: 4,
          kdfIterations: 10_000
        });
        const v2Dec = await decodeStegoAsync(v2.output, mode, strongKey, {
          kdfIterations: 10_000
        });
        expect(v2Dec.kind).toBe('text');
        if (v2Dec.kind === 'text') {
          expect(v2Dec.authenticated).toBe(true);
          expect(v2Dec.text).toBe(payload);
        }
      }
    }
  });

  it('exact capacity-edge payloads (100% of available bits) round-trip cleanly across all 5 text modes', () => {
    const cover = makeNaturalCover(32, 24, 999);
    const capBytes = computeTextCapacityBytes(32, 24, 'v1');
    const edgeMessage = 'A'.repeat(capBytes);
    expect((5 + capBytes) * 8).toBe(32 * 24 * 3);

    for (const mode of TEXT_MODES) {
      const embedded = embedStego(cover, {
        mode,
        key: 'capacity-edge-key',
        message: edgeMessage,
        slider: 5
      });
      const decoded = decodeStego(embedded.output, mode, 'capacity-edge-key');
      expect(decoded.kind).toBe('text');
      if (decoded.kind === 'text') {
        expect(decoded.text).toBe(edgeMessage);
        expect(decoded.byteLength).toBe(capBytes);
      }
    }
  });

  it('Double Exposure (M6) round-trips top-2-bit quantized channels across varied cover/guest sizes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10000 }),
        fc.integer({ min: 16, max: 48 }),
        fc.integer({ min: 16, max: 48 }),
        fc.integer({ min: 8, max: 64 }),
        fc.integer({ min: 8, max: 64 }),
        (seed, hw, hh, gw, gh) => {
          const cover = makeNaturalCover(hw, hh, seed);
          const guest = makeNaturalCover(gw, gh, seed + 17);
          const embedded = embedStego(cover, { mode: 'mask', key: '', guest });
          const decoded = decodeStego(embedded.output, 'mask', '');
          expect(decoded.kind).toBe('image');
          if (decoded.kind === 'image') {
            expect(decoded.image.width).toBe(hw);
            expect(decoded.image.height).toBe(hh);
            for (let i = 0; i < decoded.image.data.length; i += 4) {
              expect(decoded.image.data[i] % 85).toBe(0);
              expect(decoded.image.data[i + 1] % 85).toBe(0);
              expect(decoded.image.data[i + 2] % 85).toBe(0);
              expect(decoded.image.data[i + 3]).toBe(255);
            }
          }
        }
      ),
      { numRuns: 100, seed: BASE_SEED + 777 }
    );
  });
});
