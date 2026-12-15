import {
  EDGE_TOP_FRACTION,
  MAX_DECODE_PIXELS,
  SEED_NS_GLITCH,
  SEED_NS_STORM,
  SLIDER_MAX,
  SLIDER_MIN,
  VG2_ENC_HEADER_BYTES,
  VG2_OVERHEAD_BYTES,
  VG2_SALT_PIXELS,
  VG_HEADER_BYTES
} from '../constants.ts';
import { encodeUtf8 } from '../codec/header.ts';
import { createChaCha20SlotCursor, createVg2SaltPlacement } from '../codec/order.ts';
import { assertStrongPassphrase } from '../crypto/passphrase.ts';
import { encryptVg2 } from '../crypto/v2.ts';
import { computeDeepwaterCapacity, embedDeepwater } from '../deepwater/codec.ts';
import { createEdgeSlotCursor } from '../edges/sobel.ts';
import { computeDeltaStats } from '../forensics/metrics.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import { fnv1a32, mulberry32 } from '../prng.ts';
import {
  MODE_CATALOG,
  StegoError,
  type AttackMode,
  type EmbedOptions,
  type EmbedResult,
  type PixelBuffer,
  type ProductProfile,
  type ProfileCapacity,
  type ProtocolVersion
} from '../types.ts';
import { STRINGS } from '../../strings.ts';
import { writeWireBitsToPlane } from './bitplane-io.ts';
import { embedEdge } from './edge.ts';
import { embedFringe } from './fringe.ts';
import { embedGhost } from './ghost.ts';
import { embedGlitch } from './glitch.ts';
import { embedMask } from './mask.ts';
import { embedStorm } from './storm.ts';

function clampSlider(s: number): number {
  return Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, Math.round(s)));
}

/**
 * Computes maximum text payload bytes for an image of size (width x height)
 * under spatial VG v2, VG v1, or robust VG v3 (M7 Deepwater).
 */
export function computeTextCapacityBytes(
  width: number,
  height: number,
  version: ProtocolVersion = 'v2'
): number {
  if (version === 'v3') {
    return computeDeepwaterCapacity(width, height, 'ROBUST_Q80').maxPayloadBytes;
  }
  const totalSlots = width * height * 3;
  const overhead = version === 'v2' ? VG2_OVERHEAD_BYTES : VG_HEADER_BYTES;
  const effectiveSlots =
    version === 'v2' ? Math.max(0, totalSlots - (VG2_SALT_PIXELS * 3 - 128)) : totalSlots;
  return Math.max(0, Math.floor(effectiveSlots / 8) - overhead);
}

/**
 * Unified v3 capacity reporting API across all product profiles (V3-DEEPWATER §3.7).
 */
export function computeProfileCapacity(
  width: number,
  height: number,
  profile: ProductProfile
): ProfileCapacity {
  if (profile === 'ROBUST_Q80' || profile === 'ROBUST_Q85') {
    return computeDeepwaterCapacity(width, height, profile);
  }
  if (profile === 'ART') {
    const suitable = width >= 8 && height >= 8;
    return {
      profile: 'ART',
      maxPayloadBytes: 0,
      suitable,
      reason: suitable ? undefined : 'Image must be at least 8×8 pixels.'
    };
  }
  const maxBytes = computeTextCapacityBytes(width, height, 'v2');
  return {
    profile: 'CAPACITY',
    maxPayloadBytes: maxBytes,
    suitable: maxBytes > 0,
    reason: maxBytes > 0 ? undefined : 'Image is too small to carry a VG v2 payload.'
  };
}

/**
 * Applies the deterministic cover transform for spatial modes M1..M5 prior to payload embedding.
 */
