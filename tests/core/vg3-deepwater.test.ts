import { execFileSync } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import {
  assessPassphraseStrength,
  assertStrongPassphrase,
  generateStrongPassphrase
} from '../../src/core/crypto/passphrase.ts';
import {
  computeDeepwaterCapacity,
  embedDeepwater,
  qimDecode,
  qimQuantize
} from '../../src/core/deepwater/codec.ts';
import { dct8x8, idct8x8 } from '../../src/core/deepwater/dct.ts';
import { rsDecode, rsDecodeWithConfidence, rsEncode } from '../../src/core/deepwater/reed-solomon.ts';
import { decodeAutoAsync, decodeStegoAsync } from '../../src/core/decode/index.ts';
import { embedStego, embedStegoAsync } from '../../src/core/embed/index.ts';
import { StegoError } from '../../src/core/types.ts';
import { makeNaturalCover } from '../helpers/synthetic.ts';
import { transcodeJpegIndependent } from '../helpers/transport.ts';

const ROOT = resolve(import.meta.dirname, '..', '..');
const STRONG_KEY = 'amber-falcon-quartz-velvet-84';

describe('Track B & C: VG v3 Cryptography, DCT/QIM, Reed-Solomon & Unified Decode', () => {
  it('enforces mandatory passphrase strength in both core APIs and generator (V3 §4.3)', async () => {
    const weakInputs = ['', '   ', 'password', 'password1234', '123456789012', 'aaaaaaaaaaaa', 'short1!'];
    for (const bad of weakInputs) {
      expect(assessPassphraseStrength(bad).valid).toBe(false);
      expect(() => assertStrongPassphrase(bad)).toThrowError(StegoError);
    }

    const generated = generateStrongPassphrase();
    expect(assessPassphraseStrength(generated).valid).toBe(true);
    expect(assessPassphraseStrength(generated).estimatedBits).toBeGreaterThanOrEqual(48);

    const cover = makeNaturalCover(256, 256, 12);
    await expect(
      embedStegoAsync(cover, { mode: 'deepwater', key: '', message: 'secret' })
    ).rejects.toMatchObject({ code: 'WEAK_PASSPHRASE' });

    await expect(
      embedStegoAsync(cover, { mode: 'ghost', key: 'password1234', message: 'secret' })
    ).rejects.toMatchObject({ code: 'WEAK_PASSPHRASE' });
  });

  it('DCT/IDCT satisfies exact invertibility and Parseval energy conservation (< 1e-11)', () => {
    const block = new Float64Array(64);
    for (let i = 0; i < 64; i++) block[i] = ((i * 37) % 255) - 128;

    const coeffs = dct8x8(block);
    const recon = idct8x8(coeffs);

    let maxErr = 0;
    let spatialEnergy = 0;
    let freqEnergy = 0;
    for (let i = 0; i < 64; i++) {
      maxErr = Math.max(maxErr, Math.abs(recon[i] - block[i]));
      spatialEnergy += block[i] * block[i];
      freqEnergy += coeffs[i] * coeffs[i];
    }
    expect(maxErr).toBeLessThan(1e-11);
    expect(Math.abs(spatialEnergy - freqEnergy)).toBeLessThan(1e-9);
  });

  it('QIM quantization and boundary confidence obey exact decision margins', () => {
    const delta = 16;
    for (const bit of [0, 1]) {
      for (const p of [-93.2, -17.4, 0, 11.7, 54.8]) {
        const q = qimQuantize(p, bit, delta);
        const decExact = qimDecode(q, delta);
        expect(decExact.bit).toBe(bit);
        expect(decExact.confidence).toBeCloseTo(1.0, 10);

        // Noise within ±0.45 * delta survives with positive confidence
        const decNoisy = qimDecode(q + 0.4 * delta, delta);
        expect(decNoisy.bit).toBe(bit);
        expect(decNoisy.confidence).toBeCloseTo(0.2, 5);
      }
    }
  });

  it('Reed-Solomon GF(256) hits exact error limit t, erasure limit 2t, mixed 2e+v<=nsym, and rejects overflow', () => {
    const data = new Uint8Array(64);
    for (let i = 0; i < data.length; i++) data[i] = (i * 19 + 7) & 0xff;
    const nsym = 32; // t = 16 errors, or 32 erasures
    const cw = rsEncode(data, nsym);

    // 1. Exact error limit: 16 corrupted bytes
    const err16 = new Uint8Array(cw);
    for (let i = 0; i < 16; i++) err16[i * 5] ^= 0x55;
    const dec16 = rsDecode(err16, nsym);
    expect(dec16).not.toBeNull();
    expect(dec16!.data).toEqual(data);
    expect(dec16!.correctedErrors).toBe(16);

    // 2. Overflow: 17 unknown errors -> MUST return null (never silently miscorrect!)
    const err17 = new Uint8Array(err16);
    err17[90] ^= 0xaa;
    expect(rsDecode(err17, nsym)).toBeNull();

    // 3. Exact erasure limit: 32 known erasures -> 100% recovery!
    const erase32 = new Uint8Array(cw);
    const ePos: number[] = [];
    for (let i = 0; i < 32; i++) {
      const p = i * 3;
      erase32[p] ^= 0xff;
      ePos.push(p);
    }
    const decErase = rsDecode(erase32, nsym, ePos);
    expect(decErase).not.toBeNull();
    expect(decErase!.data).toEqual(data);

    // 4. Confidence-assisted erasure recovery with 24 damaged low-confidence bytes
    const damaged24 = new Uint8Array(cw);
    const confs = new Float64Array(cw.length).fill(0.95);
    for (let i = 0; i < 24; i++) {
      damaged24[i * 2] ^= 0x3c;
      confs[i * 2] = 0.05;
    }
    const decConf = rsDecodeWithConfidence(damaged24, nsym, confs);
    expect(decConf).not.toBeNull();
    expect(decConf!.data).toEqual(data);
  });

  it('Unified decodeAutoAsync detects VG v3, VG v2 (Ghost/Fringe/Edge), and VG v1 without mode hints (§5.1)', async () => {
    const cover = makeNaturalCover(256, 256, 777);

    // 1. VG v3 M7 Deepwater
    const v3 = await embedStegoAsync(cover, {
      mode: 'deepwater',
      key: STRONG_KEY,
      message: 'Auto-detected VG v3 Deepwater 🔐'
    });
    const decV3 = await decodeAutoAsync(v3.output, STRONG_KEY);
    expect(decV3.kind).toBe('text');
    if (decV3.kind === 'text') {
      expect(decV3.protocolVersion).toBe('v3');
      expect(decV3.mode).toBe('deepwater');
      expect(decV3.authenticated).toBe(true);
      expect(decV3.text).toBe('Auto-detected VG v3 Deepwater 🔐');
    }

    // Wrong key on VG v3 MUST fail with AUTH_FAILED (never silently downgrade to v2/v1!)
    await expect(decodeAutoAsync(v3.output, 'wrong-passphrase-that-is-long-99')).rejects.toMatchObject({
      code: 'AUTH_FAILED'
    });

    // 2. VG v2 Spectral Fringe (plane 2)
    const v2Fringe = await embedStegoAsync(cover, {
      mode: 'fringe',
      key: STRONG_KEY,
      message: 'Auto-detected VG v2 Fringe'
    });
    const decV2 = await decodeAutoAsync(v2Fringe.output, STRONG_KEY);
    expect(decV2.kind).toBe('text');
    if (decV2.kind === 'text') {
      expect(decV2.protocolVersion).toBe('v2');
      expect(decV2.mode).toBe('fringe');
      expect(decV2.authenticated).toBe(true);
      expect(decV2.text).toBe('Auto-detected VG v2 Fringe');
    }

    // 3. VG v1 Legacy Edge Camo
    const v1Edge = embedStego(cover, {
      mode: 'edge',
      key: STRONG_KEY,
      message: 'Auto-detected VG v1 legacy Edge'
    });
    const decV1 = await decodeAutoAsync(v1Edge.output, STRONG_KEY);
    expect(decV1.kind).toBe('text');
    if (decV1.kind === 'text') {
      expect(decV1.protocolVersion).toBe('v1');
      expect(decV1.mode).toBe('edge');
      expect(decV1.authenticated).toBe(false);
      expect(decV1.text).toBe('Auto-detected VG v1 legacy Edge');
    }
  });

  it('rejects unsuitable small covers and oversize payloads cleanly with ZERO fallback to LSB (§3.6)', async () => {
    const tiny = makeNaturalCover(96, 96, 5);
    expect(computeDeepwaterCapacity(96, 96, 'ROBUST_Q80').suitable).toBe(false);
    await expect(
      embedDeepwater(tiny, { mode: 'deepwater', key: STRONG_KEY, message: 'hi' })
    ).rejects.toMatchObject({ code: 'ROBUST_COVER_UNSUITABLE' });

    const medium = makeNaturalCover(256, 256, 6);
    const cap = computeDeepwaterCapacity(256, 256, 'ROBUST_Q80');
    expect(cap.suitable).toBe(true);
    await expect(
      embedDeepwater(medium, {
        mode: 'deepwater',
        key: STRONG_KEY,
        message: 'A'.repeat(cap.maxPayloadBytes + 1)
      })
    ).rejects.toMatchObject({ code: 'ROBUST_CAPACITY_EXCEEDED' });
  });

  it('VG v3 deterministic vectors decode identically in independent Python implementation after MozJPEG Q80 4:2:0 (§16)', async () => {
    const p = PNG.sync.read(readFileSync(resolve(ROOT, 'fixtures', 'parrot.png')));
    const cover = { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) };
    const msg = 'Cross-implementation VG v3 vector — MozJPEG Q80 4:2:0 🔐 日本語';

    const fixedSalt = new Uint8Array(16).fill(0x42);
    const fixedHdrNonce = new Uint8Array(12).fill(0x11);
    const fixedMsgNonce = new Uint8Array(12).fill(0x22);

    const run1 = await embedDeepwater(cover, {
      mode: 'deepwater',
      key: STRONG_KEY,
      message: msg,
      robustProfile: 'ROBUST_Q80',
      salt: fixedSalt,
      headerNonce: fixedHdrNonce,
      payloadNonce: fixedMsgNonce
    });
    const run2 = await embedDeepwater(cover, {
      mode: 'deepwater',
      key: STRONG_KEY,
      message: msg,
      robustProfile: 'ROBUST_Q80',
      salt: fixedSalt,
      headerNonce: fixedHdrNonce,
      payloadNonce: fixedMsgNonce
    });
    // Deterministic given explicit salt/nonces
    expect(run1.output.data).toEqual(run2.output.data);

    // Transcode through independent native MozJPEG Q80 4:2:0
    const rgb = Buffer.allocUnsafe(cover.width * cover.height * 3);
    for (let i = 0, s = 0, d = 0; i < cover.width * cover.height; i++, s += 4, d += 3) {
      rgb[d] = run1.output.data[s];
      rgb[d + 1] = run1.output.data[s + 1];
      rgb[d + 2] = run1.output.data[s + 2];
    }
    const jpgPath = join(tmpdir(), `spectre-v3-crossval-${Date.now()}.jpg`);
    try {
      const jpgBytes = await sharp(rgb, {
        raw: { width: cover.width, height: cover.height, channels: 3 }
      })
        .jpeg({ quality: 80, chromaSubsampling: '4:2:0', mozjpeg: true })
        .toBuffer();
      writeFileSync(jpgPath, jpgBytes);

      const pyStdout = execFileSync(
        'python',
        [resolve(ROOT, 'scripts', 'independent_v3_decoder.py'), jpgPath, STRONG_KEY],
        { encoding: 'utf-8' }
      );
      const parsed = JSON.parse(pyStdout) as {
        protocolVersion: string;
        profile: string;
        text: string;
        byteLength: number;
      };
      expect(parsed.protocolVersion).toBe('v3');
      expect(parsed.profile).toBe('ROBUST_Q80');
      expect(parsed.text).toBe(msg);

      // Also verify TS decodeStegoAsync matches
      const tsDec = await decodeStegoAsync(run1.output, 'deepwater', STRONG_KEY);
      expect(tsDec.kind).toBe('text');
      if (tsDec.kind === 'text') expect(tsDec.text).toBe(msg);
    } finally {
      try {
        unlinkSync(jpgPath);
      } catch {
        // ignore cleanup
      }
    }
  });

  it('VG v3 M7 Deepwater preserves leading/embedded/trailing UTF-8 BOM (U+FEFF) across MozJPEG Q80', async () => {
    const cover = makeNaturalCover(256, 256, 314);
    const bomCases = [
      '\uFEFF',
      '\uFEFFabc',
      'abc\uFEFF',
      '\uFEFF日本語 + Кириллица + العربية + 🔐\uFEFF'
    ];

    for (const payload of bomCases) {
      const embedded = await embedDeepwater(cover, {
        mode: 'deepwater',
        key: STRONG_KEY,
        message: payload,
        robustProfile: 'ROBUST_Q80'
      });
      const jpg80 = await transcodeJpegIndependent(embedded.output, 80, 'mozjpeg');
      const dec = await decodeAutoAsync(jpg80, STRONG_KEY);
      expect(dec.kind).toBe('text');
      if (dec.kind === 'text') {
        expect(dec.protocolVersion).toBe('v3');
        expect(dec.text).toBe(payload);
      }
    }
  });

  it('orthogonal DC headroom shift preserves M7 AC signal on pure-white and pure-black rail-clipped blocks', async () => {
    const w = 256;
    const h = 256;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const val = y < h / 2 ? 255 : 0; // Top half pure #ffffff rail, bottom half pure #000000 rail
      for (let x = 0; x < w; x++) {
        const off = (y * w + x) * 4;
        data[off] = val;
        data[off + 1] = val;
        data[off + 2] = val;
        data[off + 3] = 255;
      }
    }
    const railCover = { width: w, height: h, data };
    const payload = 'DC headroom shift preserves AC projection on pure white/black rails.';
    const embedded = await embedDeepwater(railCover, {
      mode: 'deepwater',
      key: STRONG_KEY,
      message: payload,
      robustProfile: 'ROBUST_Q80'
    });
    expect(embedded.stats.robustTierUsed).toBeLessThanOrEqual(1);
    const q80 = await transcodeJpegIndependent(embedded.output, 80, 'mozjpeg');
    const q85a = await transcodeJpegIndependent(embedded.output, 85, 'mozjpeg');
    const q85b = await transcodeJpegIndependent(q85a, 85, 'mozjpeg');
    const decQ80 = await decodeAutoAsync(q80, STRONG_KEY);
    const dec2x85 = await decodeAutoAsync(q85b, STRONG_KEY);
    expect(decQ80.kind).toBe('text');
    expect(dec2x85.kind).toBe('text');
    if (decQ80.kind === 'text') expect(decQ80.text).toBe(payload);
    if (dec2x85.kind === 'text') expect(dec2x85.text).toBe(payload);
  });
});
