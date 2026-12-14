import { describe, expect, it } from 'vitest';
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
    embedStego(cover, { mode: 'ghost', key: 'warmup', message });
    await embedStegoAsync(cover, { mode: 'ghost', key: 'warmup', message });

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
      await embedStegoAsync(cover, { mode: 'ghost', key: `bench-v2-${i}`, message });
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
});
