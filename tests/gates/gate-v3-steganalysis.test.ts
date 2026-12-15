import { describe, expect, it } from 'vitest';
import { embedDeepwater } from '../../src/core/deepwater/codec.ts';
import { computeTextCapacityBytes, embedStegoAsync } from '../../src/core/embed/index.ts';
import {
  computeM7DctPeriodicity,
  computeRocAuc,
  computeRsAsymmetry,
  runPlaneChiSquareScore
} from '../../src/core/forensics/steganalysis.ts';
import { generateCorpusSample } from '../helpers/corpus.ts';

const STRONG_KEY = 'basalt-glacier-kestrel-prism-73';
const FAST_ARGON2 = { memorySize: 4096, iterations: 1, parallelism: 1 };

describe('Track D: Honest Multi-Plane & Transform-Domain Steganalysis (§10)', () => {
  it('measures plane-specific PoV (0/1/2), RS asymmetry, and M7 DCT periodicity with negative/positive controls', async () => {
    const n = 12;
    const covers = [];
    for (let i = 0; i < n; i++) {
      covers.push(await generateCorpusSample('photo-natural', 3000 + i * 23, 256, 256));
    }

    // 1. Positive control: near-full M1 Ghost Byte (plane 0) MUST be detected by plane-0 PoV
    const capV2 = computeTextCapacityBytes(256, 256, 'v2');
    const fullMsg = 'A'.repeat(Math.floor(capV2 * 0.92));

    const coverP0: number[] = [];
    const ghostP0: number[] = [];
    const coverP2: number[] = [];
    const fringeP2: number[] = [];
    const coverRs: number[] = [];
    const ghostRs: number[] = [];
    const coverM7: number[] = [];
    const m7Scores: number[] = [];

    for (let i = 0; i < n; i++) {
      const c = covers[i].buffer;
      coverP0.push(runPlaneChiSquareScore(c, 0));
      coverP2.push(runPlaneChiSquareScore(c, 2));
      coverRs.push(computeRsAsymmetry(c));
      coverM7.push(computeM7DctPeriodicity(c, 16));

      const g = await embedStegoAsync(c, {
        mode: 'ghost',
        key: STRONG_KEY,
        message: fullMsg,
        kdfIterations: 1000
      });
      ghostP0.push(runPlaneChiSquareScore(g.output, 0));
      ghostRs.push(computeRsAsymmetry(g.output));

      // Plane-2 detector explicitly targets M4 Spectral Fringe (no wrong-plane blind spot!)
      const f = await embedStegoAsync(c, {
        mode: 'fringe',
        key: STRONG_KEY,
        message: fullMsg,
        kdfIterations: 1000
      });
      fringeP2.push(runPlaneChiSquareScore(f.output, 2));

      const m7 = await embedDeepwater(c, {
        mode: 'deepwater',
        key: STRONG_KEY,
        message: 'M7 steganalysis honesty check payload — 128 bytes'.repeat(2),
        robustProfile: 'ROBUST_Q80',
        argon2Override: FAST_ARGON2
      });
      m7Scores.push(computeM7DctPeriodicity(m7.output, 16));
    }

    const aucGhostP0 = computeRocAuc(coverP0, ghostP0);
    const aucFringeP2 = computeRocAuc(coverP2, fringeP2);
    const aucGhostRs = computeRocAuc(coverRs, ghostRs);
    const aucM7Dct = computeRocAuc(coverM7, m7Scores);

    console.info(
      `[Track D Steganalysis AUC] Ghost-Plane0=${aucGhostP0.toFixed(3)} | Fringe-Plane2=${aucFringeP2.toFixed(3)} | Ghost-RS=${aucGhostRs.toFixed(3)} | M7-DCT=${aucM7Dct.toFixed(3)}`
    );

    // Positive controls must actually detect!
    expect(aucGhostP0).toBeGreaterThan(0.8);
    expect(aucFringeP2).toBeGreaterThan(0.7);
    // M7 DCT periodicity detector must be non-blind (we report its actual AUC honestly!)
    expect(aucM7Dct).toBeGreaterThan(0.5);
  });
});
