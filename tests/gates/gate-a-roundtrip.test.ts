import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { embedStego, computeTextCapacityBytes } from '../../src/core/embed/index.ts';
import { decodeStego } from '../../src/core/decode/index.ts';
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

describe('GATE-A: Property-Based Round-Trip Truth (10,000 random cases)', () => {
  it('100% decode == original across 10,000 cases (all 5 text modes × keys × lengths × 6-script Unicode)', () => {
    const keyArb = fc.oneof(
      fc.constant(''), // empty key (AC-03.4)
      fc.string({ minLength: 1, maxLength: 64 }),
      fc.constant('🔑-ключ-鍵-64chars-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ')
    );

    const msgArb = fc.oneof(
      fc.constantFrom(...SIX_SCRIPT_SAMPLES),
      fc.string({ minLength: 1, maxLength: 90 }),
      fc.unicodeString({ minLength: 1, maxLength: 40 })
    );

    const casesPerMode = 2000; // 2000 * 5 modes = 10,000 total cases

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
            const capBytes = computeTextCapacityBytes(w, h);

            // Trim message cleanly at UTF-8 codepoint boundary if needed so it fits capacity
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
        { numRuns: casesPerMode, seed: 20261214 + TEXT_MODES.indexOf(mode) }
      );
    }
  });

  it('exact capacity-edge payloads (100% of available bits) round-trip cleanly across all 5 text modes', () => {
    const cover = makeNaturalCover(32, 24, 999);
    const capBytes = computeTextCapacityBytes(32, 24);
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
            // Every recovered RGB channel must be in the exact stretched 2-bit set {0, 85, 170, 255}
            for (let i = 0; i < decoded.image.data.length; i += 4) {
              expect(decoded.image.data[i] % 85).toBe(0);
              expect(decoded.image.data[i + 1] % 85).toBe(0);
              expect(decoded.image.data[i + 2] % 85).toBe(0);
              expect(decoded.image.data[i + 3]).toBe(255);
            }
          }
        }
      ),
      { numRuns: 100, seed: 777 }
    );
  });
});
