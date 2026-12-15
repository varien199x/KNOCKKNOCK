import { argon2id } from 'hash-wasm';
import {
  VG2_GCM_TAG_BYTES,
  VG3_ARGON2_HASH_LEN,
  VG3_ARGON2_ITERATIONS,
  VG3_ARGON2_MEMORY_KIB,
  VG3_ARGON2_PARALLELISM,
  VG3_HKDF_INFO,
  VG3_INNER_HEADER_ENC_BYTES,
  VG3_INNER_HEADER_PLAIN_BYTES,
  VG3_KDF_ID_ARGON2ID_64M_T3,
  VG3_OUTER_META_BYTES,
  VG_MAGIC_0,
  VG_MAGIC_1,
  VG_MAX_PAYLOAD_BYTES,
  VG_VERSION_3
} from '../constants.ts';
import { decodeUtf8Strict } from '../codec/header.ts';
import { assertStrongPassphrase } from './passphrase.ts';
import { StegoError, type RobustProfile } from '../types.ts';

const textEncoder = new TextEncoder();
const hkdfInfoBytes = textEncoder.encode(VG3_HKDF_INFO);

export const VG3_PROFILE_ID: Record<RobustProfile, number> = {
  ROBUST_Q80: 1,
  ROBUST_Q85: 2
};

export function profileFromId(id: number): RobustProfile | null {
  if (id === 1) return 'ROBUST_Q80';
  if (id === 2) return 'ROBUST_Q85';
  return null;
}

function getCrypto(): Crypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('WebCrypto API (crypto.subtle) is required for VG v3');
  }
  return globalThis.crypto;
}

export interface Argon2Params {
  memorySize: number;
  iterations: number;
  parallelism: number;
}

export const PRODUCTION_ARGON2_PARAMS: Argon2Params = {
  memorySize: VG3_ARGON2_MEMORY_KIB,
  iterations: VG3_ARGON2_ITERATIONS,
  parallelism: VG3_ARGON2_PARALLELISM
};

export interface Vg3OuterMeta {
  version: number;
  profile: RobustProfile;
  kdfId: number;
  tier: number;
  salt: Uint8Array; // 16 bytes
  headerNonce: Uint8Array; // 12 bytes
  payloadNonce: Uint8Array; // 12 bytes
  raw: Uint8Array; // 46 bytes
}

export interface Vg3DerivedKeys {
  orderKey: Uint8Array; // 32 bytes (ChaCha20)
  orderNonce: Uint8Array; // 12 bytes (ChaCha20)
  headerKey: CryptoKey; // AES-256-GCM
  payloadKey: CryptoKey; // AES-256-GCM
}

export interface Vg3EncryptedEnvelope {
  outerMeta: Vg3OuterMeta;
  encHeader: Uint8Array; // 22 bytes
  encPayload: Uint8Array; // L + 16 bytes
  orderKey: Uint8Array;
  orderNonce: Uint8Array;
}

export function randomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len);
  getCrypto().getRandomValues(out);
  return out;
}

export function packOuterMeta(params: {
  profile: RobustProfile;
  tier: number;
  salt: Uint8Array;
  headerNonce: Uint8Array;
  payloadNonce: Uint8Array;
  kdfId?: number;
}): Vg3OuterMeta {
  const kdfId = params.kdfId ?? VG3_KDF_ID_ARGON2ID_64M_T3;
  if (params.salt.length !== 16 || params.headerNonce.length !== 12 || params.payloadNonce.length !== 12) {
    throw new Error('Invalid VG v3 salt/nonce lengths');
  }
  const raw = new Uint8Array(VG3_OUTER_META_BYTES);
  raw[0] = VG_MAGIC_0;
  raw[1] = VG_MAGIC_1;
  raw[2] = VG_VERSION_3;
  raw[3] = 0x00;
  raw[4] = VG3_PROFILE_ID[params.profile];
  raw[5] = ((kdfId & 0x0f) << 4) | (params.tier & 0x0f);
  raw.set(params.salt, 6);
  raw.set(params.headerNonce, 22);
  raw.set(params.payloadNonce, 34);

  return {
    version: VG_VERSION_3,
    profile: params.profile,
    kdfId,
    tier: params.tier & 0x0f,
    salt: new Uint8Array(params.salt),
    headerNonce: new Uint8Array(params.headerNonce),
    payloadNonce: new Uint8Array(params.payloadNonce),
    raw
  };
}

