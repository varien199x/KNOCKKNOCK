import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = resolve(ROOT, 'dist');
const DIST_STANDALONE = resolve(ROOT, 'dist-standalone');
const RELEASE_DIR = resolve(ROOT, 'release');

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Buffer;
}

/**
 * Pure-Node POSIX ZIP builder.
 * Always writes forward-slash (`/`) entry names with Unix permissions and UTF-8 flags,
 * preventing Windows backslash (`assets\...`) corruption on Linux/macOS extractors.
 */
export function buildPosixZip(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const posixName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!posixName || posixName.includes('\\') || posixName.includes('..')) {
      throw new Error(`Invalid ZIP entry path: "${entry.name}"`);
    }
    const nameBuf = Buffer.from(posixName, 'utf8');
    const uncompressed = entry.data;
    const compressed = deflateRawSync(uncompressed, { level: 9 });
    const useDeflate = compressed.length < uncompressed.length;
    const payload = useDeflate ? compressed : uncompressed;
    const method = useDeflate ? 8 : 0;
    const checksum = crc32(uncompressed);

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10); // mod time
    lfh.writeUInt16LE(0x5d90, 12); // deterministic mod date
    lfh.writeUInt32LE(checksum, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(uncompressed.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    localParts.push(lfh, nameBuf, payload);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(0x0314, 4); // version made by: Unix (3) + ZIP 2.0 (20)
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x5d90, 14);
    cdh.writeUInt32LE(checksum, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(uncompressed.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file rw-r--r--
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Parses the ZIP central directory and returns every entry path verbatim.
 * Used to assert zero Windows backslashes (`\`) ever enter a release ZIP.
 */
export function listZipEntryNames(zipBuf: Buffer): string[] {
  // Locate End of Central Directory record
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP: missing EOCD signature');

  const count = zipBuf.readUInt16LE(eocdOffset + 10);
  let pos = zipBuf.readUInt32LE(eocdOffset + 16);
  const names: string[] = [];

  for (let i = 0; i < count; i++) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory entry at offset ${pos}`);
    }
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    names.push(zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8'));
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

/**
 * Rewrites the CSP meta tag in the single-file standalone HTML so the inlined `<script type="module">`
 * is authorized via its exact SHA-256 hash (no `'unsafe-inline'` for scripts) and inlined WOFF2
 * fonts load via `data:`, while preserving `connect-src 'none'`.
 */
export function hardenStandaloneHtmlCsp(html: string): string {
  const scriptMatches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  const hashes: string[] = [];
  for (const m of scriptMatches) {
    const body = m[1];
    if (body.length > 0) {
      const digest = createHash('sha256').update(body, 'utf8').digest('base64');
      hashes.push(`'sha256-${digest}'`);
    }
  }
  if (hashes.length === 0) {
    throw new Error('Standalone HTML contains no inline script block to hash for CSP');
  }

  const standaloneCsp = [
    `default-src 'self'`,
    `script-src ${hashes.join(' ')} 'wasm-unsafe-eval'`,
    `worker-src 'self' blob:`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self' data:`,
    `connect-src 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'none'`
  ].join('; ') + ';';

  const replaced = html.replace(
    /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]+)("\s*\/?>)/i,
    `$1${standaloneCsp}$3`
  );
  if (replaced === html) {
    throw new Error('Failed to update Content-Security-Policy meta tag in standalone HTML');
  }
  return replaced;
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out.sort();
}

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function runReleaseBuild(): void {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string };
  const version = pkg.version;

  console.log(`Building KNOCKKNOCK (SPECTRE//STEGO) v${version} release artifacts...`);
  execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  execSync('npm run check:bundle', { cwd: ROOT, stdio: 'inherit' });
  execSync('npm run build:standalone', { cwd: ROOT, stdio: 'inherit' });

  mkdirSync(RELEASE_DIR, { recursive: true });

  // 1. Standalone single-file HTML (works directly via file:// double-click, zero server!)
  const rawStandalone = readFileSync(resolve(DIST_STANDALONE, 'index.html'), 'utf8');
  const hardenedStandalone = hardenStandaloneHtmlCsp(rawStandalone);
  const standaloneName = `knockknock-v${version}-standalone.html`;
  const standalonePath = resolve(RELEASE_DIR, standaloneName);
  const standaloneBuf = Buffer.from(hardenedStandalone, 'utf8');
  writeFileSync(standalonePath, standaloneBuf);

  // 2. Strict POSIX offline ZIP (`assets/...` with forward slashes only!)
  const offlineReadme = [
    `KNOCKKNOCK (SPECTRE//STEGO) v${version} — Offline Static Bundle`,
    '==============================================================',
    '',
    '100% local, zero-network steganography (connect-src: none).',
    '',
    'HOW TO RUN OFFLINE:',
    '',
    'Option A — No server required (recommended for USB / air-gapped use):',
    `  Download ${standaloneName} from the GitHub Release page and double-click it`,
    '  directly in Chrome, Firefox, Edge, or Safari (works over file://).',
    '',
    'Option B — Run this unzipped multi-file folder via a local HTTP server:',
    '  Browsers block ES module <script src="./assets/..."> over file:// due to CORS.',
    '  Serve this folder locally with any static server:',
    '    python3 -m http.server 8080',
    '  or:',
    '    npx serve .',
    '  Then open http://127.0.0.1:8080 in your browser.',
    ''
  ].join('\n');

  const entries: ZipEntryInput[] = [];
  for (const full of walkFiles(DIST)) {
    const rel = relative(DIST, full).replace(/\\/g, '/');
    entries.push({ name: rel, data: readFileSync(full) });
  }
  entries.push({ name: 'README-OFFLINE.txt', data: Buffer.from(offlineReadme, 'utf8') });
  entries.push({ name: 'LICENSE', data: readFileSync(resolve(ROOT, 'LICENSE')) });
  entries.push({ name: 'docs/protocol-v3.md', data: readFileSync(resolve(ROOT, 'docs/protocol-v3.md')) });
  entries.push({ name: 'docs/limitations.md', data: readFileSync(resolve(ROOT, 'docs/limitations.md')) });

  const zipBuf = buildPosixZip(entries);
  const zipName = `knockknock-v${version}-offline.zip`;
  const zipPath = resolve(RELEASE_DIR, zipName);
  writeFileSync(zipPath, zipBuf);

  // Self-verify the written ZIP central directory: ZERO Windows backslashes allowed!
  const verifiedNames = listZipEntryNames(zipBuf);
  const badPaths = verifiedNames.filter((n) => n.includes('\\') || n.startsWith('/'));
  if (badPaths.length > 0) {
    throw new Error(`FATAL: Non-POSIX paths detected in release ZIP: ${badPaths.join(', ')}`);
  }
  if (!verifiedNames.includes('index.html') || !verifiedNames.some((n) => n.startsWith('assets/'))) {
    throw new Error(`FATAL: Expected index.html and assets/* in ZIP, found: ${verifiedNames.join(', ')}`);
  }

  // 3. SHA256SUMS.txt
  const sums = [
    `${sha256Hex(standaloneBuf)}  ${standaloneName}`,
    `${sha256Hex(zipBuf)}  ${zipName}`,
    ''
  ].join('\n');
  writeFileSync(resolve(RELEASE_DIR, 'SHA256SUMS.txt'), sums, 'utf8');

  console.log('\nRelease artifacts built and verified:');
  console.log(`  ${standaloneName.padEnd(38)} ${(standaloneBuf.length / 1024).toFixed(1)} KB`);
  console.log(`  ${zipName.padEnd(38)} ${(zipBuf.length / 1024).toFixed(1)} KB (${verifiedNames.length} POSIX entries, 0 backslashes)`);
  console.log('  SHA256SUMS.txt:\n' + sums.trimEnd());
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-release.ts')) {
  runReleaseBuild();
}
