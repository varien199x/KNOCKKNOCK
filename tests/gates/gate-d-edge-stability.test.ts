import { describe, expect, it } from 'vitest';
import { embedStego } from '../../src/core/embed/index.ts';
import { decodeStego } from '../../src/core/decode/index.ts';
import { rankPixelsBySobelBuckets } from '../../src/core/edges/sobel.ts';
import { makeNaturalCover, makeRandomCover } from '../helpers/synthetic.ts';

describe('GATE-D: M3 Edge Camo Rank Stability (200 randomized covers -> 100% pass)', () => {
  it('recomputes identical Sobel bucket rank from STEGO image and decodes 200/200 covers cleanly', () => {
    const totalCovers = 200;
    let passed = 0;

    for (let i = 0; i < totalCovers; i++) {
      const w = 48 + ((i * 7) % 49);
      const h = 48 + ((i * 11) % 49);
      const cover =
        i % 3 === 0 ? makeRandomCover(w, h, 9000 + i) : makeNaturalCover(w, h, 9000 + i);
      const key = `edge-gate-d-${i}`;
      const message = `Edge stability vector #${i} — Sobel bucket width 8 invariant test 🧪`;

      const coverRanking = rankPixelsBySobelBuckets(cover.data, w, h);
      const embedded = embedStego(cover, { mode: 'edge', key, message });
      const stegoRanking = rankPixelsBySobelBuckets(embedded.output.data, w, h);

      // Assert exact bit-for-bit ranking identity between cover and stego
      expect(stegoRanking).toEqual(coverRanking);

      const decoded = decodeStego(embedded.output, 'edge', key);
      expect(decoded.kind).toBe('text');
      if (decoded.kind === 'text' && decoded.text === message) {
        passed++;
      }
    }

    expect(passed).toBe(totalCovers);
  });
});
