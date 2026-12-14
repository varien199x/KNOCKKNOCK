import { describe, expect, it } from 'vitest';
import { computeTextCapacityBytes, embedStego } from '../../src/core/embed/index.ts';
import { runPlane0ChiSquareTest } from '../../src/core/forensics/chisquare.ts';
import { makeNaturalCover } from '../helpers/synthetic.ts';

describe('GATE-C: Plane-0 Chi-Square Scanner Resistance (M4 Fringe vs M1 Ghost)', () => {
  it('classifies M4 (Fringe) as natural in > 90% of samples and M1 (Ghost) as embedded in > 90%', () => {
    const sampleCount = 50;
    const w = 160;
    const h = 160;
    const capBytes = computeTextCapacityBytes(w, h);
    // Near-full payload (~98% capacity) for full-frame PoV chi-square evaluation
    const fillBytes = Math.floor(capBytes * 0.98);
    const payload = 'SPECTRE_PAYLOAD_BLOCK_'.repeat(Math.ceil(fillBytes / 22)).slice(0, fillBytes);

    let fringeNaturalCount = 0;
    let ghostEmbeddedCount = 0;

    for (let i = 0; i < sampleCount; i++) {
      const cover = makeNaturalCover(w, h, 5000 + i * 79);
      const key = `scanner-key-${i}`;

      const fringeOut = embedStego(cover, {
        mode: 'fringe',
        key,
        message: payload,
        slider: 4 + (i % 6)
      });
      const fringeScan = runPlane0ChiSquareTest(fringeOut.output);
      if (fringeScan.classification === 'natural') {
        fringeNaturalCount++;
      }

      const ghostOut = embedStego(cover, {
        mode: 'ghost',
        key,
        message: payload
      });
      const ghostScan = runPlane0ChiSquareTest(ghostOut.output);
      if (ghostScan.classification === 'embedded') {
        ghostEmbeddedCount++;
      }
    }

    const fringeNaturalRate = fringeNaturalCount / sampleCount;
    const ghostEmbeddedRate = ghostEmbeddedCount / sampleCount;

    expect(fringeNaturalRate).toBeGreaterThan(0.9);
    expect(ghostEmbeddedRate).toBeGreaterThan(0.9);
  });
});
