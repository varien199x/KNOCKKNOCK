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
  deriveVg2Keys
} from '../crypto/v2.ts';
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

/**
 * Attempts VG v2 authenticated decode for a single mode (M1..M5).
 */
async function decodeVg2SingleMode(
  stego: PixelBuffer,
  mode: Exclude<AttackMode, 'mask'>,
  key: string,
  kdfIterations?: number
): Promise<{ text: string; byteLength: number }> {
  const { width, height, data } = stego;
  const totalSlots = width * height * 3;
  const effectiveCapBits =
    mode === 'edge' ? totalSlots : Math.max(0, totalSlots - (VG2_SALT_PIXELS * 3 - 128));
  const plane = mode === 'fringe' ? 2 : 0;

  if (mode === 'edge') {
    const cursor = createEdgeSlotCursor(data, width, height);
    const salt = readBytesFromPlane(data, cursor, 0, VG2_SALT_BYTES);
    const encHeader = readBytesFromPlane(data, cursor, 0, VG2_ENC_HEADER_BYTES);
    const keys = await deriveVg2Keys(key, salt, kdfIterations);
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
  const keys = await deriveVg2Keys(key, salt, kdfIterations);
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
  selectedMode: Exclude<AttackMode, 'mask'>,
  key: string,
  kdfIterations?: number
): Promise<AttackMode | null> {
  const isBit0Keyed =
    selectedMode === 'ghost' || selectedMode === 'storm' || selectedMode === 'glitch';
  const toTry: Array<Exclude<AttackMode, 'mask'>> = [];
  if (!isBit0Keyed) toTry.push('ghost');
  if (selectedMode !== 'fringe') toTry.push('fringe');
  if (selectedMode !== 'edge') toTry.push('edge');

  for (const candidate of toTry) {
    try {
      await decodeVg2SingleMode(stego, candidate, key, kdfIterations);
      return candidate;
    } catch (err) {
      // PAYLOAD_TAMPERED means the header authenticated cleanly in that mode!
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
    // Never silently map unknown runtime errors to CORRUPT_LENGTH (E4)
    throw new StegoError(
      'INVALID_IMAGE',
      err instanceof Error ? err.message : STRINGS.ingest.errDecodeFailed
    );
  }
}

/**
 * Primary async decoder supporting VG v2 (authenticated) + automatic VG v1 legacy fallback.
 * Strictly preserves error taxonomy:
 *  - PAYLOAD_TAMPERED (header auth passed, payload GCM tag failed)
 *  - WRONG_MODE       (valid v2 or v1 payload detected in another mode)
 *  - AUTH_FAILED      (v2 header GCM tag failed — wrong key, mode, or header damage)
 *  - PAYLOAD_TRUNCATED / CORRUPT_LENGTH / INVALID_UTF8 / MAGIC_MISMATCH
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

  // Try VG v2 authenticated decode first
  try {
    const extracted = await decodeVg2SingleMode(stego, mode, key, options.kdfIterations);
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
    // Immediate authoritative errors from VG v2 (do NOT mask with v1 fallback!)
    if (
      v2Err instanceof StegoError &&
      (v2Err.code === 'PAYLOAD_TAMPERED' || v2Err.code === 'INVALID_UTF8')
    ) {
      throw v2Err;
    }

    // In 'auto' mode, attempt VG v1 legacy decode before concluding failure
    if (requestedVersion === 'auto') {
      try {
        const v1Result = decodeStego(stego, mode, key);
        return v1Result;
      } catch (v1Err) {
        // If VG v1 detected another mode, report WRONG_MODE immediately
        if (v1Err instanceof StegoError && v1Err.code === 'WRONG_MODE') {
          throw v1Err;
        }
        // If VG v1 matched magic "VG" cleanly but had corrupt/truncated length, report that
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
          // Only surface v1 length error if image was actually too small or magic matched
          if (v1Err.code !== 'PAYLOAD_TRUNCATED' || stego.width * stego.height * 3 < 40) {
            throw v1Err;
          }
        }
      }
    }

    // Probe other modes under VG v2 to give precise WRONG_MODE diagnostics
    if (v2Err instanceof StegoError && v2Err.code === 'AUTH_FAILED') {
      const detectedV2 = await probeOtherV2Modes(stego, mode, key, options.kdfIterations);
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
