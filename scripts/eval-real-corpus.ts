import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  deriveVg3Keys,
  PRODUCTION_ARGON2_PARAMS,
  randomBytes
} from '../src/core/crypto/v3.ts';
import {
  computeDeepwaterCapacity,
  decodeDeepwater,
  embedDeepwater
} from '../src/core/deepwater/codec.ts';
import { embedStegoAsync } from '../src/core/embed/index.ts';
import { computeSsim } from '../src/core/forensics/metrics.ts';
import {
  computeM7DctPeriodicity,
  computeRocAuc,
  computeRsAsymmetry,
  runPlaneChiSquareScore
} from '../src/core/forensics/steganalysis.ts';
import { StegoError, type PixelBuffer } from '../src/core/types.ts';
import { transcodeJpegIndependent } from '../tests/helpers/transport.ts';

/**
 * Reproducible Real-Image Corpus Transport & Steganalysis Harness (V3-DEEPWATER §7, §8, §10).
 *
 * Usage:
 *   npx tsx scripts/eval-real-corpus.ts <corpus-dir> [output-json-path]
 *
 * Expects `<corpus-dir>/manifest.json` (same schema as `corpus/manifest.json`) with image
 * files resolved relative to `<corpus-dir>/<relPath>`.
 */

const STRONG_PASS = 'obsidian-kestrel-harbor-quartz-59';
const WRONG_PASS = 'velvet-canyon-lantern-basalt-77';

interface ManifestEntry {
  id: string;
  relPath: string;
  contentClass: string;
  source: string;
  license: string;
  width: number;
  height: number;
  bytes: number;
  meanLuma: number;
  meanStd: number;
  sha256: string;
}

interface Manifest {
  generatedAt: string;
  count: number;
  entries: ManifestEntry[];
}

interface TrialRecord {
  id: string;
  contentClass: string;
  subSlice: string;
  width: number;
  height: number;
  payloadBytes: number;
  capacityBytes: number;
  embedOk: boolean;
  embedError?: string;
  tierUsed?: number;
  psnr?: number;
  ssim?: number;
  pngOk?: boolean;
  q95Ok?: boolean;
  q90Ok?: boolean;
  q85Ok?: boolean;
  q80Ok?: boolean;
  q80Corr?: number;
  turboQ80Ok?: boolean;
  doubleQ85Ok?: boolean;
  wrongPassAuthFailed?: boolean;
  stretchQ75Ok?: boolean;
  stretchWebpQ80Ok?: boolean;
  failureDetails?: string[];
}

async function loadImageToPixelBuffer(absPath: string): Promise<PixelBuffer> {
  const { data, info } = await sharp(absPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)
  };
}

async function transcodeWebpQ80(buf: PixelBuffer): Promise<PixelBuffer> {
  const rgb = Buffer.allocUnsafe(buf.width * buf.height * 3);
  for (let i = 0, s = 0, d = 0; i < buf.width * buf.height; i++, s += 4, d += 3) {
    rgb[d] = buf.data[s];
    rgb[d + 1] = buf.data[s + 1];
    rgb[d + 2] = buf.data[s + 2];
  }
  const webpBytes = await sharp(rgb, {
    raw: { width: buf.width, height: buf.height, channels: 3 }
  })
    .webp({ quality: 80 })
    .toBuffer();
  const { data, info } = await sharp(webpBytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)
  };
}

function deterministicAsciiPayload(bytes: number, seedTag: string): string {
  const prefix = `VG3:${seedTag}:`;
  if (bytes <= prefix.length) return prefix.slice(0, bytes);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_ ';
  let out = prefix;
  let h = 2166136261;
  for (let i = 0; i < seedTag.length; i++) {
    h ^= seedTag.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  while (out.length < bytes) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    out += alphabet[h % alphabet.length];
  }
  return out.slice(0, bytes);
}

