import {
  MAX_DECODE_PIXELS,
  VG2_ENC_HEADER_BYTES,
  VG2_GCM_TAG_BYTES,
  VG2_SALT_BYTES,
  VG2_SALT_PIXELS
} from '../constants.ts';
import {
  createChaCha20SlotCursor,
  createKeyedSlotCursor,
  createVg2SaltPlacement
} from '../codec/order.ts';
import {
  decryptVg2Header,
  decryptVg2Payload,
  deriveVg2Keys,
  type Vg2DerivedKeys
} from '../crypto/v2.ts';
import { decodeDeepwater, probeVg3OuterMeta } from '../deepwater/codec.ts';
import { rgbaToLuma } from '../deepwater/dct.ts';
import { createEdgeSlotCursor } from '../edges/sobel.ts';
import { readBytesFromPlane, readHeaderFromPlane } from '../embed/bitplane-io.ts';
import {
  MODE_CATALOG,
  StegoError,
  type AttackMode,
  type DecodeOptions,
  type DecodeResult,
  type PixelBuffer
} from '../types.ts';
import { STRINGS } from '../../strings.ts';
import { decodeEdge } from './edge.ts';
import { decodeFringe } from './fringe.ts';
import { decodeGhost } from './ghost.ts';
import { decodeGlitch } from './glitch.ts';
import { decodeMask } from './mask.ts';
import { decodeStorm } from './storm.ts';

type SpatialTextMode = 'ghost' | 'storm' | 'edge' | 'fringe' | 'glitch';

function saltHex(salt: Uint8Array): string {
  let out = '';
  for (let i = 0; i < salt.length; i++) {
    out += salt[i].toString(16).padStart(2, '0');
  }
  return out;
}

function probeOtherV1Modes(
  stego: PixelBuffer,
  selectedMode: AttackMode,
  key: string
): AttackMode | null {
  const isBit0Keyed =
    selectedMode === 'ghost' || selectedMode === 'storm' || selectedMode === 'glitch';

  const candidates: Array<{ mode: AttackMode; tryHeader: () => void }> = [];

  if (!isBit0Keyed) {
    candidates.push({
      mode: 'ghost',
      tryHeader: () => {
        const cursor = createKeyedSlotCursor(stego.width, stego.height, key, 40);
        readHeaderFromPlane(stego.data, cursor, 0);
      }
    });
  }

  if (selectedMode !== 'fringe') {
    candidates.push({
      mode: 'fringe',
      tryHeader: () => {
        const cursor = createKeyedSlotCursor(stego.width, stego.height, key, 40);
        readHeaderFromPlane(stego.data, cursor, 2);
      }
    });
  }

  if (selectedMode !== 'edge') {
    candidates.push({
      mode: 'edge',
      tryHeader: () => {
        const cursor = createEdgeSlotCursor(stego.data, stego.width, stego.height);
        readHeaderFromPlane(stego.data, cursor, 0);
      }
    });
  }

  for (const candidate of candidates) {
    try {
      candidate.tryHeader();
      return candidate.mode;
    } catch {
      // Not present in this mode
    }
  }
  return null;
}

