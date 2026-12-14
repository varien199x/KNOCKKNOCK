import {
  VG2_DEFAULT_PBKDF2_ITERATIONS,
  VG2_ENC_HEADER_BYTES,
  VG2_GCM_TAG_BYTES,
  VG2_HKDF_INFO,
  VG2_INNER_HEADER_BYTES,
  VG2_OVERHEAD_BYTES,
  VG2_SALT_BYTES,
  VG_MAGIC_0,
  VG_MAGIC_1,
  VG_MAX_PAYLOAD_BYTES,
  VG_VERSION_2
} from '../constants.ts';
import { decodeUtf8Strict } from '../codec/header.ts';
import { StegoError } from '../types.ts';
import { STRINGS } from '../../strings.ts';

const textEncoder = new TextEncoder();
const hkdfInfoBytes = textEncoder.encode(VG2_HKDF_INFO);

function getCrypto(): Crypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('WebCrypto API (crypto.subtle) is required for VG v2');
  }
  return globalThis.crypto;
}

export interface Vg2DerivedKeys {
  orderKey: Uint8Array; // 32 bytes (ChaCha20 256-bit key)
  orderNonce: Uint8Array; // 12 bytes (ChaCha20 96-bit nonce)
  headerKey: CryptoKey; // AES-256-GCM key for inner header
  headerNonce: Uint8Array; // 12 bytes
  payloadKey: CryptoKey; // AES-256-GCM key for payload
  payloadNonce: Uint8Array; // 12 bytes
}

export interface Vg2EncryptedEnvelope {
  salt: Uint8Array; // 16 bytes
  encHeader: Uint8Array; // 22 bytes (6-byte inner header + 16-byte GCM tag)
  encPayload: Uint8Array; // L + 16 bytes (L-byte ciphertext + 16-byte GCM tag)
  orderKey: Uint8Array;
  orderNonce: Uint8Array;
}

export function generateSalt16(): Uint8Array {
  const salt = new Uint8Array(VG2_SALT_BYTES);
  getCrypto().getRandomValues(salt);
  return salt;
}

/**
 * Derives independent VG v2 subkeys from (passphrase, 16-byte salt):
 *   MK = PBKDF2-HMAC-SHA256(UTF8(key), salt, iterations, 256 bits)
 *   OKM (132 B) = HKDF-SHA-256(MK, salt, "spectre-stego-vg2-keys-v1")
 *     [0..32)   orderKey     (ChaCha20 256-bit key)
 *     [32..44)  orderNonce   (ChaCha20 96-bit nonce)
 *     [44..76)  headerKey    (AES-256-GCM key)
 *     [76..88)  headerNonce  (AES-GCM 96-bit nonce)
 *     [88..120) payloadKey   (AES-256-GCM key)
 *     [120..132) payloadNonce (AES-GCM 96-bit nonce)
 */
export async function deriveVg2Keys(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = VG2_DEFAULT_PBKDF2_ITERATIONS
): Promise<Vg2DerivedKeys> {
  if (salt.length !== VG2_SALT_BYTES) {
    throw new Error(`VG v2 salt must be ${VG2_SALT_BYTES} bytes`);
  }
  const subtle = getCrypto().subtle;

  const baseKey = await subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const saltCopy = new Uint8Array(salt);
  const masterBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltCopy,
      iterations
    },
    baseKey,
    256
  );

  const hkdfKey = await subtle.importKey('raw', masterBits, 'HKDF', false, ['deriveBits']);
  const okmBuf = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltCopy,
      info: hkdfInfoBytes
    },
    hkdfKey,
    132 * 8
  );

  const okm = new Uint8Array(okmBuf);
  const orderKey = okm.slice(0, 32);
  const orderNonce = okm.slice(32, 44);
  const headerKeyRaw = okm.slice(44, 76);
  const headerNonce = okm.slice(76, 88);
  const payloadKeyRaw = okm.slice(88, 120);
  const payloadNonce = okm.slice(120, 132);

  const [headerKey, payloadKey] = await Promise.all([
    subtle.importKey('raw', headerKeyRaw, 'AES-GCM', false, ['encrypt', 'decrypt']),
    subtle.importKey('raw', payloadKeyRaw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  ]);

  return {
    orderKey,
    orderNonce,
    headerKey,
    headerNonce,
    payloadKey,
    payloadNonce
  };
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * Encrypts & authenticates a UTF-8 plaintext payload under VG v2:
 *  - No plaintext magic oracle
 *  - No plaintext length disclosure
 *  - Per-message 128-bit random salt (eliminates many-time pad)
 *  - Dual AES-256-GCM tags (header + payload) bound via AAD
 */
export async function encryptVg2(
  plaintextBytes: Uint8Array,
  passphrase: string,
  capacityBits: number,
  options?: { salt?: Uint8Array; kdfIterations?: number }
): Promise<Vg2EncryptedEnvelope> {
  const len = plaintextBytes.length;
  if (len === 0) {
    throw new StegoError('EMPTY_MESSAGE', STRINGS.inject.emptyMessageError);
  }
  const totalBits = (VG2_OVERHEAD_BYTES + len) * 8;
  if (len > VG_MAX_PAYLOAD_BYTES || totalBits > capacityBits) {
    throw new StegoError(
      'CAPACITY_EXCEEDED',
      STRINGS.inject.oversizeError(totalBits, capacityBits),
      { neededBits: totalBits, capacityBits }
    );
  }

  const salt = options?.salt ? new Uint8Array(options.salt) : generateSalt16();
  const keys = await deriveVg2Keys(passphrase, salt, options?.kdfIterations);
  const subtle = getCrypto().subtle;

  const innerHeader = new Uint8Array(VG2_INNER_HEADER_BYTES);
  innerHeader[0] = VG_MAGIC_0;
  innerHeader[1] = VG_MAGIC_1;
  innerHeader[2] = VG_VERSION_2;
  innerHeader[3] = (len >>> 16) & 0xff;
  innerHeader[4] = (len >>> 8) & 0xff;
  innerHeader[5] = len & 0xff;

  const encHeaderBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(keys.headerNonce),
      additionalData: new Uint8Array(salt),
      tagLength: VG2_GCM_TAG_BYTES * 8
    },
    keys.headerKey,
    innerHeader
  );

  const payloadAad = concatBytes(salt, innerHeader);
  const encPayloadBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(keys.payloadNonce),
      additionalData: payloadAad,
      tagLength: VG2_GCM_TAG_BYTES * 8
    },
    keys.payloadKey,
    new Uint8Array(plaintextBytes)
  );

  return {
    salt,
    encHeader: new Uint8Array(encHeaderBuf),
    encPayload: new Uint8Array(encPayloadBuf),
    orderKey: keys.orderKey,
    orderNonce: keys.orderNonce
  };
}

