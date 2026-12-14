/**
 * Pure TypeScript RFC 8439 ChaCha20 256-bit block stream generator.
 * Zero dependencies; deterministic across Node and all evergreen browsers.
 * Used in VG v2 to drive the 256-bit keyed Fisher-Yates channel permutation.
 */

const SIGMA_0 = 0x61707865; // "expa"
const SIGMA_1 = 0x3320646e; // "nd 3"
const SIGMA_2 = 0x79622d32; // "2-by"
const SIGMA_3 = 0x6b206574; // "te k"

function rotl32(v: number, n: number): number {
  return ((v << n) | (v >>> (32 - n))) >>> 0;
}

function readLe32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Generates one 64-byte (16 x uint32) RFC 8439 ChaCha20 keystream block.
 */
export function chacha20Block(
  key32: Uint8Array,
  counter: number,
  nonce12: Uint8Array,
  outWords?: Uint32Array
): Uint32Array {
  if (key32.length !== 32) {
    throw new Error(`ChaCha20 key must be 32 bytes (got ${key32.length})`);
  }
  if (nonce12.length !== 12) {
    throw new Error(`ChaCha20 nonce must be 12 bytes (got ${nonce12.length})`);
  }

  const s0 = SIGMA_0;
  const s1 = SIGMA_1;
  const s2 = SIGMA_2;
  const s3 = SIGMA_3;
  const s4 = readLe32(key32, 0);
  const s5 = readLe32(key32, 4);
  const s6 = readLe32(key32, 8);
  const s7 = readLe32(key32, 12);
  const s8 = readLe32(key32, 16);
  const s9 = readLe32(key32, 20);
  const s10 = readLe32(key32, 24);
  const s11 = readLe32(key32, 28);
  const s12 = counter >>> 0;
  const s13 = readLe32(nonce12, 0);
  const s14 = readLe32(nonce12, 4);
  const s15 = readLe32(nonce12, 8);

  let x0 = s0,
    x1 = s1,
    x2 = s2,
    x3 = s3;
  let x4 = s4,
    x5 = s5,
    x6 = s6,
    x7 = s7;
  let x8 = s8,
    x9 = s9,
    x10 = s10,
    x11 = s11;
  let x12 = s12,
    x13 = s13,
    x14 = s14,
    x15 = s15;

  for (let round = 0; round < 10; round++) {
    // Column rounds
    x0 = (x0 + x4) >>> 0; x12 = rotl32(x12 ^ x0, 16);
    x8 = (x8 + x12) >>> 0; x4 = rotl32(x4 ^ x8, 12);
    x0 = (x0 + x4) >>> 0; x12 = rotl32(x12 ^ x0, 8);
    x8 = (x8 + x12) >>> 0; x4 = rotl32(x4 ^ x8, 7);

    x1 = (x1 + x5) >>> 0; x13 = rotl32(x13 ^ x1, 16);
    x9 = (x9 + x13) >>> 0; x5 = rotl32(x5 ^ x9, 12);
    x1 = (x1 + x5) >>> 0; x13 = rotl32(x13 ^ x1, 8);
    x9 = (x9 + x13) >>> 0; x5 = rotl32(x5 ^ x9, 7);

    x2 = (x2 + x6) >>> 0; x14 = rotl32(x14 ^ x2, 16);
    x10 = (x10 + x14) >>> 0; x6 = rotl32(x6 ^ x10, 12);
    x2 = (x2 + x6) >>> 0; x14 = rotl32(x14 ^ x2, 8);
    x10 = (x10 + x14) >>> 0; x6 = rotl32(x6 ^ x10, 7);

    x3 = (x3 + x7) >>> 0; x15 = rotl32(x15 ^ x3, 16);
    x11 = (x11 + x15) >>> 0; x7 = rotl32(x7 ^ x11, 12);
    x3 = (x3 + x7) >>> 0; x15 = rotl32(x15 ^ x3, 8);
    x11 = (x11 + x15) >>> 0; x7 = rotl32(x7 ^ x11, 7);

    // Diagonal rounds
    x0 = (x0 + x5) >>> 0; x15 = rotl32(x15 ^ x0, 16);
    x10 = (x10 + x15) >>> 0; x5 = rotl32(x5 ^ x10, 12);
    x0 = (x0 + x5) >>> 0; x15 = rotl32(x15 ^ x0, 8);
    x10 = (x10 + x15) >>> 0; x5 = rotl32(x5 ^ x10, 7);

    x1 = (x1 + x6) >>> 0; x12 = rotl32(x12 ^ x1, 16);
    x11 = (x11 + x12) >>> 0; x6 = rotl32(x6 ^ x11, 12);
    x1 = (x1 + x6) >>> 0; x12 = rotl32(x12 ^ x1, 8);
    x11 = (x11 + x12) >>> 0; x6 = rotl32(x6 ^ x11, 7);

    x2 = (x2 + x7) >>> 0; x13 = rotl32(x13 ^ x2, 16);
    x8 = (x8 + x13) >>> 0; x7 = rotl32(x7 ^ x8, 12);
    x2 = (x2 + x7) >>> 0; x13 = rotl32(x13 ^ x2, 8);
    x8 = (x8 + x13) >>> 0; x7 = rotl32(x7 ^ x8, 7);

    x3 = (x3 + x4) >>> 0; x14 = rotl32(x14 ^ x3, 16);
    x9 = (x9 + x14) >>> 0; x4 = rotl32(x4 ^ x9, 12);
    x3 = (x3 + x4) >>> 0; x14 = rotl32(x14 ^ x3, 8);
    x9 = (x9 + x14) >>> 0; x4 = rotl32(x4 ^ x9, 7);
  }

  const out = outWords && outWords.length === 16 ? outWords : new Uint32Array(16);
  out[0] = (x0 + s0) >>> 0;
  out[1] = (x1 + s1) >>> 0;
  out[2] = (x2 + s2) >>> 0;
  out[3] = (x3 + s3) >>> 0;
  out[4] = (x4 + s4) >>> 0;
  out[5] = (x5 + s5) >>> 0;
  out[6] = (x6 + s6) >>> 0;
  out[7] = (x7 + s7) >>> 0;
  out[8] = (x8 + s8) >>> 0;
  out[9] = (x9 + s9) >>> 0;
  out[10] = (x10 + s10) >>> 0;
  out[11] = (x11 + s11) >>> 0;
  out[12] = (x12 + s12) >>> 0;
  out[13] = (x13 + s13) >>> 0;
  out[14] = (x14 + s14) >>> 0;
  out[15] = (x15 + s15) >>> 0;
  return out;
}

/**
 * Stateful ChaCha20 CSPRNG returning uniform floats in [0, 1) (exact u32 / 2^32).
 */
export function createChaCha20FloatStream(
  key32: Uint8Array,
  nonce12: Uint8Array,
  initialCounter = 1
): () => number {
  const words = new Uint32Array(16);
  let counter = initialCounter >>> 0;
  let idx = 16;

  return (): number => {
    if (idx === 16) {
      chacha20Block(key32, counter, nonce12, words);
      counter = (counter + 1) >>> 0;
      idx = 0;
    }
    const w = words[idx++];
    return w / 4294967296;
  };
}
