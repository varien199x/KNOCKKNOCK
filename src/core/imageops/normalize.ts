import { MAX_DECODE_PIXELS, MAX_WORKING_DIM } from '../constants.ts';
import { StegoError, type PixelBuffer } from '../types.ts';
import { STRINGS } from '../../strings.ts';

export interface DownsampleDimensions {
  width: number;
  height: number;
  wasDownsampled: boolean;
}

/**
 * Computes working dimensions bounded by maxDim (default 1400 px, AC-01.3)
 * while preserving aspect ratio.
 */
export function computeWorkingDimensions(
  originalWidth: number,
  originalHeight: number,
  maxDim: number = MAX_WORKING_DIM
): DownsampleDimensions {
  if (originalWidth <= 0 || originalHeight <= 0) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }
  if (originalWidth * originalHeight > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
  }
  const longest = Math.max(originalWidth, originalHeight);
  if (longest <= maxDim) {
    return { width: originalWidth, height: originalHeight, wasDownsampled: false };
  }
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(originalWidth * scale)),
    height: Math.max(1, Math.round(originalHeight * scale)),
    wasDownsampled: true
  };
}

/**
 * Flattens any semi-transparent pixels against opaque black and enforces alpha = 255.
 * Prevents HTML5 Canvas premultiplied-alpha LSB corruption on PNG export/re-import.
 */
export function flattenOpaqueRgba(buffer: PixelBuffer): PixelBuffer {
  const { width, height, data } = buffer;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 255) {
      out[i] = data[i];
      out[i + 1] = data[i + 1];
      out[i + 2] = data[i + 2];
      out[i + 3] = 255;
    } else if (a === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 255;
    } else {
      const alpha = a / 255;
      out[i] = Math.round(data[i] * alpha);
      out[i + 1] = Math.round(data[i + 1] * alpha);
      out[i + 2] = Math.round(data[i + 2] * alpha);
      out[i + 3] = 255;
    }
  }
  return { width, height, data: out };
}