function bootstrapAucCi(
  clean: number[],
  stego: number[],
  iters = 500
): { auc: number; ciLow: number; ciHigh: number } {
  const auc = computeRocAuc(clean, stego);
  const nC = clean.length;
  const nS = stego.length;
  let s = 0x5eed1234;
  const nextRand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  const samples: number[] = [];
  for (let b = 0; b < iters; b++) {
    const cBoot: number[] = new Array<number>(nC);
    const sBoot: number[] = new Array<number>(nS);
    for (let i = 0; i < nC; i++) cBoot[i] = clean[Math.floor(nextRand() * nC)];
    for (let i = 0; i < nS; i++) sBoot[i] = stego[Math.floor(nextRand() * nS)];
    samples.push(computeRocAuc(cBoot, sBoot));
  }
  samples.sort((a, b) => a - b);
  return {
    auc: Number(auc.toFixed(4)),
    ciLow: Number(samples[Math.floor(iters * 0.025)].toFixed(4)),
    ciHigh: Number(samples[Math.floor(iters * 0.975)].toFixed(4))
  };
}

function resolveCorpusImagePath(corpusDir: string, entry: ManifestEntry): string {
  const relMap: Record<string, string> = {
    'kodak-film-scan': 'kodak',
    'div2k-dslr-photo': 'div2k',
    'real-pre-jpeg-q90': 'pre-jpeg-q90',
    'real-grayscale': 'grayscale',
    'real-ui-screenshot': 'screenshots-ui',
    'real-text-document': 'text-documents'
  };
  const fileName = entry.relPath.split('/').pop() ?? entry.relPath;
  const subDir = relMap[entry.contentClass] ?? entry.contentClass;
  return join(corpusDir, subDir, fileName);
}

