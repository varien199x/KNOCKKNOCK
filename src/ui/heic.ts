import type { LibheifModule } from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import { StegoError, type PixelBuffer } from '../core/types.ts';
import { STRINGS } from '../strings.ts';

export const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence'
]);

export const HEIC_EXTENSION = /\.(heic|heif)$/i;

const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1'
]);

/**
 * Checks ISO BMFF `ftyp` box header for HEIC / HEIF brands.
 */
export function isHeifMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (
    bytes[4] !== 0x66 || // f
    bytes[5] !== 0x74 || // t
    bytes[6] !== 0x79 || // y
    bytes[7] !== 0x70 // p
  ) {
    return false;
  }
  const majorBrand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (HEIF_BRANDS.has(majorBrand)) return true;

  // Inspect compatible brands inside the ftyp box when present (offsets 16, 20, 24, ...)
  const boxSize = Math.min(
    bytes.length,
    ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0
  );
  for (let off = 16; off + 4 <= boxSize; off += 4) {
    const compat = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
    if (HEIF_BRANDS.has(compat)) return true;
  }
  return false;
}

export function isLikelyHeicFile(file: File, headBytes?: Uint8Array): boolean {
  if (file.type && HEIC_MIME_TYPES.has(file.type.toLowerCase())) {
    return true;
  }
  if (HEIC_EXTENSION.test(file.name)) {
    return true;
  }
  return headBytes ? isHeifMagic(headBytes) : false;
}

let cachedModulePromise: Promise<LibheifModule> | null = null;

async function loadLibheif(): Promise<LibheifModule> {
  if (!cachedModulePromise) {
    cachedModulePromise = import('libheif-js/libheif-wasm/libheif-bundle.mjs')
      .then((mod) => {
        const factory = mod.default;
        return typeof factory === 'function' ? factory() : (factory as unknown as LibheifModule);
      })
      .catch((err) => {
        cachedModulePromise = null;
        throw err;
      });
  }
  return cachedModulePromise;
}

/**
 * Decodes a HEIC/HEIF container locally using the lazy-loaded libheif WASM bundle.
 * Enforces the pixel ceiling BEFORE allocating RGBA buffers to block zip-bomb images.
 */
export async function decodeHeicBytes(
  bytes: Uint8Array,
  maxPixels: number
): Promise<PixelBuffer> {
  const libheif = await loadLibheif();
  const decoder = new libheif.HeifDecoder();
  let images: ReturnType<typeof decoder.decode>;
  try {
    images = decoder.decode(bytes);
  } catch {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }

  if (!images || images.length === 0) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }

  try {
    const primary = images[0];
    const width = primary.get_width();
    const height = primary.get_height();

    if (width <= 0 || height <= 0) {
      throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
    }
    if (width * height > maxPixels) {
      throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
    }

    const rgba = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((resolve, reject) => {
      primary.display({ data: rgba, width, height }, (displayData) => {
        if (!displayData) {
          reject(new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed));
          return;
        }
        resolve();
      });
    });

    return { width, height, data: rgba };
  } finally {
    for (const img of images) {
      try {
        img.free();
      } catch {
        // Ignore cleanup errors on already-freed handles
      }
    }
  }
}
