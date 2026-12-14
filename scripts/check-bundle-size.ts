import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * EQ-05: Executable bundle size budget check (PRD §2: <= 350 KB gzipped excluding fonts).
 * Walks dist/, sums gzipped bytes across all JS/CSS/HTML assets, prints breakdown,
 * and exits non-zero if budget is exceeded.
 */
const ROOT = resolve(import.meta.dirname, '..');
const DIST = resolve(ROOT, 'dist');
const BUDGET_BYTES = 350 * 1024; // 350 KB gzipped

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

  let totalRaw = 0;
  let totalGzip = 0;

  for (const file of files) {
    const raw = readFileSync(file);
    const gz = gzipSync(raw, { level: 9 });
    totalRaw += raw.length;
    totalGzip += gz.length;
    console.log(
      `  ${relative(DIST, file).padEnd(40)} raw=${(raw.length / 1024).toFixed(2).padStart(7)} KB  gzip=${(gz.length / 1024).toFixed(2).padStart(7)} KB`
    );
  }

  const pct = ((totalGzip / BUDGET_BYTES) * 100).toFixed(1);
  console.log(
    `\nTotal bundle: ${(totalRaw / 1024).toFixed(2)} KB raw | ${(totalGzip / 1024).toFixed(2)} KB gzipped (${pct}% of 350.00 KB budget)`
  );

  if (totalGzip > BUDGET_BYTES) {
    console.error(
      `FAIL: Gzipped bundle (${(totalGzip / 1024).toFixed(2)} KB) exceeds 350 KB budget!`
    );
    process.exit(1);
  }
}

main();