function applyCoverTransform(
  opaqueCover: PixelBuffer,
  mode: Exclude<AttackMode, 'mask' | 'deepwater'>,
  key: string,
  slider: number
): PixelBuffer {
  const { width, height } = opaqueCover;
  const src = opaqueCover.data;

  if (mode === 'ghost' || mode === 'edge') {
    return { width, height, data: new Uint8ClampedArray(src) };
  }

  if (mode === 'storm') {
    const out = new Uint8ClampedArray(src);
    const amp = clampSlider(slider);
    const rng = mulberry32(fnv1a32(SEED_NS_STORM + key));
    if (amp === 1) {
      for (let i = 0; i < out.length; i += 4) {
        out[i] = out[i] + (rng() < 0.5 ? -1 : 1);
        out[i + 1] = out[i + 1] + (rng() < 0.5 ? -1 : 1);
        out[i + 2] = out[i + 2] + (rng() < 0.5 ? -1 : 1);
      }
    } else {
      for (let i = 0; i < out.length; i += 4) {
        out[i] = out[i] + (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * amp));
        out[i + 1] = out[i + 1] + (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * amp));
        out[i + 2] = out[i + 2] + (rng() < 0.5 ? -1 : 1) * (1 + Math.floor(rng() * amp));
      }
    }
    return { width, height, data: out };
  }

  if (mode === 'fringe') {
    const shift = clampSlider(slider);
    const out = new Uint8ClampedArray(src.length);
    const maxX = width - 1;
    for (let y = 0; y < height; y++) {
      const rowBase = y * width;
      for (let x = 0; x < width; x++) {
        const rx = x + shift > maxX ? maxX : x + shift;
        const bx = x - shift < 0 ? 0 : x - shift;
        const dstOff = (rowBase + x) * 4;
        out[dstOff] = src[(rowBase + rx) * 4];
        out[dstOff + 1] = src[dstOff + 1];
        out[dstOff + 2] = src[(rowBase + bx) * 4 + 2];
        out[dstOff + 3] = 255;
      }
    }
    return { width, height, data: out };
  }

  // mode === 'glitch'
  const intensity = clampSlider(slider);
  const out = new Uint8ClampedArray(src);
  const rng = mulberry32(fnv1a32(SEED_NS_GLITCH + key));
  const bandCount = Math.max(2, Math.min(height, intensity * 2 + 2));
  const maxShift = Math.max(2, Math.floor((width * intensity) / 40));
  const minBandH = Math.max(1, Math.floor(height / 48));
  const maxBandH = Math.max(minBandH + 1, Math.floor((height * (intensity + 3)) / 90));

  for (let b = 0; b < bandCount; b++) {
    const yStart = Math.floor(rng() * height);
    const bandH = minBandH + Math.floor(rng() * (maxBandH - minBandH + 1));
    const yEnd = Math.min(height, yStart + bandH);
    const rawShift = Math.floor(rng() * (maxShift * 2 + 1)) - maxShift;
    const dx = rawShift === 0 ? 1 : rawShift;
    const rot = Math.floor(rng() * 3);

    for (let y = yStart; y < yEnd; y++) {
      const rowBase = y * width;
      for (let x = 0; x < width; x++) {
        let sx = (x + dx) % width;
        if (sx < 0) sx += width;
        const sOff = (rowBase + sx) * 4;
        const dOff = (rowBase + x) * 4;
        const r = src[sOff];
        const g = src[sOff + 1];
        const bl = src[sOff + 2];
        if (rot === 0) {
          out[dOff] = r;
          out[dOff + 1] = g;
          out[dOff + 2] = bl;
        } else if (rot === 1) {
          out[dOff] = g;
          out[dOff + 1] = bl;
          out[dOff + 2] = r;
        } else {
          out[dOff] = bl;
          out[dOff + 1] = r;
          out[dOff + 2] = g;
        }
        out[dOff + 3] = 255;
      }
    }
  }
  return { width, height, data: out };
}