/**
 * Stage 1 VG v2 decode: authenticates and decrypts the 22-byte inner header.
 * Throws AUTH_FAILED if wrong key/mode/corrupted header, or PAYLOAD_TRUNCATED if L exceeds capacity.
 */
export async function decryptVg2Header(
  salt: Uint8Array,
  encHeader: Uint8Array,
  keys: Vg2DerivedKeys,
  capacityBits: number
): Promise<{ payloadLength: number; innerHeader: Uint8Array }> {
  if (encHeader.length !== VG2_ENC_HEADER_BYTES) {
    throw new StegoError('PAYLOAD_TRUNCATED', STRINGS.decode.errPayloadTruncated, {
      capacityBits
    });
  }

  const subtle = getCrypto().subtle;
  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(keys.headerNonce),
        additionalData: new Uint8Array(salt),
        tagLength: VG2_GCM_TAG_BYTES * 8
      },
      keys.headerKey,
      new Uint8Array(encHeader)
    );
  } catch {
    throw new StegoError('AUTH_FAILED', STRINGS.decode.errAuthFailed);
  }

  const innerHeader = new Uint8Array(plainBuf);
  if (
    innerHeader.length !== VG2_INNER_HEADER_BYTES ||
    innerHeader[0] !== VG_MAGIC_0 ||
    innerHeader[1] !== VG_MAGIC_1 ||
    innerHeader[2] !== VG_VERSION_2
  ) {
    throw new StegoError('AUTH_FAILED', STRINGS.decode.errAuthFailed);
  }

  const payloadLength =
    ((innerHeader[3] << 16) | (innerHeader[4] << 8) | innerHeader[5]) >>> 0;
  const totalBits = (VG2_OVERHEAD_BYTES + payloadLength) * 8;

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

  return { payloadLength, innerHeader };
}

/**
 * Stage 2 VG v2 decode: authenticates and decrypts the L+16 byte payload ciphertext.
 * Because Stage 1 already authenticated the key & mode, a GCM failure here
 * proves payload tampering or in-transit bit corruption (PAYLOAD_TAMPERED).
 */
export async function decryptVg2Payload(
  salt: Uint8Array,
  innerHeader: Uint8Array,
  encPayload: Uint8Array,
  keys: Vg2DerivedKeys
): Promise<{ text: string; byteLength: number }> {
  const subtle = getCrypto().subtle;
  const payloadAad = concatBytes(salt, innerHeader);

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(keys.payloadNonce),
        additionalData: payloadAad,
        tagLength: VG2_GCM_TAG_BYTES * 8
      },
      keys.payloadKey,
      new Uint8Array(encPayload)
    );
  } catch {
    throw new StegoError('PAYLOAD_TAMPERED', STRINGS.decode.errPayloadTampered);
  }

  const plainBytes = new Uint8Array(plainBuf);
  try {
    const text = decodeUtf8Strict(plainBytes);
    return { text, byteLength: plainBytes.length };
  } catch {
    throw new StegoError('INVALID_UTF8', STRINGS.decode.errInvalidUtf8);
  }
}
