import { describe, expect, it } from 'vitest';
import { embedStego } from '../../src/core/embed/index.ts';
import { computeSsim } from '../../src/core/forensics/metrics.ts';
import { makeNaturalCover } from '../helpers/synthetic.ts';

describe('GATE-B: Visual Invisibility (Ghost Byte & Edge Camo on 200-image corpus)', () => {
  it('achieves mean PSNR > 50 dB and mean SSIM > 0.995 across 200 covers for Ghost Byte and Edge Camo', () => {
    const corpusSize = 200;
    const message =
      'SPECTRE//STEGO dead-drop payload: verify visual invisibility above 50 dB PSNR and 0.995 SSIM.';

    for (const mode of ['ghost', 'edge'] as const) {
      let psnrSum = 0;
      let ssimSum = 0;

      for (let i = 0; i < corpusSize; i++) {
        const cover = makeNaturalCover(128, 128, 1000 + i * 31);
        const res = embedStego(cover, {
          mode,
          key: `corpus-key-${i}`,
          message
        });
        const psnr = Number.isFinite(res.stats.psnr) ? res.stats.psnr : 99;
        const ssim = computeSsim(cover, res.output);
        psnrSum += psnr;
        ssimSum += ssim;
      }

      const meanPsnr = psnrSum / corpusSize;
      const meanSsim = ssimSum / corpusSize;

      expect(meanPsnr).toBeGreaterThan(50);
      expect(meanSsim).toBeGreaterThan(0.995);
    }
  });
});
