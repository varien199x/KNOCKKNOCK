import { decodeGhost } from './ghost.ts';
import type { PixelBuffer } from '../types.ts';

/**
 * M5 · Datamosh Veil decoder (§5.1): reads bit-plane 0 post-glitch via keyed order.
 */
export function decodeGlitch(
  stego: PixelBuffer,
  key: string
): { text: string; byteLength: number } {
  return decodeGhost(stego, key);
}