async function decodeVg2SingleMode(
  stego: PixelBuffer,
  mode: SpatialTextMode,
  key: string,
  kdfIterations?: number,
  keyCache?: Map<string, Vg2DerivedKeys>
): Promise<{ text: string; byteLength: number }> {
  const { width, height, data } = stego;
  const totalSlots = width * height * 3;
  const effectiveCapBits =
    mode === 'edge' ? totalSlots : Math.max(0, totalSlots - (VG2_SALT_PIXELS * 3 - 128));
  const plane = mode === 'fringe' ? 2 : 0;

  const getKeys = async (salt: Uint8Array): Promise<Vg2DerivedKeys> => {
    const k = saltHex(salt);
    const cached = keyCache?.get(k);
    if (cached) return cached;
    const derived = await deriveVg2Keys(key, salt, kdfIterations);
    keyCache?.set(k, derived);
    return derived;
  };

  if (mode === 'edge') {
    const cursor = createEdgeSlotCursor(data, width, height);
    const salt = readBytesFromPlane(data, cursor, 0, VG2_SALT_BYTES);
    const encHeader = readBytesFromPlane(data, cursor, 0, VG2_ENC_HEADER_BYTES);
    const keys = await getKeys(salt);
    const { payloadLength, innerHeader } = await decryptVg2Header(
      salt,
      encHeader,
      keys,
      effectiveCapBits
    );
    const encPayload = readBytesFromPlane(
      data,
      cursor,
      0,
      payloadLength + VG2_GCM_TAG_BYTES
    );
    return decryptVg2Payload(salt, innerHeader, encPayload, keys);
  }

  const { cursor: saltCursor, saltPixels } = createVg2SaltPlacement(width, height);
  const salt = readBytesFromPlane(data, saltCursor, plane, VG2_SALT_BYTES);
  const keys = await getKeys(salt);
  const bodyCursor = createChaCha20SlotCursor(
    width,
    height,
    keys.orderKey,
    keys.orderNonce,
    saltPixels
  );
  const encHeader = readBytesFromPlane(data, bodyCursor, plane, VG2_ENC_HEADER_BYTES);
  const { payloadLength, innerHeader } = await decryptVg2Header(
    salt,
    encHeader,
    keys,
    effectiveCapBits
  );
  const encPayload = readBytesFromPlane(
    data,
    bodyCursor,
    plane,
    payloadLength + VG2_GCM_TAG_BYTES
  );
  return decryptVg2Payload(salt, innerHeader, encPayload, keys);
}

async function probeOtherV2Modes(
  stego: PixelBuffer,
  selectedMode: SpatialTextMode,
  key: string,
  kdfIterations?: number,
  keyCache?: Map<string, Vg2DerivedKeys>
): Promise<AttackMode | null> {
  const isBit0Keyed =
    selectedMode === 'ghost' || selectedMode === 'storm' || selectedMode === 'glitch';
  const toTry: SpatialTextMode[] = [];
  if (!isBit0Keyed) toTry.push('ghost');
  if (selectedMode !== 'fringe') toTry.push('fringe');
  if (selectedMode !== 'edge') toTry.push('edge');

  for (const candidate of toTry) {
    try {
      await decodeVg2SingleMode(stego, candidate, key, kdfIterations, keyCache);
      return candidate;
    } catch (err) {
      if (err instanceof StegoError && err.code === 'PAYLOAD_TAMPERED') {
        return candidate;
      }
    }
  }
  return null;
}

/**
 * Synchronous VG v1 legacy decoder (preserved for backward compatibility & golden vectors).
 */
export function decodeStego(
  stego: PixelBuffer,
  mode: AttackMode,
  key: string
): DecodeResult {
  const t0 = performance.now();

  if (
    !stego ||
    stego.width <= 0 ||
    stego.height <= 0 ||
    stego.data.length !== stego.width * stego.height * 4
  ) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }

  if (stego.width * stego.height > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
  }

  if (mode === 'deepwater') {
    throw new StegoError(
      'UNSUPPORTED_PROTOCOL',
      'M7 Deepwater requires async decodeStegoAsync / decodeAutoAsync.'
    );
  }

  if (mode === 'mask') {
    const image = decodeMask(stego);
    return {
      kind: 'image',
      mode: 'mask',
      protocolVersion: 'v1',
      authenticated: false,
      image,
      elapsedMs: performance.now() - t0
    };
  }

  try {
    let extracted: { text: string; byteLength: number };
    switch (mode) {
      case 'ghost':
        extracted = decodeGhost(stego, key);
        break;
      case 'storm':
        extracted = decodeStorm(stego, key);
        break;
      case 'edge':
        extracted = decodeEdge(stego, key);
        break;
      case 'fringe':
        extracted = decodeFringe(stego, key);
        break;
      case 'glitch':
        extracted = decodeGlitch(stego, key);
        break;
    }

    return {
      kind: 'text',
      mode,
      protocolVersion: 'v1',
      authenticated: false,
      text: extracted.text,
      byteLength: extracted.byteLength,
      elapsedMs: performance.now() - t0
    };
  } catch (err) {
    if (err instanceof StegoError && err.code === 'MAGIC_MISMATCH') {
      const detected = probeOtherV1Modes(stego, mode, key);
      if (detected) {
        const detectedLabel =
          detected === 'ghost'
            ? 'Ghost Byte / Storm / Datamosh (bit-plane 0 keyed)'
            : MODE_CATALOG[detected].name;
        throw new StegoError(
          'WRONG_MODE',
          STRINGS.decode.errWrongMode(detectedLabel, MODE_CATALOG[mode].name),
          { detectedMode: detected, detectedVersion: 'v1' }
        );
      }
      throw err;
    }
    if (err instanceof StegoError) {
      throw err;
    }
    throw new StegoError(
      'INVALID_IMAGE',
      err instanceof Error ? err.message : STRINGS.ingest.errDecodeFailed
    );
  }
}