async function main(): Promise<void> {
  const corpusArg = process.argv[2];
  if (!corpusArg) {
    console.error('Usage: npx tsx scripts/eval-real-corpus.ts <corpus-dir> [output-json-path]');
    process.exit(1);
  }
  const corpusDir = resolve(corpusArg);
  const outJson = resolve(
    process.argv[3] ?? join(corpusDir, 'real-corpus-v3-results.json')
  );

  const tStart = performance.now();
  const manifest = JSON.parse(
    readFileSync(join(corpusDir, 'manifest.json'), 'utf-8')
  ) as Manifest;
  console.log(`Loaded manifest: ${manifest.count} real images from ${corpusDir}`);

  const trials: TrialRecord[] = [];
  const payloadSizes = [32, 512, 4096];
  const realPhotoClean: Array<{ id: string; buf: PixelBuffer }> = [];
  const m7StegoBySize: Record<number, PixelBuffer[]> = { 32: [], 512: [], 4096: [] };

  let processed = 0;
  for (const entry of manifest.entries) {
    const cover = await loadImageToPixelBuffer(resolveCorpusImagePath(corpusDir, entry));
    const isRealPhoto =
      entry.contentClass === 'kodak-film-scan' || entry.contentClass === 'div2k-dslr-photo';
    if (isRealPhoto) {
      realPhotoClean.push({ id: entry.id, buf: cover });
    }

    const cap = computeDeepwaterCapacity(cover.width, cover.height, 'ROBUST_Q80');
    const subSlice =
      entry.contentClass === 'div2k-dslr-photo'
        ? entry.meanLuma < 85
          ? 'div2k-low-light'
          : entry.meanStd < 45
            ? 'div2k-smooth-low-contrast'
            : entry.meanStd >= 65
              ? 'div2k-high-contrast'
              : 'div2k-standard-photo'
        : entry.contentClass;

    for (const pBytes of payloadSizes) {
      if (!cap.suitable || pBytes > cap.maxPayloadBytes) continue;

      const msg = deterministicAsciiPayload(pBytes, `${entry.id}:${pBytes}`);
      const salt = randomBytes(16);
      const rec: TrialRecord = {
        id: entry.id,
        contentClass: entry.contentClass,
        subSlice,
        width: cover.width,
        height: cover.height,
        payloadBytes: pBytes,
        capacityBytes: cap.maxPayloadBytes,
        embedOk: false,
        failureDetails: []
      };

      try {
        const embedded = await embedDeepwater(cover, {
          mode: 'deepwater',
          key: STRONG_PASS,
          message: msg,
          robustProfile: 'ROBUST_Q80',
          salt
        });
        rec.embedOk = true;
        rec.tierUsed = embedded.stats.robustTierUsed;
        rec.psnr = Number(embedded.stats.psnr.toFixed(2));
        rec.ssim = Number(computeSsim(cover, embedded.output).toFixed(4));

        if (isRealPhoto) m7StegoBySize[pBytes].push(embedded.output);

        const preKeys = await deriveVg3Keys(STRONG_PASS, salt, PRODUCTION_ARGON2_PARAMS);
        const wrongKeys = await deriveVg3Keys(WRONG_PASS, salt, PRODUCTION_ARGON2_PARAMS);

        const checkTrans = async (
          label: string,
          buf: PixelBuffer
        ): Promise<{ ok: boolean; corr?: number }> => {
          try {
            const d = await decodeDeepwater(buf, STRONG_PASS, { preDerivedKeys: preKeys });
            const ok = d.text === msg;
            if (!ok) rec.failureDetails?.push(`${label}:text-mismatch`);
            return { ok, corr: d.correctedSymbols };
          } catch (e) {
            rec.failureDetails?.push(`${label}:${e instanceof StegoError ? e.code : String(e)}`);
            return { ok: false };
          }
        };

        rec.pngOk = (await checkTrans('png', embedded.output)).ok;
        rec.q95Ok = (
          await checkTrans('q95', await transcodeJpegIndependent(embedded.output, 95, 'mozjpeg'))
        ).ok;
        rec.q90Ok = (
          await checkTrans('q90', await transcodeJpegIndependent(embedded.output, 90, 'mozjpeg'))
        ).ok;
        rec.q85Ok = (
          await checkTrans('q85', await transcodeJpegIndependent(embedded.output, 85, 'mozjpeg'))
        ).ok;

        const q80Buf = await transcodeJpegIndependent(embedded.output, 80, 'mozjpeg');
        const q80Res = await checkTrans('q80', q80Buf);
        rec.q80Ok = q80Res.ok;
        rec.q80Corr = q80Res.corr;

        rec.turboQ80Ok = (
          await checkTrans('turbo_q80', await transcodeJpegIndependent(embedded.output, 80, 'libjpeg'))
        ).ok;

        const q85Once = await transcodeJpegIndependent(embedded.output, 85, 'mozjpeg');
        const q85Twice = await transcodeJpegIndependent(q85Once, 85, 'mozjpeg');
        rec.doubleQ85Ok = (await checkTrans('2x_q85', q85Twice)).ok;

        try {
          await decodeDeepwater(q80Buf, WRONG_PASS, { preDerivedKeys: wrongKeys });
          rec.wrongPassAuthFailed = false;
          rec.failureDetails?.push('wrong_pass_q80:unexpected-success');
        } catch (e) {
          rec.wrongPassAuthFailed = e instanceof StegoError && e.code === 'AUTH_FAILED';
          if (!rec.wrongPassAuthFailed) {
            rec.failureDetails?.push(
              `wrong_pass_q80:${e instanceof StegoError ? e.code : String(e)}`
            );
          }
        }

        rec.stretchQ75Ok = (
          await checkTrans('stretch_q75', await transcodeJpegIndependent(embedded.output, 75, 'mozjpeg'))
        ).ok;
        rec.stretchWebpQ80Ok = (
          await checkTrans('stretch_webp_q80', await transcodeWebpQ80(embedded.output))
        ).ok;
      } catch (e) {
        rec.embedOk = false;
        rec.embedError = e instanceof StegoError ? `${e.code}: ${e.message}` : String(e);
      }

      if (rec.failureDetails && rec.failureDetails.length === 0) delete rec.failureDetails;
      trials.push(rec);
    }

    processed++;
    if (processed % 20 === 0 || processed === manifest.count) {
      const doneTrials = trials.length;
      const q80Pass = trials.filter((t) => t.q80Ok).length;
      const d85Pass = trials.filter((t) => t.doubleQ85Ok).length;
      const embFail = trials.filter((t) => !t.embedOk).length;
      console.log(
        `[Transport ${processed}/${manifest.count}] trials=${doneTrials} | embedFail=${embFail} | MozJPEG_Q80=${q80Pass}/${doneTrials} | 2xQ85=${d85Pass}/${doneTrials}`
      );
    }
  }

  const cleanP0 = realPhotoClean.map((x) => runPlaneChiSquareScore(x.buf, 0));
  const cleanRs = realPhotoClean.map((x) => computeRsAsymmetry(x.buf));
  const m7MultiDelta = (b: PixelBuffer) =>
    Math.max(
      computeM7DctPeriodicity(b, 16),
      computeM7DctPeriodicity(b, 24),
      computeM7DctPeriodicity(b, 40)
    );
  const cleanDct = realPhotoClean.map((x) => m7MultiDelta(x.buf));

  const m7Steg: Record<string, unknown> = {};
  for (const sz of [32, 512, 4096]) {
    const stegs = m7StegoBySize[sz];
    if (stegs.length === 0) continue;
    m7Steg[`${sz}B`] = {
      nStego: stegs.length,
      dctPeriodicity: bootstrapAucCi(cleanDct, stegs.map((b) => m7MultiDelta(b))),
      plane0PoV: bootstrapAucCi(cleanP0, stegs.map((b) => runPlaneChiSquareScore(b, 0))),
      rsSpatial: bootstrapAucCi(cleanRs, stegs.map((b) => computeRsAsymmetry(b)))
    };
  }

  const spatialSample = [...realPhotoClean.slice(0, 24), ...realPhotoClean.slice(24, 40)];
  const spCleanP0 = spatialSample.map((x) => runPlaneChiSquareScore(x.buf, 0));
  const spCleanP2 = spatialSample.map((x) => runPlaneChiSquareScore(x.buf, 2));
  const spCleanRs = spatialSample.map((x) => computeRsAsymmetry(x.buf));

  const m1GhostV2: Record<string, unknown> = {};
  const m4FringeV2: Record<string, unknown> = {};
  for (const occPct of [1, 5, 10, 25, 50]) {
    const gP0: number[] = [];
    const gRs: number[] = [];
    const fP0: number[] = [];
    const fP2: number[] = [];
    for (let i = 0; i < spatialSample.length; i++) {
      const buf = spatialSample[i].buf;
      const capBytes = Math.floor((buf.width * buf.height * 3) / 8) - 54;
      const payloadLen = Math.max(16, Math.floor((capBytes * occPct) / 100));
      const msg = deterministicAsciiPayload(payloadLen, `sp:${occPct}:${i}`);
      const g = await embedStegoAsync(buf, {
        mode: 'ghost',
        key: STRONG_PASS,
        message: msg,
        kdfIterations: 10_000
      });
      gP0.push(runPlaneChiSquareScore(g.output, 0));
      gRs.push(computeRsAsymmetry(g.output));

      const f = await embedStegoAsync(buf, {
        mode: 'fringe',
        key: STRONG_PASS,
        message: msg,
        slider: 3,
        kdfIterations: 10_000
      });
      fP0.push(runPlaneChiSquareScore(f.output, 0));
      fP2.push(runPlaneChiSquareScore(f.output, 2));
    }
    m1GhostV2[`${occPct}%`] = {
      n: spatialSample.length,
      plane0PoV: bootstrapAucCi(spCleanP0, gP0),
      rsSpatial: bootstrapAucCi(spCleanRs, gRs)
    };
    m4FringeV2[`${occPct}%`] = {
      n: spatialSample.length,
      plane0PoV: bootstrapAucCi(spCleanP0, fP0),
      plane2PoV: bootstrapAucCi(spCleanP2, fP2)
    };
  }

  function summarize(list: TrialRecord[]) {
    const n = list.length;
    const embedded = list.filter((t) => t.embedOk);
    const psnrs = embedded.map((t) => t.psnr ?? 0).sort((a, b) => a - b);
    const ssims = embedded.map((t) => t.ssim ?? 0).sort((a, b) => a - b);
    const mean = (arr: number[]) =>
      arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    return {
      totalTrials: n,
      embedOk: embedded.length,
      embedFail: n - embedded.length,
      tierCounts: {
        T0: embedded.filter((t) => t.tierUsed === 0).length,
        T1: embedded.filter((t) => t.tierUsed === 1).length,
        T2: embedded.filter((t) => t.tierUsed === 2).length
      },
      meanPsnr: Number(mean(psnrs).toFixed(2)),
      minPsnr: psnrs[0] ?? 0,
      meanSsim: Number(mean(ssims).toFixed(4)),
      minSsim: ssims[0] ?? 0,
      pngPass: list.filter((t) => t.pngOk).length,
      mozjpegQ95Pass: list.filter((t) => t.q95Ok).length,
      mozjpegQ90Pass: list.filter((t) => t.q90Ok).length,
      mozjpegQ85Pass: list.filter((t) => t.q85Ok).length,
      mozjpegQ80Pass: list.filter((t) => t.q80Ok).length,
      turboQ80Pass: list.filter((t) => t.turboQ80Ok).length,
      doubleQ85Pass: list.filter((t) => t.doubleQ85Ok).length,
      wrongPassAuthFailed: list.filter((t) => t.wrongPassAuthFailed).length,
      stretchMozjpegQ75Pass: list.filter((t) => t.stretchQ75Ok).length,
      stretchWebpQ80Pass: list.filter((t) => t.stretchWebpQ80Ok).length
    };
  }

  const byClass: Record<string, ReturnType<typeof summarize>> = {};
  for (const cls of [...new Set(trials.map((t) => t.contentClass))]) {
    byClass[cls] = summarize(trials.filter((t) => t.contentClass === cls));
  }
  const bySubSlice: Record<string, ReturnType<typeof summarize>> = {};
  for (const sl of [...new Set(trials.map((t) => t.subSlice))]) {
    bySubSlice[sl] = summarize(trials.filter((t) => t.subSlice === sl));
  }
  const byPayloadBytes: Record<string, ReturnType<typeof summarize>> = {};
  for (const sz of payloadSizes) {
    byPayloadBytes[`${sz}B`] = summarize(trials.filter((t) => t.payloadBytes === sz));
  }

  const failures = trials.filter(
    (t) =>
      !t.embedOk ||
      !t.pngOk ||
      !t.q95Ok ||
      !t.q90Ok ||
      !t.q85Ok ||
      !t.q80Ok ||
      !t.turboQ80Ok ||
      !t.doubleQ85Ok ||
      !t.wrongPassAuthFailed
  );

  const output = {
    generatedAt: new Date().toISOString(),
    elapsedSec: Number(((performance.now() - tStart) / 1000).toFixed(1)),
    corpusCount: manifest.count,
    overall: summarize(trials),
    byClass,
    bySubSlice,
    byPayloadBytes,
    requiredFailures: failures,
    steganalysis: {
      realPhotoCount: realPhotoClean.length,
      m7Deepwater: m7Steg,
      m1GhostV2,
      m4FringeV2
    }
  };

  writeFileSync(outJson, JSON.stringify(output, null, 2));
  console.log(`Saved real-corpus evaluation results to ${outJson}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
