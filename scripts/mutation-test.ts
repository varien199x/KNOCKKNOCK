import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Executable Mutation Testing Runner for src/core/ (PRD §10: mutation score >= 65%).
 * Applies targeted semantic mutations across critical core files, executes the fast
 * core + gate test suite per mutant, restores the original file unconditionally,
 * and asserts killed/total >= 65%.
 */
const ROOT = resolve(import.meta.dirname, '..');

interface MutantSpec {
  id: string;
  file: string;
  target: string;
  replacement: string;
}

const MUTANTS: MutantSpec[] = [
  {
    id: 'prng-fnv-prime',
    file: 'src/core/prng.ts',
    target: 'hash = Math.imul(hash, 0x01000193);',
    replacement: 'hash = Math.imul(hash, 0x01000195);'
  },
  {
    id: 'prng-mulberry-step',
    file: 'src/core/prng.ts',
    target: 'state = (state + 0x6d2b79f5) | 0;',
    replacement: 'state = (state + 0x6d2b79f4) | 0;'
  },
  {
    id: 'chacha20-rounds',
    file: 'src/core/crypto/chacha20.ts',
    target: 'for (let round = 0; round < 10; round++) {',
    replacement: 'for (let round = 0; round < 9; round++) {'
  },
  {
    id: 'chacha20-rotl',
    file: 'src/core/crypto/chacha20.ts',
    target: 'return ((v << n) | (v >>> (32 - n))) >>> 0;',
    replacement: 'return ((v << n) | (v >>> (31 - n))) >>> 0;'
  },
  {
    id: 'vg2-header-aad',
    file: 'src/core/crypto/v2.ts',
    target: 'additionalData: new Uint8Array(salt),',
    replacement: 'additionalData: new Uint8Array(16),'
  },
  {
    id: 'vg2-version-check',
    file: 'src/core/crypto/v2.ts',
    target: 'innerHeader[2] !== VG_VERSION_2',
    replacement: 'false'
  },
  {
    id: 'header-magic-check',
    file: 'src/core/codec/header.ts',
    target: 'if (headerBytes[0] !== VG_MAGIC_0 || headerBytes[1] !== VG_MAGIC_1)',
    replacement: 'if (headerBytes[0] !== VG_MAGIC_0 && headerBytes[1] !== VG_MAGIC_1)'
  },
  {
    id: 'header-zero-length-guard',
    file: 'src/core/codec/header.ts',
    target: 'if (payloadLength === 0 || payloadLength > VG_MAX_PAYLOAD_BYTES)',
    replacement: 'if (payloadLength > VG_MAX_PAYLOAD_BYTES)'
  },
  {
    id: 'utf8-bom-strip',
    file: 'src/core/codec/header.ts',
    target: 'ignoreBOM: true',
    replacement: 'ignoreBOM: false'
  },
  {
    id: 'xor-mask-bypass',
    file: 'src/core/codec/mask.ts',
    target: 'out[i] = input[i] ^ ksByte;',
    replacement: 'out[i] = input[i];'
  },
  {
    id: 'bitplane-write-clear',
    file: 'src/core/embed/bitplane-io.ts',
    target: 'data[slot] = (data[slot] & clearMask) | (bit << plane);',
    replacement: 'data[slot] = data[slot] | (bit << plane);'
  },
  {
    id: 'sobel-lsb-mask',
    file: 'src/core/edges/sobel.ts',
    target: 'const r = data[off] & 0xfe;',
    replacement: 'const r = data[off];'
  },
  {
    id: 'mask-2bpp-stretch',
    file: 'src/core/decode/mask.ts',
    target: 'out[i] = Math.round((((data[i] & 3) << 6) * 255) / 192);',
    replacement: 'out[i] = (data[i] & 3) << 6;'
  },
  {
    id: 'chisquare-threshold',
    file: 'src/core/forensics/chisquare.ts',
    target: "classification: pValue >= 0.01 ? 'embedded' : 'natural'",
    replacement: "classification: pValue >= 0.99 ? 'embedded' : 'natural'"
  },
  {
    id: 'order-skip-alpha',
    file: 'src/core/codec/order.ts',
    target: 'currentPixelBase = valJ * 4;',
    replacement: 'currentPixelBase = valJ * 3;'
  },
  {
    id: 'passphrase-min-length',
    file: 'src/core/crypto/passphrase.ts',
    target: 'if (chars.length < MIN_PASSPHRASE_LENGTH) {',
    replacement: 'if (chars.length < 2) {'
  },
  {
    id: 'passphrase-entropy-guard',
    file: 'src/core/crypto/passphrase.ts',
    target: 'if (estimatedBits < MIN_PASSPHRASE_ENTROPY_BITS) {',
    replacement: 'if (estimatedBits < 4) {'
  },
  {
    id: 'vg3-hkdf-info-salt',
    file: 'src/core/crypto/v3.ts',
    target: 'salt: new Uint8Array(salt),',
    replacement: 'salt: new Uint8Array(16),'
  },
  {
    id: 'vg3-outer-meta-version',
    file: 'src/core/crypto/v3.ts',
    target: 'raw[2] = VG_VERSION_3;',
    replacement: 'raw[2] = 0x09;'
  },
  {
    id: 'dct-luma-coeff',
    file: 'src/core/deepwater/dct.ts',
    target: 'y[p] = 0.299 * r + 0.587 * g + 0.114 * b;',
    replacement: 'y[p] = 0.5 * r + 0.25 * g + 0.25 * b;'
  },
  {
    id: 'rs-syndrome-check',
    file: 'src/core/deepwater/reed-solomon.ts',
    target: 'if (synd[i] !== 0) return false;',
    replacement: 'if (synd[i] === 0xff) return false;'
  },
  {
    id: 'qim-quantize-bit1',
    file: 'src/core/deepwater/codec.ts',
    target: 'return twoDelta * Math.round((p - delta) / twoDelta) + delta;',
    replacement: 'return twoDelta * Math.round(p / twoDelta);'
  },
  {
    id: 'selfcheck-quant-bypass',
    file: 'src/core/deepwater/selfcheck.ts',
    target: 'coeffs[i] = Math.round(coeffs[i] / q) * q;',
    replacement: 'coeffs[i] = coeffs[i] * 0;'
  }
];