export function unpackOuterMeta(raw: Uint8Array): Vg3OuterMeta | null {
  if (raw.length !== VG3_OUTER_META_BYTES) return null;
  if (raw[0] !== VG_MAGIC_0 || raw[1] !== VG_MAGIC_1) return null;
  if (raw[2] !== VG_VERSION_3 || raw[3] !== 0x00) return null;
  const profile = profileFromId(raw[4]);
  if (!profile) return null;
  const kdfId = (raw[5] >>> 4) & 0x0f;
  const tier = raw[5] & 0x0f;
  if (kdfId !== VG3_KDF_ID_ARGON2ID_64M_T3) return null;

  return {
    version: VG_VERSION_3,
    profile,
    kdfId,
    tier,
    salt: raw.slice(6, 22),
    headerNonce: raw.slice(22, 34),
    payloadNonce: raw.slice(34, 46),
    raw: new Uint8Array(raw)
  };
}

function buildDimensionBytes(width: number, height: number): Uint8Array {
  const b = new Uint8Array(4);
  b[0] = (width >>> 8) & 0xff;
  b[1] = width & 0xff;
  b[2] = (height >>> 8) & 0xff;
  b[3] = height & 0xff;
  return b;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

/**
 * VG v3 Key Schedule (V3-DEEPWATER §4.2):
 *   masterKey = Argon2id(passphrase, salt, 64 MiB, t=3, p=1, 32 B)
 *   OKM (108 B) = HKDF-SHA-256(masterKey, salt, "spectre-stego-vg3-keys-v1")
 *     [0..32)   orderKey   (ChaCha20 256-bit key)
 *     [32..64)  headerKey  (AES-256-GCM key)
 *     [64..96)  payloadKey (AES-256-GCM key)
 *     [96..108) orderNonce (ChaCha20 96-bit nonce)
 */
export async function deriveVg3Keys(
  passphrase: string,
  salt: Uint8Array,
  argon2Params: Argon2Params = PRODUCTION_ARGON2_PARAMS
): Promise<Vg3DerivedKeys> {
  const masterKey = await argon2id({
    password: passphrase,
    salt: new Uint8Array(salt),
    parallelism: argon2Params.parallelism,
    iterations: argon2Params.iterations,
    memorySize: argon2Params.memorySize,
    hashLength: VG3_ARGON2_HASH_LEN,
    outputType: 'binary'
  });

  const subtle = getCrypto().subtle;
  const hkdfKey = await subtle.importKey(
    'raw',
    new Uint8Array(masterKey),
    'HKDF',
    false,
    ['deriveBits']
  );

  const okmBuf = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(salt),
      info: hkdfInfoBytes
    },
    hkdfKey,
    108 * 8
  );

  const okm = new Uint8Array(okmBuf);
  const orderKey = okm.slice(0, 32);
  const headerKeyRaw = okm.slice(32, 64);
  const payloadKeyRaw = okm.slice(64, 96);
  const orderNonce = okm.slice(96, 108);

  const [headerKey, payloadKey] = await Promise.all([
    subtle.importKey('raw', headerKeyRaw, 'AES-GCM', false, ['encrypt', 'decrypt']),
    subtle.importKey('raw', payloadKeyRaw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  ]);

  return { orderKey, orderNonce, headerKey, payloadKey };
}

/**
 * Encrypts & authenticates a payload under VG v3 using pre-derived keys or fresh Argon2id derivation.
 * Binds outer metadata (version, KDF, profile, tier, salt, nonces) AND image dimensions into AEAD AAD.
 */
export async function encryptVg3(params: {
  plaintextBytes: Uint8Array;
  passphrase: string;
  profile: RobustProfile;
  tier: number;
  width: number;
  height: number;
  salt?: Uint8Array;
  headerNonce?: Uint8Array;
  payloadNonce?: Uint8Array;
  argon2Params?: Argon2Params;
  preDerivedKeys?: Vg3DerivedKeys;
  allowWeakPassphrase?: boolean;
}): Promise<Vg3EncryptedEnvelope> {
  if (!params.allowWeakPassphrase) {
    assertStrongPassphrase(params.passphrase);
  }
  const len = params.plaintextBytes.length;
  if (len === 0) {
    throw new StegoError('EMPTY_MESSAGE', 'Enter a payload message first');
  }
  if (len > VG_MAX_PAYLOAD_BYTES) {
    throw new StegoError(
      'ROBUST_CAPACITY_EXCEEDED',
      `Payload (${len} bytes) exceeds protocol ceiling (${VG_MAX_PAYLOAD_BYTES} bytes).`
    );
  }

  const salt = params.salt ? new Uint8Array(params.salt) : randomBytes(16);
  const headerNonce = params.headerNonce ? new Uint8Array(params.headerNonce) : randomBytes(12);
  const payloadNonce = params.payloadNonce ? new Uint8Array(params.payloadNonce) : randomBytes(12);

  const outerMeta = packOuterMeta({
    profile: params.profile,
    tier: params.tier,
    salt,
    headerNonce,
    payloadNonce
  });

  const keys =
    params.preDerivedKeys ??
    (await deriveVg3Keys(params.passphrase, salt, params.argon2Params));

  const subtle = getCrypto().subtle;
  const dimBytes = buildDimensionBytes(params.width, params.height);
  const headerAad = concatBytes(outerMeta.raw, dimBytes);

  const innerHeader = new Uint8Array(VG3_INNER_HEADER_PLAIN_BYTES);
  innerHeader[0] = VG_MAGIC_0;
  innerHeader[1] = VG_MAGIC_1;
  innerHeader[2] = VG_VERSION_3;
  innerHeader[3] = (len >>> 16) & 0xff;
  innerHeader[4] = (len >>> 8) & 0xff;
  innerHeader[5] = len & 0xff;

  const encHeaderBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(headerNonce),
      additionalData: headerAad,
      tagLength: VG2_GCM_TAG_BYTES * 8
    },
    keys.headerKey,
    innerHeader
  );

  const payloadAad = concatBytes(outerMeta.raw, dimBytes, innerHeader);
  const encPayloadBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(payloadNonce),
      additionalData: payloadAad,
      tagLength: VG2_GCM_TAG_BYTES * 8
    },
    keys.payloadKey,
    new Uint8Array(params.plaintextBytes)
  );

  return {
    outerMeta,
    encHeader: new Uint8Array(encHeaderBuf),
    encPayload: new Uint8Array(encPayloadBuf),
    orderKey: keys.orderKey,
    orderNonce: keys.orderNonce
  };
}

