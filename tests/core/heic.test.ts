import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeDeepwater, embedDeepwater } from '../../src/core/deepwater/codec.ts';
import { StegoError } from '../../src/core/types.ts';
import { decodeHeicBytes, isHeifMagic } from '../../src/ui/heic.ts';

const PARROT_HEIC = resolve(import.meta.dirname, '..', '..', 'fixtures', 'parrot.heic');

function makeFtypBox(majorBrand: string, compatBrands: string[] = []): Uint8Array {
  const size = 16 + compatBrands.length * 4;
  const buf = new Uint8Array(size);
  buf[3] = size;
  buf.set([0x66, 0x74, 0x79, 0x70], 4); // 'ftyp'
  for (let i = 0; i < 4; i++) buf[8 + i] = majorBrand.charCodeAt(i);
  compatBrands.forEach((b, idx) => {
    for (let i = 0; i < 4; i++) buf[16 + idx * 4 + i] = b.charCodeAt(i);
  });
  return buf;
}

describe('HEIC / HEIF ingest & local libheif WASM decoder', () => {
  it('sniffs HEIC/HEIF ISO BMFF ftyp magic brands and rejects non-HEIF bytes', () => {
    const realBytes = new Uint8Array(readFileSync(PARROT_HEIC));
    expect(isHeifMagic(realBytes.subarray(0, 32))).toBe(true);
    expect(isHeifMagic(makeFtypBox('heic'))).toBe(true);
    expect(isHeifMagic(makeFtypBox('heix'))).toBe(true);
    expect(isHeifMagic(makeFtypBox('mif1', ['heic']))).toBe(true);
    expect(isHeifMagic(makeFtypBox('mp42', ['heic']))).toBe(true);

    // Non-HEIF headers must return false
    expect(isHeifMagic(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe(false);
    expect(isHeifMagic(makeFtypBox('isom', ['mp41']))).toBe(false);
    expect(isHeifMagic(new Uint8Array(4))).toBe(false);
  });

  it('decodes real fixtures/parrot.heic to opaque 512x512 RGBA and round-trips M7 Deepwater', async () => {
    const heicBytes = new Uint8Array(readFileSync(PARROT_HEIC));
    const decoded = await decodeHeicBytes(heicBytes, 40_000_000);

    expect(decoded.width).toBe(512);
    expect(decoded.height).toBe(512);
    expect(decoded.data.length).toBe(512 * 512 * 4);
    expect(decoded.data[3]).toBe(255);

    const passphrase = 'copper-cedar-horizon-lantern-74';
    const message = 'HEIC iPhone cover -> Deepwater VG v3 round-trip ✓';
    const embedded = await embedDeepwater(decoded, {
      mode: 'deepwater',
      message,
      key: passphrase,
      robustProfile: 'ROBUST_Q80'
    });
    const recovered = await decodeDeepwater(embedded.output, passphrase);
    expect(recovered.text).toBe(message);
  }, 20000);

  it('enforces maxPixels ceiling BEFORE allocating RGBA output (zip-bomb guard)', async () => {
    const heicBytes = new Uint8Array(readFileSync(PARROT_HEIC));
    await expect(decodeHeicBytes(heicBytes, 1000)).rejects.toSatisfy(
      (err: unknown) => err instanceof StegoError && err.code === 'IMAGE_TOO_LARGE'
    );
  });

  it('throws typed INVALID_IMAGE on corrupted HEIC payloads', async () => {
    const bogus = makeFtypBox('heic');
    await expect(decodeHeicBytes(bogus, 40_000_000)).rejects.toSatisfy(
      (err: unknown) => err instanceof StegoError && err.code === 'INVALID_IMAGE'
    );
  });
});
