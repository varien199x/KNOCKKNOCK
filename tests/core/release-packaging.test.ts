import { describe, expect, it } from 'vitest';
import {
  buildPosixZip,
  hardenStandaloneHtmlCsp,
  listZipEntryNames
} from '../../scripts/build-release.ts';

describe('Offline Release Packaging (POSIX ZIP & Standalone file:// CSP)', () => {
  it('normalizes Windows separators to POSIX forward slashes and never writes backslashes', () => {
    const zip = buildPosixZip([
      { name: 'index.html', data: Buffer.from('<!doctype html><html></html>') },
      { name: 'assets\\index-abc.js', data: Buffer.from('console.log("ok");') },
      { name: 'assets\\fonts\\jost.woff2', data: Buffer.from([1, 2, 3, 4]) },
      { name: 'docs\\protocol-v3.md', data: Buffer.from('# VG v3') }
    ]);

    const names = listZipEntryNames(zip);
    expect(names).toEqual([
      'index.html',
      'assets/index-abc.js',
      'assets/fonts/jost.woff2',
      'docs/protocol-v3.md'
    ]);
    for (const name of names) {
      expect(name).not.toContain('\\');
      expect(name.startsWith('/')).toBe(false);
    }
  });

  it('rejects path traversal entries in buildPosixZip', () => {
    expect(() =>
      buildPosixZip([{ name: '../evil.txt', data: Buffer.from('nope') }])
    ).toThrow(/Invalid ZIP entry path/i);
  });

  it('hashes inline standalone script with SHA-256 CSP and keeps connect-src none', () => {
    const sampleHtml = [
      '<!doctype html><html><head>',
      '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'wasm-unsafe-eval\'; connect-src \'none\';" />',
      '</head><body><script type="module">console.log("knockknock");</script></body></html>'
    ].join('');

    const hardened = hardenStandaloneHtmlCsp(sampleHtml);
    expect(hardened).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+' 'wasm-unsafe-eval'/);
    expect(hardened).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(hardened).toContain("connect-src 'none'");
    expect(hardened).toContain("font-src 'self' data:");
  });
});