export async function decryptVg3Header(params: {
  outerMeta: Vg3OuterMeta;
  encHeader: Uint8Array;
  keys: Vg3DerivedKeys;
  width: number;
  height: number;
  maxPayloadBytes: number;
}): Promise<{ payloadLength: number; innerHeader: Uint8Array }> {
  if (params.encHeader.length !== VG3_INNER_HEADER_ENC_BYTES) {
    throw new StegoError('PAYLOAD_TRUNCATED', 'Encrypted VG v3 header is truncated.');
  }

  const subtle = getCrypto().subtle;
  const headerAad = concatBytes(
    params.outerMeta.raw,
    buildDimensionBytes(params.width, params.height)
  );

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(params.outerMeta.headerNonce),
        additionalData: headerAad,
        tagLength: VG2_GCM_TAG_BYTES * 8
      },
      params.keys.headerKey,
      new Uint8Array(params.encHeader)
    );
  } catch {
    throw new StegoError(
      'AUTH_FAILED',
      'Authentication failed — wrong passphrase or image dimensions/metadata were altered.'
    );
  }

  const innerHeader = new Uint8Array(plainBuf);
  if (
    innerHeader.length !== VG3_INNER_HEADER_PLAIN_BYTES ||
    innerHeader[0] !== VG_MAGIC_0 ||
    innerHeader[1] !== VG_MAGIC_1 ||
    innerHeader[2] !== VG_VERSION_3
  ) {
    throw new StegoError('AUTH_FAILED', 'Invalid VG v3 inner header after decryption.');
  }

  const payloadLength =
    ((innerHeader[3] << 16) | (innerHeader[4] << 8) | innerHeader[5]) >>> 0;
  if (payloadLength === 0 || payloadLength > VG_MAX_PAYLOAD_BYTES) {
    throw new StegoError('CORRUPT_LENGTH', 'Declared VG v3 payload length is out of bounds.');
  }
  if (payloadLength > params.maxPayloadBytes) {
    throw new StegoError(
      'PAYLOAD_TRUNCATED',
      'Declared VG v3 payload exceeds image robust capacity.'
    );
  }

  return { payloadLength, innerHeader };
}

export async function decryptVg3Payload(params: {
  outerMeta: Vg3OuterMeta;
  innerHeader: Uint8Array;
  encPayload: Uint8Array;
  keys: Vg3DerivedKeys;
  width: number;
  height: number;
}): Promise<{ text: string; byteLength: number }> {
  const subtle = getCrypto().subtle;
  const payloadAad = concatBytes(
    params.outerMeta.raw,
    buildDimensionBytes(params.width, params.height),
    params.innerHeader
  );

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(params.outerMeta.payloadNonce),
        additionalData: payloadAad,
        tagLength: VG2_GCM_TAG_BYTES * 8
      },
      params.keys.payloadKey,
      new Uint8Array(params.encPayload)
    );
  } catch {
    throw new StegoError(
      'PAYLOAD_TAMPERED',
      'Payload integrity check failed (AES-256-GCM tag mismatch) — unrecoverable transport damage or tampering.'
    );
  }

  const plainBytes = new Uint8Array(plainBuf);
  try {
    const text = decodeUtf8Strict(plainBytes);
    return { text, byteLength: plainBytes.length };
  } catch {
    throw new StegoError('INVALID_UTF8', 'Decrypted VG v3 payload is not valid UTF-8.');
  }
}