/**
 * Unified Automatic Decoder (V3-DEEPWATER §5.1):
 * Requires ONLY `(stego, passphrase)`. Automatically identifies VG v3 (M7 Deepwater),
 * VG v2 (spatial bit-0 / bit-2 / Edge), or VG v1 legacy — deriving keys at most once
 * per distinct salt and never silently downgrading an authenticated VG v3 failure.
 */
export async function decodeAutoAsync(
  stego: PixelBuffer,
  passphrase: string,
  options: DecodeOptions = {}
): Promise<DecodeResult> {
  const t0 = performance.now();
  if (
    !stego ||
    stego.width <= 0 ||
    stego.height <= 0 ||
    stego.data.length !== stego.width * stego.height * 4
  ) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }
  if (stego.width * stego.height > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
  }

  // 1. Probe VG v3 / M7 Deepwater first (fast RS outer-metadata check, < 1 ms)
  const yPlane = rgbaToLuma(stego.data, stego.width, stego.height);
  const v3Probe = probeVg3OuterMeta(yPlane, stego.width, stego.height);
  if (v3Probe) {
    // Authoritative VG v3 metadata found — do NOT silently downgrade to v2/v1 if auth fails!
    return decodeDeepwater(stego, passphrase, { argon2Params: options.argon2Override });
  }

  // 2. Probe VG v2 spatial modes (deduplicating PBKDF2 derivation per unique salt)
  const keyCache = new Map<string, Vg2DerivedKeys>();
  const spatialOrder: SpatialTextMode[] = ['ghost', 'fringe', 'edge'];

  for (const mode of spatialOrder) {
    try {
      const extracted = await decodeVg2SingleMode(
        stego,
        mode,
        passphrase,
        options.kdfIterations,
        keyCache
      );
      return {
        kind: 'text',
        mode,
        protocolVersion: 'v2',
        authenticated: true,
        text: extracted.text,
        byteLength: extracted.byteLength,
        elapsedMs: performance.now() - t0
      };
    } catch (err) {
      if (
        err instanceof StegoError &&
        (err.code === 'PAYLOAD_TAMPERED' || err.code === 'INVALID_UTF8')
      ) {
        throw err;
      }
    }
  }

  // 3. Probe VG v1 legacy modes (unauthenticated backward compatibility)
  for (const mode of spatialOrder) {
    try {
      return decodeStego(stego, mode, passphrase);
    } catch (err) {
      if (
        err instanceof StegoError &&
        (err.code === 'CORRUPT_LENGTH' ||
          err.code === 'WRONG_KEY' ||
          err.code === 'INVALID_UTF8')
      ) {
        throw err;
      }
    }
  }

  throw new StegoError('AUTH_FAILED', STRINGS.decode.errAuthFailed);
}

/**
 * Explicit-mode async decoder (supports M7 Deepwater, VG v2, VG v1, and M6 Double Exposure).
 */
