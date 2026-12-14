import { MAX_DECODE_PIXELS, VG_HEADER_BYTES } from '../constants.ts';
import { computeDeltaStats } from '../forensics/metrics.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import {
  MODE_CATALOG,
  StegoError,
  type EmbedOptions,
  type EmbedResult,
  type PixelBuffer
} from '../types.ts';
import { STRINGS } from '../../strings.ts';
import { embedEdge } from './edge.ts';
import { embedFringe } from './fringe.ts';
import { embedGhost } from './ghost.ts';
import { embedGlitch } from './glitch.ts';
import { embedMask } from './mask.ts';
import { embedStorm } from './storm.ts';

/**
 * Computes maximum text payload bytes for an image of size (width x height) under VG v1.
 */
export function computeTextCapacityBytes(width: number, height: number): number {
  const totalSlots = width * height * 3;
  return Math.max(0, Math.floor(totalSlots / 8) - VG_HEADER_BYTES);
}

/**
 * Unified normative embed pipeline (§5.2).
 */
export function embedStego(cover: PixelBuffer, options: EmbedOptions): EmbedResult {
  const t0 = performance.now();

  if (
    !cover ||
    cover.width <= 0 ||
    cover.height <= 0 ||
    cover.data.length !== cover.width * cover.height * 4
  ) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }

  if (cover.width * cover.height > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
  }

  const { mode, key, message = '', guest } = options;
  const slider = options.slider ?? MODE_CATALOG[mode].sliderDefault;
  const capacityBits = cover.width * cover.height * 3;
  const capacityBytes = computeTextCapacityBytes(cover.width, cover.height);
  const opaqueCover = flattenOpaqueRgba(cover);

  let output: PixelBuffer;
  let payloadBytes = 0;
  let usedBits = 0;
  let guestWidth: number | undefined;
  let guestHeight: number | undefined;
  let edgePurityTop35: boolean | undefined;

  switch (mode) {
    case 'ghost': {
      const res = embedGhost(opaqueCover, message, key);
      output = res.output;
      payloadBytes = res.payloadBytes;
      usedBits = res.usedBits;
      break;
    }
    case 'storm': {
      const res = embedStorm(opaqueCover, message, key, slider);
      output = res.output;
      payloadBytes = res.payloadBytes;
      usedBits = res.usedBits;
      break;
    }
    case 'edge': {
      const res = embedEdge(opaqueCover, message, key);
      output = res.output;
      payloadBytes = res.payloadBytes;
      usedBits = res.usedBits;
      edgePurityTop35 = res.edgePurityTop35;
      break;
    }
    case 'fringe': {
      const res = embedFringe(opaqueCover, message, key, slider);
      output = res.output;
      payloadBytes = res.payloadBytes;
      usedBits = res.usedBits;
      break;
    }
    case 'glitch': {
      const res = embedGlitch(opaqueCover, message, key, slider);
      output = res.output;
      payloadBytes = res.payloadBytes;
      usedBits = res.usedBits;
      break;
    }
    case 'mask': {
      if (!guest && message.length > 0) {
        throw new StegoError('TEXT_UNSUPPORTED_IN_MASK', STRINGS.inject.maskModeTextHint);
      }
      const res = embedMask(opaqueCover, guest);
      output = res.output;
      guestWidth = res.guestWidth;
      guestHeight = res.guestHeight;
      usedBits = res.usedBits;
      break;
    }
  }

  const delta = computeDeltaStats(opaqueCover, output);
  const elapsedMs = performance.now() - t0;

  return {
    output,
    stats: {
      psnr: delta.psnr,
      maxChannelDelta: delta.maxChannelDelta,
      alteredPixels: delta.alteredPixels,
      totalPixels: delta.totalPixels,
      alteredPercent: delta.alteredPercent,
      capacityBytes,
      capacityBits,
      usedBits,
      payloadBytes,
      guestWidth,
      guestHeight,
      elapsedMs,
      edgePurityTop35
    }
  };
}
