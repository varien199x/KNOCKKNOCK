import { describe, expect, it } from 'vitest';
import { deriveVg3Keys, PRODUCTION_ARGON2_PARAMS, randomBytes } from '../../src/core/crypto/v3.ts';
import { decodeDeepwater, embedDeepwater } from '../../src/core/deepwater/codec.ts';
import { embedStego, embedStegoAsync } from '../../src/core/embed/index.ts';
import { extractBitPlane, type RgbChannel } from '../../src/core/forensics/bitplane.ts';
import { computeBaseDiff, renderAmplifiedDiff } from '../../src/core/forensics/diff.ts';
import type { PixelBuffer } from '../../src/core/types.ts';

function makeFastBuffer(width: number, height: number): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = (i >>> 2) & 0xff;
    data[i + 1] = ((i >>> 2) * 3) & 0xff;
    data[i + 2] = ((i >>> 2) * 7) & 0xff;
    data[i + 3] = 255;
  }
  return { width, height, data };
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

// E2: Shared CI runners experience CPU jitter; keep strict budgets locally and
// apply a 2.5x jitter headroom in CI while always logging full p50/p95 telemetry.
const CI_MULTIPLIER = process.env.CI ? 2.5 : 1.0;

describe('GATE-E: Performance Benchmarks (20-run p50/p95 + CI jitter tolerance)', () => {
  it('2048x2048 Ghost Byte (VG v1 + VG v2 600k KDF): 20-run p50 < 300 ms and p95 < 3000 ms', async () => {
    const cover = makeFastBuffer(2048, 2048);
    const message = 'Performance benchmark payload for 2048x2048 Ghost Byte latency gate.';

    // Warm up JIT
    const strongBenchKey = 'amber-falcon-quartz-velvet-84';
    embedStego(cover, { mode: 'ghost', key: 'warmup', message });
    await embedStegoAsync(cover, { mode: 'ghost', key: strongBenchKey, message });

    const runs = 20;
    const v1Times: number[] = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      embedStego(cover, { mode: 'ghost', key: `bench-v1-${i}`, message });
      v1Times.push(performance.now() - t0);
    }
    v1Times.sort((a, b) => a - b);
    const v1P50 = percentile(v1Times, 50);
    const v1P95 = percentile(v1Times, 95);

    const v2Runs = 10;
    const v2Times: number[] = [];
    for (let i = 0; i < v2Runs; i++) {
      const t0 = performance.now();
      await embedStegoAsync(cover, {
        mode: 'ghost',
        key: `${strongBenchKey}-${i}`,
        message
      });
      v2Times.push(performance.now() - t0);
    }
    v2Times.sort((a, b) => a - b);
    const v2P50 = percentile(v2Times, 50);
    const v2P95 = percentile(v2Times, 95);

    console.info(
      `[GATE-E] 2048x2048 Ghost Byte | VG v1 (n=${runs}): p50=${v1P50.toFixed(1)}ms p95=${v1P95.toFixed(1)}ms | VG v2 600k KDF (n=${v2Runs}): p50=${v2P50.toFixed(1)}ms p95=${v2P95.toFixed(1)}ms`
    );

    expect(v1P50).toBeLessThan(300 * CI_MULTIPLIER);
    expect(v1P95).toBeLessThan(3000 * CI_MULTIPLIER);
    expect(v2P50).toBeLessThan(300 * CI_MULTIPLIER);
    expect(v2P95).toBeLessThan(3000 * CI_MULTIPLIER);
  });

  it('all 12 Bit-Plane Inspector renders (R/G/B × bits 0..3) at 1400x1400 complete in < 50 ms each', () => {
    const img = makeFastBuffer(1400, 1400);
    const scratch = new Uint8ClampedArray(img.data.length);

    extractBitPlane(img, 0, 0, scratch);

    for (const ch of [0, 1, 2] as RgbChannel[]) {
      for (let bit = 0; bit <= 3; bit++) {
        const t0 = performance.now();
        extractBitPlane(img, ch, bit, scratch);
        const dt = performance.now() - t0;
        expect(dt).toBeLessThan(50 * CI_MULTIPLIER);
      }
    }
  });

  it('cached Forensic Diff gain re-render at 1400x1400 completes in < 32 ms (AC-05.2)', () => {
    const cover = makeFastBuffer(1400, 1400);
    const embedded = embedStego(cover, {
      mode: 'ghost',
      key: 'diff-perf',
      message: 'Diff render timing test'
    });
    const cache = computeBaseDiff(cover, embedded.output);
    const scratch = new Uint8ClampedArray(cover.data.length);

    renderAmplifiedDiff(cache, 16, scratch);

    const t0 = performance.now();
    renderAmplifiedDiff(cache, 48, scratch);
    const dt = performance.now() - t0;
    expect(dt).toBeLessThan(32 * CI_MULTIPLIER);
  });

  it('V3-DEEPWATER §11: Argon2id (64 MiB) <= 1.5s, M7 1 MP embed (excl. KDF) <= 3s, decode <= 2s', async () => {
    const cover1Mp = makeFastBuffer(1024, 1024);
    const pass = 'obsidian-kestrel-harbor-quartz-59';
    const salt = randomBytes(16);
    const msg = 'M7 Deepwater 1 MP production performance benchmark payload.';

    // Warm up Argon2id WASM & DCT JIT
    const preKeys = await deriveVg3Keys(pass, salt, PRODUCTION_ARGON2_PARAMS);
    await embedDeepwater(cover1Mp, {
      mode: 'deepwater',
      key: pass,
      message: msg,
      robustProfile: 'ROBUST_Q80',
      salt
    });

    const kdfTimes: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      await deriveVg3Keys(`${pass}-${i}`, salt, PRODUCTION_ARGON2_PARAMS);
      kdfTimes.push(performance.now() - t0);
    }
    kdfTimes.sort((a, b) => a - b);
    const kdfP50 = percentile(kdfTimes, 50);
    const kdfP95 = percentile(kdfTimes, 95);

    const embedTotalTimes: number[] = [];
    let lastOut = cover1Mp;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const res = await embedDeepwater(cover1Mp, {
        mode: 'deepwater',
        key: pass,
        message: msg,
        robustProfile: 'ROBUST_Q80',
        salt
      });
      embedTotalTimes.push(performance.now() - t0);
      lastOut = res.output;
    }
    embedTotalTimes.sort((a, b) => a - b);
    const embedTotalP95 = percentile(embedTotalTimes, 95);
    const embedExclKdfP95 = Math.max(0, embedTotalP95 - kdfP50);

    const decodeTimes: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const dec = await decodeDeepwater(lastOut, pass, { preDerivedKeys: preKeys });
      decodeTimes.push(performance.now() - t0);
      expect(dec.text).toBe(msg);
    }
    decodeTimes.sort((a, b) => a - b);
    const decodeP95 = percentile(decodeTimes, 95);

    console.info(
      `[V3 §11 Perf] Argon2id 64MiB p95=${kdfP95.toFixed(1)}ms | M7 1MP embed total p95=${embedTotalP95.toFixed(1)}ms (excl. KDF=${embedExclKdfP95.toFixed(1)}ms, incl. Q80 self-check) | M7 1MP decode (excl. KDF) p95=${decodeP95.toFixed(1)}ms`
    );

    expect(kdfP95).toBeLessThan(1500 * CI_MULTIPLIER);
    expect(embedExclKdfP95).toBeLessThan(3000 * CI_MULTIPLIER);
    expect(decodeP95).toBeLessThan(2000 * CI_MULTIPLIER);
  });
});
