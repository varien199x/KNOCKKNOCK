import { VG_HEADER_BITS, VG_HEADER_BYTES } from '../constants.ts';
import {
  decodeUtf8Strict,
  getBit,
  parseWireHeader,
  setBit,
  type ParsedWireHeader
} from '../codec/header.ts';
import { xorMask } from '../codec/mask.ts';
import type { ChannelSlotCursor } from '../codec/order.ts';
import { StegoError } from '../types.ts';
import { STRINGS } from '../../strings.ts';

/**
 * Writes packed VG v1 wire bits into `plane` using `cursor` (§7.5):
 *   value = (value & ~(1 << p)) | (bit << p)
 */
export function writeWireBitsToPlane(
  data: Uint8ClampedArray,
  wire: Uint8Array,
  cursor: ChannelSlotCursor,
  plane: number
): void {
  const clearMask = ~(1 << plane) & 0xff;
  const totalBits = wire.length * 8;
  for (let b = 0; b < totalBits; b++) {
    const slot = cursor.nextSlot();
    if (slot < 0) {
      throw new StegoError('CAPACITY_EXCEEDED', 'Ran out of channel slots while writing payload');
    }
    const bit = getBit(wire, b);
    data[slot] = (data[slot] & clearMask) | (bit << plane);
  }
}

/**
 * Reads and validates only the 5-byte VG v1 header from `plane` using `cursor`.
 * Leaves `cursor` positioned immediately at bit 40 for payload extraction.
 */
export function readHeaderFromPlane(
  data: Uint8ClampedArray,
  cursor: ChannelSlotCursor,
  plane: number
): ParsedWireHeader {
  if (cursor.totalSlots < VG_HEADER_BITS) {
    throw new StegoError('PAYLOAD_TRUNCATED', STRINGS.decode.errPayloadTruncated, {
      capacityBits: cursor.totalSlots
    });
  }
  const headerBytes = new Uint8Array(VG_HEADER_BYTES);
  for (let b = 0; b < VG_HEADER_BITS; b++) {
    const slot = cursor.nextSlot();
    const bit = (data[slot] >>> plane) & 1;
    setBit(headerBytes, b, bit);
  }
  return parseWireHeader(headerBytes, cursor.totalSlots);
}

/**
 * Extracts, validates, XOR-demasks, and UTF-8 decodes a VG v1 payload from `plane`.
 */
export function readWirePayloadFromPlane(
  data: Uint8ClampedArray,
  cursor: ChannelSlotCursor,
  plane: number,
  key: string,
  utf8FailureAsWrongKey: boolean = false
): { text: string; byteLength: number } {
  const { payloadLength } = readHeaderFromPlane(data, cursor, plane);
  const cipherBytes = new Uint8Array(payloadLength);
  const payloadBits = payloadLength * 8;

  for (let b = 0; b < payloadBits; b++) {
    const slot = cursor.nextSlot();
    if (slot < 0) {
      throw new StegoError('PAYLOAD_TRUNCATED', STRINGS.decode.errPayloadTruncated, {
        declaredLength: payloadLength,
        capacityBits: cursor.totalSlots
      });
    }
    const bit = (data[slot] >>> plane) & 1;
    setBit(cipherBytes, b, bit);
  }

  const plainBytes = xorMask(cipherBytes, key);
  try {
    const text = decodeUtf8Strict(plainBytes);
    return { text, byteLength: plainBytes.length };
  } catch {
    if (utf8FailureAsWrongKey) {
      throw new StegoError('WRONG_KEY', STRINGS.decode.errWrongKeyUtf8);
    }
    throw new StegoError('CORRUPT_LENGTH', STRINGS.decode.errCorruptLength);
  }
}
