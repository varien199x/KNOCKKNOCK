import { MAX_DECODE_PIXELS } from '../constants.ts';
import { createKeyedSlotCursor } from '../codec/order.ts';
import { createEdgeSlotCursor } from '../edges/sobel.ts';
import { readHeaderFromPlane } from '../embed/bitplane-io.ts';
import {
  MODE_CATALOG,
  StegoError,
  type AttackMode,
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

function probeOtherModes(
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
 * Unified normative decoder with explicit typed diagnostics (AC-08.2, AC-08.4).
 * Never throws untyped exceptions on malformed images or bitstreams.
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
      text: extracted.text,
      byteLength: extracted.byteLength,
      elapsedMs: performance.now() - t0
    };
  } catch (err) {
    if (err instanceof StegoError && err.code === 'MAGIC_MISMATCH') {
      const detected = probeOtherModes(stego, mode, key);
      if (detected) {
        const detectedLabel =
          detected === 'ghost'
            ? 'Ghost Byte / Storm / Datamosh (bit-plane 0 keyed)'
            : MODE_CATALOG[detected].name;
        throw new StegoError(
          'WRONG_MODE',
          STRINGS.decode.errWrongMode(detectedLabel, MODE_CATALOG[mode].name),
          { detectedMode: detected }
        );
      }
      throw err;
    }
    if (err instanceof StegoError) {
      throw err;
    }
    throw new StegoError('CORRUPT_LENGTH', STRINGS.decode.errCorruptLength);
  }
}
