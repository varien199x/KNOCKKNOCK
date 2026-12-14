const textEncoder = new TextEncoder();

/**
 * Normative FNV-1a 32-bit string hash over UTF-8 bytes (§7.2).
 * Returns an unsigned 32-bit integer in [0, 2^32 - 1].
 */
export function fnv1a32(input: string): number {
  const bytes = textEncoder.encode(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Normative mulberry32 PRNG producing unsigned 32-bit integers (§7.2, §7.3).
 */
export function mulberry32Uint32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/**
 * Normative mulberry32 PRNG producing floats in [0, 1).
 * Exact equivalence: mulberry32(s)() === mulberry32Uint32(s)() / 4294967296.
 */
export function mulberry32(seed: number): () => number {
  const nextU32 = mulberry32Uint32(seed);
  return (): number => nextU32() / 4294967296;
}
