import { SEED_NS_XOR } from '../constants.ts';
import { fnv1a32, mulberry32Uint32 } from '../prng.ts';

/**
 * Normative XOR keystream mask (§7.3).
 * Seeded with fnv1a32("xor:" + key) through mulberry32, drawing one byte per RNG step.
 * Exact equivalence with Math.floor(mulberry32(seed)() * 256): top 8 bits (u32 >>> 24).
 * Symmetric for encode and decode.
 */
export function xorMask(input: Uint8Array, key: string): Uint8Array {
  const seed = fnv1a32(SEED_NS_XOR + key);
  const nextU32 = mulberry32Uint32(seed);
  const out = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const ksByte = nextU32() >>> 24;
    out[i] = input[i] ^ ksByte;
  }
  return out;
}
