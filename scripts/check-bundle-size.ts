import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * EQ-05 & V3-DEEPWATER §11: Executable bundle size budget check.
 * - Core app + worker assets (loaded eagerly / on embed-decode): <= 350 KB gzipped.
 * - Lazy on-demand WASM codec chunks (e.g. libheif-bundle for non-Safari .heic decode):
 *   loaded ONLY when a user drops a HEIC/HEIF file and bounded separately at <= 800 KB gzipped.
 */
const ROOT = resolve(import.meta.dirname, '..');
const DIST = resolve(ROOT, 'dist');
const CORE_BUDGET_BYTES = 350 * 1024; // 350 KB gzipped
const LAZY_CODEC_BUDGET_BYTES = 800 * 1024; // 800 KB gzipped for on-demand libheif WASM
const LAZY_CODEC_PATTERN = /^libheif-bundle-.*\.js$/i;

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
    } else if (/\.(js|css|html)$/i.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

function main(): void {
  const files = walk(DIST);
  if (files.length === 0) {
    console.error('No built assets found in dist/. Run `npm run build` first.');
    process.exit(1);
  }

  let coreRaw = 0;
  let coreGzip = 0;
  let lazyRaw = 0;
  let lazyGzip = 0;

  for (const file of files) {
    const raw = readFileSync(file);
    const gz = gzipSync(raw, { level: 9 });
    const isLazyCodec = LAZY_CODEC_PATTERN.test(basename(file));
    if (isLazyCodec) {
      lazyRaw += raw.length;
      lazyGzip += gz.length;
    } else {
      coreRaw += raw.length;
      coreGzip += gz.length;
    }
    const tag = isLazyCodec ? ' [lazy on-demand]' : '';
    console.log(
      `  ${relative(DIST, file).padEnd(40)} raw=${(raw.length / 1024).toFixed(2).padStart(7)} KB  gzip=${(gz.length / 1024).toFixed(2).padStart(7)} KB${tag}`
    );
  }

  const corePct = ((coreGzip / CORE_BUDGET_BYTES) * 100).toFixed(1);
  console.log(
    `\nCore bundle: ${(coreRaw / 1024).toFixed(2)} KB raw | ${(coreGzip / 1024).toFixed(2)} KB gzipped (${corePct}% of 350.00 KB budget)`
  );
  if (lazyGzip > 0) {
    const lazyPct = ((lazyGzip / LAZY_CODEC_BUDGET_BYTES) * 100).toFixed(1);
    console.log(
      `Lazy HEIC codec: ${(lazyRaw / 1024).toFixed(2)} KB raw | ${(lazyGzip / 1024).toFixed(2)} KB gzipped (${lazyPct}% of 800.00 KB on-demand budget)`
    );
  }

  if (coreGzip > CORE_BUDGET_BYTES) {
    console.error(
      `FAIL: Gzipped core bundle (${(coreGzip / 1024).toFixed(2)} KB) exceeds 350 KB budget!`
    );
    process.exit(1);
  }
  if (lazyGzip > LAZY_CODEC_BUDGET_BYTES) {
    console.error(
      `FAIL: Gzipped lazy HEIC codec (${(lazyGzip / 1024).toFixed(2)} KB) exceeds 800 KB budget!`
    );
    process.exit(1);
  }
}

main();
