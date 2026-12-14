import { decodeGhost } from './ghost.ts';
import type { PixelBuffer } from '../types.ts';

/**
 * M2 · Adversarial Storm decoder (§5.1): reads bit-plane 0 post-transform via keyed order.
 */
export function decodeStorm(
  stego: PixelBuffer,
  key: string
): { text: string; byteLength: number } {
  return decodeGhost(stego, key);
}