function runFastTests(): boolean {
  const res = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    [
      'vitest',
      'run',
      'tests/core/protocol.test.ts',
      'tests/core/vg2-crypto.test.ts',
      'tests/core/vg3-deepwater.test.ts',
      'tests/gates/gate-c-scanner.test.ts',
      'tests/gates/gate-d-edge-stability.test.ts',
      'tests/gates/gate-g-fuzz.test.ts',
      'tests/gates/gate-i-golden.test.ts'
    ],
    { cwd: ROOT, stdio: 'pipe' }
  );
  return res.status === 0;
}

function main(): void {
  let killed = 0;
  const survived: string[] = [];

  for (const mutant of MUTANTS) {
    const absPath = resolve(ROOT, mutant.file);
    const original = readFileSync(absPath, 'utf-8');
    if (!original.includes(mutant.target)) {
      throw new Error(`Mutant ${mutant.id}: target string not found in ${mutant.file}`);
    }
    const mutated = original.replace(mutant.target, mutant.replacement);
    try {
      writeFileSync(absPath, mutated, 'utf-8');
      const passed = runFastTests();
      if (passed) {
        survived.push(mutant.id);
        console.log(`  [SURVIVED] ${mutant.id} (${mutant.file})`);
      } else {
        killed++;
        console.log(`  [KILLED]   ${mutant.id} (${mutant.file})`);
      }
    } finally {
      writeFileSync(absPath, original, 'utf-8');
    }
  }

  const score = (killed / MUTANTS.length) * 100;
  console.log(
    `\nMutation Score on src/core/: ${killed}/${MUTANTS.length} (${score.toFixed(1)}%) — threshold >= 65.0%`
  );
  if (survived.length > 0) {
    console.log(`Survived mutants: ${survived.join(', ')}`);
  }
  if (score < 65) {
    process.exit(1);
  }
}

main();
