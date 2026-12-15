import { describe, expect, it } from 'vitest';
import {
  computeDeepwaterCapacity,
  decodeDeepwater,
  embedDeepwater
} from '../../src/core/deepwater/codec.ts';
import { computeSsim } from '../../src/core/forensics/metrics.ts';
import { StegoError } from '../../src/core/types.ts';
import { ALL_CORPUS_CLASSES, generateCorpusSample } from '../helpers/corpus.ts';
import { transcodeJpegIndependent } from '../helpers/transport.ts';

const STRONG_KEY = 'cobalt-horizon-sequoia-trident-92';
const FAST_ARGON2 = { memorySize: 4096, iterations: 1, parallelism: 1 };

describe('Track D: M7 Deepwater Hostile Independent JPEG Q95-Q80 Transport Matrix (§8)', () => {
  it('survives independent MozJPEG Q95/Q90/Q85/Q80 4:2:0 and 2x Q85 across all 10 content classes', async () => {
    const classReport: Array<{
      contentClass: string;
      psnr: number;
      ssim: number;
      tier: number;
      q80Corr: number;
      doubleQ85Corr: number;
    }> = [];

    for (let idx = 0; idx < ALL_CORPUS_CLASSES.length; idx++) {
      const cls = ALL_CORPUS_CLASSES[idx];
      const item = await generateCorpusSample(cls, 500 + idx * 17, 384, 384);
      const msg = `DEEPWATER_SLICE_${cls}_VERIFICATION_PAYLOAD_🔐_日本語_`.repeat(4);

      const embedded = await embedDeepwater(item.buffer, {
        mode: 'deepwater',
        key: STRONG_KEY,
        message: msg,
        robustProfile: 'ROBUST_Q80',
        argon2Override: FAST_ARGON2
      });

      const ssim = computeSsim(item.buffer, embedded.output);

      // Independent MozJPEG Q95, Q90, Q85, Q80 4:2:0
      let q80Corr = 0;
      for (const q of [95, 90, 85, 80]) {
        const transcoded = await transcodeJpegIndependent(embedded.output, q, 'mozjpeg');
        const decoded = await decodeDeepwater(transcoded, STRONG_KEY, {
          argon2Params: FAST_ARGON2
        });
        expect(decoded.text, `Failed MozJPEG Q${q} on class ${cls}`).toBe(msg);
        if (q === 80) q80Corr = decoded.correctedSymbols ?? 0;
      }

      // Independent libjpeg-turbo Q80 4:2:0
      const libjpegQ80 = await transcodeJpegIndependent(embedded.output, 80, 'libjpeg');
      const decLib = await decodeDeepwater(libjpegQ80, STRONG_KEY, {
        argon2Params: FAST_ARGON2
      });
      expect(decLib.text, `Failed libjpeg Q80 on class ${cls}`).toBe(msg);

      // Two successive Q85 MozJPEG transcodes
      const q85a = await transcodeJpegIndependent(embedded.output, 85, 'mozjpeg');
      const q85b = await transcodeJpegIndependent(q85a, 85, 'mozjpeg');
      const decDouble = await decodeDeepwater(q85b, STRONG_KEY, {
        argon2Params: FAST_ARGON2
      });
      expect(decDouble.text, `Failed 2x Q85 on class ${cls}`).toBe(msg);

      // Wrong passphrase after Q80 MUST always throw AUTH_FAILED, never plaintext
      const q80Img = await transcodeJpegIndependent(embedded.output, 80, 'mozjpeg');
      await expect(
        decodeDeepwater(q80Img, 'wrong-passphrase-different-words-55', {
          argon2Params: FAST_ARGON2
        })
      ).rejects.toSatisfy((e: unknown) => e instanceof StegoError && e.code === 'AUTH_FAILED');

      classReport.push({
        contentClass: cls,
        psnr: Number(embedded.stats.psnr.toFixed(2)),
        ssim: Number(ssim.toFixed(4)),
        tier: embedded.stats.robustTierUsed ?? 0,
        q80Corr,
        doubleQ85Corr: decDouble.correctedSymbols ?? 0
      });
    }

    const meanPsnr = classReport.reduce((a, r) => a + r.psnr, 0) / classReport.length;
    console.info('[Track D Slice Report]', JSON.stringify(classReport));
    expect(meanPsnr).toBeGreaterThanOrEqual(40);
  });

  it('survives MozJPEG Q80 4:2:0 across all 3 required payload size cells (32 B, 512 B, 4 KiB) on 1024x1024', async () => {
    const photo = await generateCorpusSample('photo-natural', 9901, 1024, 1024);
    const cap = computeDeepwaterCapacity(1024, 1024, 'ROBUST_Q80');
    expect(cap.maxPayloadBytes).toBeGreaterThanOrEqual(4096);

    for (const size of [32, 512, 4096]) {
      const unit = `CELL_${size}_`;
      const payload = unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
      const res = await embedDeepwater(photo.buffer, {
        mode: 'deepwater',
        key: STRONG_KEY,
        message: payload,
        robustProfile: 'ROBUST_Q80',
        argon2Override: FAST_ARGON2
      });
      const q80 = await transcodeJpegIndependent(res.output, 80, 'mozjpeg');
      const dec = await decodeDeepwater(q80, STRONG_KEY, { argon2Params: FAST_ARGON2 });
      expect(dec.text).toBe(payload);
      expect(dec.byteLength).toBe(size);
    }
  });
});
