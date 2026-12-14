import { describe, expect, it } from 'vitest';
import { embedStego } from '../../src/core/embed/index.ts';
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

describe('GATE-E: Performance Benchmarks (§2, AC-04.1, AC-05.2, AC-06.1)', () => {
  it('2048x2048 Ghost Byte embed: median < 300 ms and p95 < 3000 ms', () => {
    const cover = makeFastBuffer(2048, 2048);
    const message = 'Performance benchmark payload for 2048x2048 Ghost Byte median latency gate.';

    // Warm up JIT once
    embedStego(cover, { mode: 'ghost', key: 'warmup', message });

    const runs = 5;
    const times: number[] = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      embedStego(cover, { mode: 'ghost', key: `bench-${i}`, message });
      times.push(performance.now() - t0);
    }

    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    const p95 = times[times.length - 1];

    expect(median).toBeLessThan(300);
    expect(p95).toBeLessThan(3000);
  });

  it('all 12 Bit-Plane Inspector renders (R/G/B × bits 0..3) at 1400x1400 complete in < 50 ms each', () => {
    const img = makeFastBuffer(1400, 1400);
    const scratch = new Uint8ClampedArray(img.data.length);

    // Warm up JIT
    extractBitPlane(img, 0, 0, scratch);

    for (const ch of [0, 1, 2] as RgbChannel[]) {
      for (let bit = 0; bit <= 3; bit++) {
        const t0 = performance.now();
        extractBitPlane(img, ch, bit, scratch);
        const dt = performance.now() - t0;
        expect(dt).toBeLessThan(50);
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

    // Warm up
    renderAmplifiedDiff(cache, 16, scratch);

    const t0 = performance.now();
    renderAmplifiedDiff(cache, 48, scratch);
    const dt = performance.now() - t0;
    expect(dt).toBeLessThan(32);
  });
});
