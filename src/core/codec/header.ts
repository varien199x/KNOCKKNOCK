import {
  VG2_OVERHEAD_BYTES,
  VG_HEADER_BITS,
  VG_HEADER_BYTES,
  VG_MAGIC_0,
  VG_MAGIC_1,
  VG_MAX_PAYLOAD_BYTES
} from '../constants.ts';
import { StegoError, type ProtocolVersion } from '../types.ts';
import { xorMask } from './mask.ts';
import { STRINGS } from '../../strings.ts';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true
});

export function encodeUtf8(message: string): Uint8Array {
  return textEncoder.encode(message);
}

export function decodeUtf8Strict(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

/**
 * Computes total wire bits required for a UTF-8 message string under VG v2 (default) or VG v1.
 */
export function computeWireBitsForMessage(
  message: string,
  version: ProtocolVersion = 'v2'
): {
  payloadBytes: number;
  totalBits: number;
} {
  const payloadBytes = textEncoder.encode(message).length;
  const overhead = version === 'v2' ? VG2_OVERHEAD_BYTES : VG_HEADER_BYTES;
  return {
    payloadBytes,
    totalBits: (overhead + payloadBytes) * 8
  };
}

/**
 * Packs plaintext UTF-8 bytes into normative VG v1 wire format (§7.1):
 *   Offset 0..1 : 0x56 0x47 ("VG")
 *   Offset 2..4 : uint24 big-endian payload byte-length L
 *   Offset 5..  : XOR-masked ciphertext bytes (§7.3)
 */
export function packWirePayload(
  plaintextBytes: Uint8Array,
  key: string,
  capacityBits?: number
): Uint8Array {
  const len = plaintextBytes.length;
  if (len === 0) {
    throw new StegoError('EMPTY_MESSAGE', STRINGS.inject.emptyMessageError);
  }
  const totalBits = (VG_HEADER_BYTES + len) * 8;
  if (len > VG_MAX_PAYLOAD_BYTES) {
    const cap = capacityBits ?? VG_MAX_PAYLOAD_BYTES * 8;
    throw new StegoError(
      'CAPACITY_EXCEEDED',
      STRINGS.inject.oversizeError(totalBits, cap),
      { neededBits: totalBits, capacityBits: cap }
    );
  }
  if (capacityBits !== undefined && totalBits > capacityBits) {
    throw new StegoError(
      'CAPACITY_EXCEEDED',
      STRINGS.inject.oversizeError(totalBits, capacityBits),
      { neededBits: totalBits, capacityBits }
    );
  }

  const masked = xorMask(plaintextBytes, key);
  const wire = new Uint8Array(VG_HEADER_BYTES + len);
  wire[0] = VG_MAGIC_0;
  wire[1] = VG_MAGIC_1;
  wire[2] = (len >>> 16) & 0xff;
  wire[3] = (len >>> 8) & 0xff;
  wire[4] = len & 0xff;
  wire.set(masked, VG_HEADER_BYTES);
  return wire;
}

export interface ParsedWireHeader {
  payloadLength: number;
  totalBits: number;
}

/**
 * Validates the 5-byte VG v1 header (§7.1) with exact non-overlapping error taxonomy (E4):
 *  - capacity < 40 bits       -> PAYLOAD_TRUNCATED (errPayloadTruncated)
 *  - magic !== 0x56 0x47      -> MAGIC_MISMATCH    (errMagicMismatch)
 *  - L === 0 or L > 5,000,000 -> CORRUPT_LENGTH    (errCorruptLength)
 *  - (5 + L) * 8 > capacity   -> PAYLOAD_TRUNCATED (errPayloadTruncated)
 */
export function parseWireHeader(
  headerBytes: Uint8Array,
  capacityBits: number
): ParsedWireHeader {
  if (capacityBits < VG_HEADER_BITS || headerBytes.length < VG_HEADER_BYTES) {
    throw new StegoError('PAYLOAD_TRUNCATED', STRINGS.decode.errPayloadTruncated, {
      capacityBits
    });
  }

  if (headerBytes[0] !== VG_MAGIC_0 || headerBytes[1] !== VG_MAGIC_1) {
    throw new StegoError('MAGIC_MISMATCH', STRINGS.decode.errMagicMismatch);
  }

  const payloadLength =
    ((headerBytes[2] << 16) | (headerBytes[3] << 8) | headerBytes[4]) >>> 0;
  const totalBits = (VG_HEADER_BYTES + payloadLength) * 8;

  if (payloadLength === 0 || payloadLength > VG_MAX_PAYLOAD_BYTES) {
    throw new StegoError('CORRUPT_LENGTH', STRINGS.decode.errCorruptLength, {
      declaredLength: payloadLength,
      capacityBits
    });
  }

  if (totalBits > capacityBits) {
    throw new StegoError('PAYLOAD_TRUNCATED', STRINGS.decode.errPayloadTruncated, {
      declaredLength: payloadLength,
      neededBits: totalBits,
      capacityBits
    });
  }

  return { payloadLength, totalBits };
}

/**
 * Reads MSB-first bit at bitIndex from a packed byte buffer.
 */
export function getBit(bytes: Uint8Array, bitIndex: number): number {
  return (bytes[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
}

/**
 * Writes MSB-first bit at bitIndex into a zero-initialized packed byte buffer.
 */
export function setBit(bytes: Uint8Array, bitIndex: number, bit: number): void {
  if (bit & 1) {
    bytes[bitIndex >>> 3] |= 1 << (7 - (bitIndex & 7));
  }
}