export async function decodeStegoAsync(
  stego: PixelBuffer,
  mode: AttackMode,
  key: string,
  options: DecodeOptions = {}
): Promise<DecodeResult> {
  const t0 = performance.now();
  const requestedVersion = options.protocolVersion ?? 'auto';

  if (
    !stego ||
    stego.width <= 0 ||
    stego.height <= 0 ||
    stego.data.length !== stego.width * stego.height * 4
  ) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }
  if (stego.width * stego.height > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
  }

  if (mode === 'deepwater') {
    return decodeDeepwater(stego, key, { argon2Params: options.argon2Override });
  }

  if (mode === 'mask') {
    const image = decodeMask(stego);
    return {
      kind: 'image',
      mode: 'mask',
      protocolVersion: requestedVersion === 'v1' ? 'v1' : 'v2',
      authenticated: false,
      image,
      elapsedMs: performance.now() - t0
    };
  }

  if (requestedVersion === 'v1') {
    return decodeStego(stego, mode, key);
  }

  const keyCache = new Map<string, Vg2DerivedKeys>();

  // Try VG v2 authenticated decode first
  try {
    const extracted = await decodeVg2SingleMode(
      stego,
      mode,
      key,
      options.kdfIterations,
      keyCache
    );
    return {
      kind: 'text',
      mode,
      protocolVersion: 'v2',
      authenticated: true,
      text: extracted.text,
      byteLength: extracted.byteLength,
      elapsedMs: performance.now() - t0
    };
  } catch (v2Err) {
    if (
      v2Err instanceof StegoError &&
      (v2Err.code === 'PAYLOAD_TAMPERED' || v2Err.code === 'INVALID_UTF8')
    ) {
      throw v2Err;
    }

    // Check if image actually holds VG v3 Deepwater when user selected a spatial mode
    const yPlane = rgbaToLuma(stego.data, stego.width, stego.height);
    if (probeVg3OuterMeta(yPlane, stego.width, stego.height)) {
      throw new StegoError(
        'WRONG_MODE',
        STRINGS.decode.errWrongMode('M7 Deepwater (VG v3)', MODE_CATALOG[mode].name),
        { detectedMode: 'deepwater', detectedVersion: 'v3' }
      );
    }

    if (requestedVersion === 'auto') {
      try {
        return decodeStego(stego, mode, key);
      } catch (v1Err) {
        if (v1Err instanceof StegoError && v1Err.code === 'WRONG_MODE') {
          throw v1Err;
        }
        if (
          v1Err instanceof StegoError &&
          (v1Err.code === 'CORRUPT_LENGTH' ||
            v1Err.code === 'PAYLOAD_TRUNCATED' ||
            v1Err.code === 'WRONG_KEY' ||
            v1Err.code === 'INVALID_UTF8')
        ) {
          if (v2Err instanceof StegoError && v2Err.code === 'PAYLOAD_TRUNCATED') {
            throw v2Err;
          }
          if (v1Err.code !== 'PAYLOAD_TRUNCATED' || stego.width * stego.height * 3 < 40) {
            throw v1Err;
          }
        }
      }
    }

    if (v2Err instanceof StegoError && v2Err.code === 'AUTH_FAILED') {
      const detectedV2 = await probeOtherV2Modes(
        stego,
        mode,
        key,
        options.kdfIterations,
        keyCache
      );
      if (detectedV2) {
        const detectedLabel =
          detectedV2 === 'ghost'
            ? 'Ghost Byte / Storm / Datamosh (bit-plane 0 keyed)'
            : MODE_CATALOG[detectedV2].name;
        throw new StegoError(
          'WRONG_MODE',
          STRINGS.decode.errWrongMode(detectedLabel, MODE_CATALOG[mode].name),
          { detectedMode: detectedV2, detectedVersion: 'v2' }
        );
      }
      throw v2Err;
    }

    if (v2Err instanceof StegoError) {
      throw v2Err;
    }

    throw new StegoError(
      'INVALID_IMAGE',
      v2Err instanceof Error ? v2Err.message : STRINGS.ingest.errDecodeFailed
    );
  }
}