/**
 * Synchronous VG v1 legacy embed pipeline (preserved for golden-vector & v1 compatibility).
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
  if (mode === 'deepwater') {
    throw new StegoError(
      'UNSUPPORTED_PROTOCOL',
      'M7 Deepwater requires async embedStegoAsync (Argon2id + WebCrypto).'
    );
  }

  const slider = options.slider ?? MODE_CATALOG[mode].sliderDefault;
  const capacityBits = cover.width * cover.height * 3;
  const capacityBytes = computeTextCapacityBytes(cover.width, cover.height, 'v1');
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
      protocolVersion: 'v1',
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

/**
 * Primary async embed pipeline:
 *  - mode === 'deepwater' (default v3 profile): VG v3 Argon2id + M7 transform-domain DCT/STDM + Q80 self-check
 *  - spatial modes ('ghost'|'storm'|'edge'|'fringe'|'glitch'): VG v2 AES-256-GCM (enforces strong passphrase by default)
 *  - mode === 'mask': M6 Double Exposure (unauthenticated art profile)
 *  - protocolVersion === 'v1': legacy compatibility only
 */
export async function embedStegoAsync(
  cover: PixelBuffer,
  options: EmbedOptions
): Promise<EmbedResult> {
  if (options.mode === 'deepwater') {
    return embedDeepwater(cover, options);
  }

  const version: ProtocolVersion = options.protocolVersion ?? 'v2';
  if (version === 'v1' || options.mode === 'mask') {
    const res = embedStego(cover, options);
    if (options.mode === 'mask') {
      res.stats.protocolVersion = version;
    }
    return res;
  }

  if (!options.allowWeakPassphrase) {
    assertStrongPassphrase(options.key);
  }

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

  const { mode, key, message = '' } = options;
  const slider = options.slider ?? MODE_CATALOG[mode].sliderDefault;
  const { width, height } = cover;
  const totalSlots = width * height * 3;
  const effectiveCapacityBits =
    mode === 'edge'
      ? totalSlots
      : Math.max(0, totalSlots - (VG2_SALT_PIXELS * 3 - 128));
  const capacityBytes = computeTextCapacityBytes(width, height, 'v2');

  const plainBytes = encodeUtf8(message);
  const envelope = await encryptVg2(plainBytes, key, effectiveCapacityBits, {
    salt: options.salt,
    kdfIterations: options.kdfIterations
  });

  const opaqueCover = flattenOpaqueRgba(cover);
  const transformed = applyCoverTransform(opaqueCover, mode, key, slider);
  const plane = mode === 'fringe' ? 2 : 0;
  const bodyBits = (VG2_ENC_HEADER_BYTES + envelope.encPayload.length) * 8;
  const usedBits = (VG2_OVERHEAD_BYTES + plainBytes.length) * 8;

  let edgePurityTop35: boolean | undefined;

  if (mode === 'edge') {
    const cursor = createEdgeSlotCursor(transformed.data, width, height);
    writeWireBitsToPlane(transformed.data, envelope.salt, cursor, 0);
    writeWireBitsToPlane(transformed.data, envelope.encHeader, cursor, 0);
    writeWireBitsToPlane(transformed.data, envelope.encPayload, cursor, 0);
    edgePurityTop35 = usedBits <= Math.floor(EDGE_TOP_FRACTION * totalSlots);
  } else {
    const { cursor: saltCursor, saltPixels } = createVg2SaltPlacement(width, height);
    writeWireBitsToPlane(transformed.data, envelope.salt, saltCursor, plane);
    const bodyCursor = createChaCha20SlotCursor(
      width,
      height,
      envelope.orderKey,
      envelope.orderNonce,
      saltPixels,
      bodyBits
    );
    writeWireBitsToPlane(transformed.data, envelope.encHeader, bodyCursor, plane);
    writeWireBitsToPlane(transformed.data, envelope.encPayload, bodyCursor, plane);
  }

  const delta = computeDeltaStats(opaqueCover, transformed);
  const elapsedMs = performance.now() - t0;

  return {
    output: transformed,
    stats: {
      protocolVersion: 'v2',
      psnr: delta.psnr,
      maxChannelDelta: delta.maxChannelDelta,
      alteredPixels: delta.alteredPixels,
      totalPixels: delta.totalPixels,
      alteredPercent: delta.alteredPercent,
      capacityBytes,
      capacityBits: effectiveCapacityBits,
      usedBits,
      payloadBytes: plainBytes.length,
      elapsedMs,
      edgePurityTop35
    }
  };
}
