import {
  MAX_DECODE_PIXELS,
  VG2_GCM_TAG_BYTES,
  VG3_INNER_HEADER_CODEWORD_BYTES,
  VG3_INNER_HEADER_RS_PARITY,
  VG3_META_SCATTER_SEED,
  VG3_OUTER_META_CODEWORD_BYTES,
  VG3_OUTER_META_RS_PARITY
} from '../constants.ts';
import { encodeUtf8 } from '../codec/header.ts';
import { createChaCha20FloatStream } from '../crypto/chacha20.ts';
import { assertStrongPassphrase } from '../crypto/passphrase.ts';
import {
  decryptVg3Header,
  decryptVg3Payload,
  deriveVg3Keys,
  encryptVg3,
  PRODUCTION_ARGON2_PARAMS,
  randomBytes,
  unpackOuterMeta,
  type Argon2Params,
  type Vg3DerivedKeys,
  type Vg3OuterMeta
} from '../crypto/v3.ts';
import { computeDeltaStats } from '../forensics/metrics.ts';
import { flattenOpaqueRgba } from '../imageops/normalize.ts';
import { fnv1a32, mulberry32 } from '../prng.ts';
import {
  StegoError,
  type EmbedOptions,
  type EmbedResult,
  type PixelBuffer,
  type ProfileCapacity,
  type RobustProfile,
  type TextDecodeResult
} from '../types.ts';
import { dct8x8, idct8x8, rgbaToLuma, rgbaToYCbCr, yCbCrToRgba } from './dct.ts';
import { rsDecodeWithConfidence, rsEncode } from './reed-solomon.ts';
import { simulateJpegTransport } from './selfcheck.ts';

/**
 * M7 Deepwater Transform-Domain Profile Definitions (V3-DEEPWATER §3).
 *
 * Each aligned 8x8 luma DCT block carries 4 bits via 4 disjoint mid-frequency AC
 * differential STDM pairs (DC coeff 0 untouched):
 *   Pair 0: (0,2) [idx  2] vs (2,0) [idx 16]   (Q80 steps: 4, 6)
 *   Pair 1: (1,2) [idx 10] vs (2,1) [idx 17]   (Q80 steps: 6, 5)
 *   Pair 2: (0,3) [idx  3] vs (3,0) [idx 24]   (Q80 steps: 6, 6)
 *   Pair 3: (2,2) [idx 18] vs (1,3) [idx 11]   (Q80 steps: 6, 8)
 */
const STDM_PAIRS: readonly [number, number][] = [
  [1, 8],   // (0,1) vs (1,0) — Q80 steps: 4, 5
  [2, 16],  // (0,2) vs (2,0) — Q80 steps: 4, 6
  [9, 17],  // (1,1) vs (2,1) — Q80 steps: 5, 5
  [10, 3]   // (1,2) vs (0,3) — Q80 steps: 6, 6
];
const BITS_PER_BLOCK = STDM_PAIRS.length; // 4 bits per 8x8 luma block
const INV_SQRT_2 = 1 / Math.SQRT2;

const META_BLOCKS = Math.ceil((VG3_OUTER_META_CODEWORD_BYTES * 8) / BITS_PER_BLOCK); // 220 blocks
const HDR_BLOCKS = Math.ceil((VG3_INNER_HEADER_CODEWORD_BYTES * 8) / BITS_PER_BLOCK); // 108 blocks
const MIN_PAYLOAD_BLOCKS = 96; // minimum room for 1 small RS chunk + GCM tag
const MIN_TOTAL_BLOCKS = META_BLOCKS + HDR_BLOCKS + MIN_PAYLOAD_BLOCKS; // 424 blocks (~168x168+)

interface RobustProfileParams {
  readonly targetQuality: number;
  readonly stepTiers: readonly number[];
  readonly chunkDataBytes: number;
  readonly chunkParityBytes: number;
}

export const ROBUST_PROFILE_PARAMS: Record<RobustProfile, RobustProfileParams> = {
  ROBUST_Q80: {
    targetQuality: 80,
    stepTiers: [16, 24, 40],
    chunkDataBytes: 96,
    chunkParityBytes: 32 // RS(128, 96): corrects up to 16 byte errors / 32 erasures per chunk
  },
  ROBUST_Q85: {
    targetQuality: 85,
    stepTiers: [12, 18, 28],
    chunkDataBytes: 104,
    chunkParityBytes: 24 // RS(128, 104): corrects up to 12 byte errors / 24 erasures per chunk
  }
};

/**
 * Computes exact image- and profile-dependent robust payload capacity (V3-DEEPWATER §3.7).
 */
export function computeDeepwaterCapacity(
  width: number,
  height: number,
  profile: RobustProfile = 'ROBUST_Q80'
): ProfileCapacity {
  const bx = Math.floor(width / 8);
  const by = Math.floor(height / 8);
  const totalBlocks = bx * by;

  if (bx < 4 || by < 4 || totalBlocks < MIN_TOTAL_BLOCKS) {
    return {
      profile,
      maxPayloadBytes: 0,
      suitable: false,
      reason: `Cover (${width}×${height}, ${totalBlocks} 8×8 blocks) is too small for ${profile}; requires at least ${MIN_TOTAL_BLOCKS} aligned 8×8 blocks (~176×176 px or larger).`
    };
  }

  const params = ROBUST_PROFILE_PARAMS[profile];
  const payloadBlocks = totalBlocks - META_BLOCKS - HDR_BLOCKS;
  const rawPayloadBytes = Math.floor((payloadBlocks * BITS_PER_BLOCK) / 8);
  const fullChunkCodeword = params.chunkDataBytes + params.chunkParityBytes;
  const fullChunks = Math.floor(rawPayloadBytes / fullChunkCodeword);
  const remBytes = rawPayloadBytes % fullChunkCodeword;
  const remDataBytes = remBytes > params.chunkParityBytes ? remBytes - params.chunkParityBytes : 0;
  const maxCipherBytes = fullChunks * params.chunkDataBytes + remDataBytes;
  const maxPayloadBytes = Math.max(0, maxCipherBytes - VG2_GCM_TAG_BYTES);

  if (maxPayloadBytes < 16) {
    return {
      profile,
      maxPayloadBytes: 0,
      suitable: false,
      reason: `Cover (${width}×${height}) has insufficient robust capacity under ${profile}.`
    };
  }

  return {
    profile,
    maxPayloadBytes,
    suitable: true
  };
}

/**
 * Computes forward Fisher-Yates block order for the 220 scattered outer metadata blocks.
 */
function getMetaBlockOrder(totalBlocks: number): {
  metaBlocks: Uint32Array;
  metaSet: Set<number>;
} {
  const rng = mulberry32(fnv1a32(VG3_META_SCATTER_SEED));
  const swaps = new Map<number, number>();
  const count = Math.min(META_BLOCKS, totalBlocks);
  const metaBlocks = new Uint32Array(count);
  const metaSet = new Set<number>();

  for (let i = 0; i < count; i++) {
    const remaining = totalBlocks - i;
    const j = i + Math.floor(rng() * remaining);
    const valJ = swaps.get(j) ?? j;
    const valI = swaps.get(i) ?? i;
    if (j !== i) swaps.set(j, valI);
    swaps.delete(i);
    metaBlocks[i] = valJ;
    metaSet.add(valJ);
  }
  return { metaBlocks, metaSet };
}

/**
 * Computes keyed ChaCha20 forward Fisher-Yates block permutation over all non-meta blocks.
 */
function getBodyBlockOrder(
  totalBlocks: number,
  metaSet: ReadonlySet<number>,
  orderKey: Uint8Array,
  orderNonce: Uint8Array,
  neededBlocks: number
): Uint32Array {
  const rng = createChaCha20FloatStream(orderKey, orderNonce, 1);
  const swaps = new Map<number, number>();
  const maxAvail = totalBlocks - metaSet.size;
  const take = Math.min(neededBlocks, maxAvail);
  const out = new Uint32Array(take);
  let outIdx = 0;

  for (let i = 0; i < totalBlocks && outIdx < take; i++) {
    const remaining = totalBlocks - i;
    const j = i + Math.floor(rng() * remaining);
    const valJ = swaps.get(j) ?? j;
    const valI = swaps.get(i) ?? i;
    if (j !== i) swaps.set(j, valI);
    swaps.delete(i);
    if (metaSet.has(valJ)) continue;
    out[outIdx++] = valJ;
  }

  return out;
}

/**
 * QIM binary quantization of scalar projection `p` with step size `delta`:
 *   bit 0 -> nearest even multiple of delta: 2*delta * round(p / (2*delta))
 *   bit 1 -> nearest odd  multiple of delta: 2*delta * round((p - delta) / (2*delta)) + delta
 */
export function qimQuantize(p: number, bit: number, delta: number): number {
  const twoDelta = 2 * delta;
  if (bit === 0) {
    return twoDelta * Math.round(p / twoDelta);
  }
  return twoDelta * Math.round((p - delta) / twoDelta) + delta;
}

/**
 * QIM binary decision + boundary confidence in [0, 1].
 * Confidence = 1 at exact bin center; 0 at midpoint decision boundary.
 */
export function qimDecode(p: number, delta: number): { bit: number; confidence: number } {
  const scaled = p / delta;
  const k = Math.round(scaled);
  const bit = Math.abs(k) & 1;
  const distFromCenter = Math.abs(scaled - k); // in [0, 0.5]
  const confidence = Math.max(0, 1 - 2 * distFromCenter);
  return { bit, confidence };
}

/**
 * Writes `bytes` (MSB-first) into `blockIndices` of luma plane `yPlane` using 4-pair STDM.
 */
function writeBytesToDctBlocks(
  yPlane: Float64Array,
  width: number,
  blockIndices: Uint32Array,
  bytes: Uint8Array,
  delta: number
): void {
  const bxCount = Math.floor(width / 8);
  const totalBits = bytes.length * 8;
  const neededBlocks = Math.ceil(totalBits / BITS_PER_BLOCK);
  const spatial = new Float64Array(64);
  const coeffs = new Float64Array(64);
  const scratch = new Float64Array(64);

  let bitIdx = 0;
  for (let bi = 0; bi < neededBlocks; bi++) {
    const blockId = blockIndices[bi];
    const bx = blockId % bxCount;
    const by = Math.floor(blockId / bxCount);
    const x0 = bx * 8;
    const y0 = by * 8;

    // Load 8x8 luma block (level-shifted by -128)
    for (let r = 0; r < 8; r++) {
      const rowOff = (y0 + r) * width + x0;
      const sOff = r * 8;
      for (let c = 0; c < 8; c++) {
        spatial[sOff + c] = yPlane[rowOff + c] - 128;
      }
    }

    const blockStartBit = bitIdx;
    // Up to 4 passes if clamping against [0, 255] dampens the QIM shift (V3 §3.3).
    // Non-clipped blocks exit immediately on pass 0 (zero overhead on normal photos).
    for (let pass = 0; pass < 4; pass++) {
      dct8x8(spatial, coeffs, scratch);

      let bCur = blockStartBit;
      for (let p = 0; p < BITS_PER_BLOCK && bCur < totalBits; p++, bCur++) {
        const bit = (bytes[bCur >>> 3] >>> (7 - (bCur & 7))) & 1;
        const [idxA, idxB] = STDM_PAIRS[p];
        const ca = coeffs[idxA];
        const cb = coeffs[idxB];
        const proj = (ca - cb) * INV_SQRT_2;
        const targetProj = qimQuantize(proj, bit, delta);
        const diff = (targetProj - proj) * INV_SQRT_2;
        coeffs[idxA] = ca + diff;
        coeffs[idxB] = cb - diff;
      }

      idct8x8(coeffs, spatial, scratch);

      // Orthogonal DC headroom shift (Tier 0 & Tier 1 where overshoot is small):
      // on true single-rail-clipped blocks (bright skies/white margins with minV >= 64,
      // or dark regions with maxV <= 191), shifting all 64 pixels uniformly changes only
      // F[0,0] (untouched by decode) so 100% of the AC STDM projection survives without
      // clipping. Tier 2 (delta > 24) and full-range high-contrast text-edge blocks skip
      // the shift to preserve PSNR and avoid opposite-rail JPEG ringing.
      if (delta <= 24) {
        let minV = Infinity;
        let maxV = -Infinity;
        for (let k = 0; k < 64; k++) {
          const v = spatial[k] + 128;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        if (maxV > 255 && minV >= 64) {
          const shift = Math.min(maxV - 255, minV - 32);
          for (let k = 0; k < 64; k++) spatial[k] -= shift;
        } else if (minV < 0 && maxV <= 191) {
          const shift = Math.min(-minV, 223 - maxV);
          for (let k = 0; k < 64; k++) spatial[k] += shift;
        }
      }

      let clipped = false;
      for (let k = 0; k < 64; k++) {
        const v = spatial[k] + 128;
        if (v < 0) {
          spatial[k] = -128;
          clipped = true;
        } else if (v > 255) {
          spatial[k] = 127;
          clipped = true;
        }
      }
      if (!clipped) break;
    }

    bitIdx = Math.min(totalBits, blockStartBit + BITS_PER_BLOCK);

    // Store modified luma back, clamped to [0, 255]
    for (let r = 0; r < 8; r++) {
      const rowOff = (y0 + r) * width + x0;
      const sOff = r * 8;
      for (let c = 0; c < 8; c++) {
        const v = spatial[sOff + c] + 128;
        yPlane[rowOff + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
}

/**
 * Reads `byteCount` bytes (MSB-first) + minimum per-byte QIM confidences from `blockIndices`.
 */
function readBytesFromDctBlocks(
  yPlane: Float64Array,
  width: number,
  blockIndices: Uint32Array,
  byteCount: number,
  delta: number
): { bytes: Uint8Array; byteConfidences: Float64Array } {
  const bxCount = Math.floor(width / 8);
  const totalBits = byteCount * 8;
  const neededBlocks = Math.ceil(totalBits / BITS_PER_BLOCK);
  const out = new Uint8Array(byteCount);
  const conf = new Float64Array(byteCount);
  conf.fill(1.0);

  const spatial = new Float64Array(64);
  const coeffs = new Float64Array(64);
  const scratch = new Float64Array(64);

  let bitIdx = 0;
  for (let bi = 0; bi < neededBlocks; bi++) {
    const blockId = blockIndices[bi];
    const bx = blockId % bxCount;
    const by = Math.floor(blockId / bxCount);
    const x0 = bx * 8;
    const y0 = by * 8;

    for (let r = 0; r < 8; r++) {
      const rowOff = (y0 + r) * width + x0;
      const sOff = r * 8;
      for (let c = 0; c < 8; c++) {
        spatial[sOff + c] = yPlane[rowOff + c] - 128;
      }
    }

    dct8x8(spatial, coeffs, scratch);

    for (let p = 0; p < BITS_PER_BLOCK && bitIdx < totalBits; p++, bitIdx++) {
      const [idxA, idxB] = STDM_PAIRS[p];
      const proj = (coeffs[idxA] - coeffs[idxB]) * INV_SQRT_2;
      const { bit, confidence } = qimDecode(proj, delta);
      const byteIdx = bitIdx >>> 3;
      if (bit) {
        out[byteIdx] |= 1 << (7 - (bitIdx & 7));
      }
      if (confidence < conf[byteIdx]) {
        conf[byteIdx] = confidence;
      }
    }
  }

  return { bytes: out, byteConfidences: conf };
}

/**
 * Splits encrypted payload into RS chunks and interleaves bytes across all chunks
 * so spatial burst distortion spreads evenly across codewords.
 */
function encodeInterleavedPayload(
  encPayload: Uint8Array,
  profile: RobustProfile
): Uint8Array {
  const { chunkDataBytes, chunkParityBytes } = ROBUST_PROFILE_PARAMS[profile];
  const chunks: Uint8Array[] = [];
  for (let off = 0; off < encPayload.length; off += chunkDataBytes) {
    const slice = encPayload.subarray(off, Math.min(encPayload.length, off + chunkDataBytes));
    chunks.push(rsEncode(slice, chunkParityBytes));
  }

  let totalLen = 0;
  let maxChunkLen = 0;
  for (const c of chunks) {
    totalLen += c.length;
    if (c.length > maxChunkLen) maxChunkLen = c.length;
  }

  const interleaved = new Uint8Array(totalLen);
  let pos = 0;
  for (let col = 0; col < maxChunkLen; col++) {
    for (let ci = 0; ci < chunks.length; ci++) {
      if (col < chunks[ci].length) {
        interleaved[pos++] = chunks[ci][col];
      }
    }
  }
  return interleaved;
}

function decodeInterleavedPayload(
  interleaved: Uint8Array,
  confidences: Float64Array,
  expectedEncPayloadLen: number,
  profile: RobustProfile
): { encPayload: Uint8Array; correctedSymbols: number } | null {
  const { chunkDataBytes, chunkParityBytes } = ROBUST_PROFILE_PARAMS[profile];
  const chunkCount = Math.ceil(expectedEncPayloadLen / chunkDataBytes);
  const chunkLengths: number[] = [];
  let maxChunkLen = 0;
  let totalExpected = 0;

  for (let ci = 0; ci < chunkCount; ci++) {
    const start = ci * chunkDataBytes;
    const dataLen = Math.min(chunkDataBytes, expectedEncPayloadLen - start);
    const cwLen = dataLen + chunkParityBytes;
    chunkLengths.push(cwLen);
    if (cwLen > maxChunkLen) maxChunkLen = cwLen;
    totalExpected += cwLen;
  }

  if (interleaved.length < totalExpected) return null;

  const chunks = chunkLengths.map((len) => new Uint8Array(len));
  const chunkConfs = chunkLengths.map((len) => new Float64Array(len));

  let pos = 0;
  for (let col = 0; col < maxChunkLen; col++) {
    for (let ci = 0; ci < chunkCount; ci++) {
      if (col < chunkLengths[ci]) {
        chunks[ci][col] = interleaved[pos];
        chunkConfs[ci][col] = confidences[pos];
        pos++;
      }
    }
  }

  const out = new Uint8Array(expectedEncPayloadLen);
  let outOff = 0;
  let totalCorrected = 0;

  for (let ci = 0; ci < chunkCount; ci++) {
    const decoded = rsDecodeWithConfidence(chunks[ci], chunkParityBytes, chunkConfs[ci]);
    if (!decoded) return null;
    out.set(decoded.data, outOff);
    outOff += decoded.data.length;
    totalCorrected += decoded.correctedErrors;
  }

  return { encPayload: out, correctedSymbols: totalCorrected };
}

/**
 * Discovers valid VG v3 outer metadata from a luma plane without requiring the user
 * to specify profile or QIM tier (V3-DEEPWATER §3.4, §5.1).
 */
export function probeVg3OuterMeta(
  yPlane: Float64Array,
  width: number,
  height: number
): { meta: Vg3OuterMeta; delta: number; metaCorrected: number; metaSet: Set<number> } | null {
  const bx = Math.floor(width / 8);
  const by = Math.floor(height / 8);
  const totalBlocks = bx * by;
  if (totalBlocks < MIN_TOTAL_BLOCKS) return null;

  const { metaBlocks, metaSet } = getMetaBlockOrder(totalBlocks);

  // Deduplicated candidate step sizes across ROBUST_Q80 & ROBUST_Q85
  const candidateDeltas = [16, 24, 40, 12, 18, 28];
  for (const delta of candidateDeltas) {
    const { bytes, byteConfidences } = readBytesFromDctBlocks(
      yPlane,
      width,
      metaBlocks,
      VG3_OUTER_META_CODEWORD_BYTES,
      delta
    );
    const rsRes = rsDecodeWithConfidence(bytes, VG3_OUTER_META_RS_PARITY, byteConfidences);
    if (!rsRes) continue;
    const meta = unpackOuterMeta(rsRes.data);
    if (!meta) continue;
    const profileParams = ROBUST_PROFILE_PARAMS[meta.profile];
    const expectedDelta = profileParams.stepTiers[meta.tier];
    if (expectedDelta === delta) {
      return { meta, delta, metaCorrected: rsRes.correctedErrors, metaSet };
    }
  }
  return null;
}

/**
 * Decodes an M7 Deepwater (VG v3) image with automatic profile/tier discovery,
 * Reed-Solomon error+erasure recovery, and AES-256-GCM authentication.
 */
export async function decodeDeepwater(
  stego: PixelBuffer,
  passphrase: string,
  options?: { argon2Params?: Argon2Params; preDerivedKeys?: Vg3DerivedKeys }
): Promise<TextDecodeResult> {
  const t0 = performance.now();
  const { width, height, data } = stego;
  if (width <= 0 || height <= 0 || data.length !== width * height * 4) {
    throw new StegoError('INVALID_IMAGE', 'Could not decode image buffer.');
  }
  if (width * height > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', 'Image exceeds 40 MP safety ceiling.');
  }

  const yPlane = rgbaToLuma(data, width, height);
  const found = probeVg3OuterMeta(yPlane, width, height);
  if (!found) {
    throw new StegoError(
      'MAGIC_MISMATCH',
      'No valid VG v3 Deepwater metadata found in this image.'
    );
  }

  const { meta, delta, metaCorrected, metaSet } = found;
  const capacity = computeDeepwaterCapacity(width, height, meta.profile);
  if (!capacity.suitable) {
    throw new StegoError('ROBUST_COVER_UNSUITABLE', capacity.reason ?? 'Cover unsuitable.');
  }

  const keys =
    options?.preDerivedKeys ??
    (await deriveVg3Keys(
      passphrase,
      meta.salt,
      options?.argon2Params ?? PRODUCTION_ARGON2_PARAMS
    ));

  const totalBlocks = Math.floor(width / 8) * Math.floor(height / 8);
  // Step 1: Read & RS-decode the 54-byte encrypted header codeword
  const allBodyBlocks = getBodyBlockOrder(
    totalBlocks,
    metaSet,
    keys.orderKey,
    keys.orderNonce,
    totalBlocks - metaSet.size
  );

  const hdrBlockSlice = allBodyBlocks.subarray(0, HDR_BLOCKS);
  const { bytes: hdrCw, byteConfidences: hdrConf } = readBytesFromDctBlocks(
    yPlane,
    width,
    hdrBlockSlice,
    VG3_INNER_HEADER_CODEWORD_BYTES,
    delta
  );
  const hdrRs = rsDecodeWithConfidence(hdrCw, VG3_INNER_HEADER_RS_PARITY, hdrConf);
  if (!hdrRs) {
    throw new StegoError(
      'AUTH_FAILED',
      'Authentication failed — wrong passphrase or unrecoverable header damage.'
    );
  }

  const { payloadLength, innerHeader } = await decryptVg3Header({
    outerMeta: meta,
    encHeader: hdrRs.data,
    keys,
    width,
    height,
    maxPayloadBytes: capacity.maxPayloadBytes
  });

  // Step 2: Compute exact interleaved payload codeword length & read remaining blocks
  const encPayloadLen = payloadLength + VG2_GCM_TAG_BYTES;
  const { chunkDataBytes, chunkParityBytes } = ROBUST_PROFILE_PARAMS[meta.profile];
  const chunkCount = Math.ceil(encPayloadLen / chunkDataBytes);
  const interleavedBytes = encPayloadLen + chunkCount * chunkParityBytes;
  const payloadBlocksNeeded = Math.ceil((interleavedBytes * 8) / BITS_PER_BLOCK);

  if (HDR_BLOCKS + payloadBlocksNeeded > allBodyBlocks.length) {
    throw new StegoError(
      'PAYLOAD_TRUNCATED',
      'Declared VG v3 payload exceeds available DCT blocks.'
    );
  }

  const payloadBlockSlice = allBodyBlocks.subarray(
    HDR_BLOCKS,
    HDR_BLOCKS + payloadBlocksNeeded
  );
  const { bytes: interleavedRaw, byteConfidences: interleavedConf } = readBytesFromDctBlocks(
    yPlane,
    width,
    payloadBlockSlice,
    interleavedBytes,
    delta
  );

  const payloadRs = decodeInterleavedPayload(
    interleavedRaw,
    interleavedConf,
    encPayloadLen,
    meta.profile
  );
  if (!payloadRs) {
    throw new StegoError(
      'PAYLOAD_TAMPERED',
      'Unrecoverable payload damage — Reed-Solomon error correction capacity exceeded.'
    );
  }

  const { text, byteLength } = await decryptVg3Payload({
    outerMeta: meta,
    innerHeader,
    encPayload: payloadRs.encPayload,
    keys,
    width,
    height
  });

  return {
    kind: 'text',
    mode: 'deepwater',
    protocolVersion: 'v3',
    robustProfile: meta.profile,
    correctedSymbols: metaCorrected + hdrRs.correctedErrors + payloadRs.correctedSymbols,
    authenticated: true,
    text,
    byteLength,
    elapsedMs: performance.now() - t0
  };
}

/**
 * Embeds an encrypted payload using M7 Deepwater (VG v3) with closed-loop pixel +
 * JPEG Q80/Q85 4:2:0 self-check and adaptive QIM tier retry (V3-DEEPWATER §3.6).
 *
 * NEVER silently falls back to spatial LSB modes.
 */
export async function embedDeepwater(
  cover: PixelBuffer,
  options: EmbedOptions
): Promise<EmbedResult> {
  const t0 = performance.now();

  if (
    !cover ||
    cover.width <= 0 ||
    cover.height <= 0 ||
    cover.data.length !== cover.width * cover.height * 4
  ) {
    throw new StegoError('INVALID_IMAGE', 'Could not decode cover image.');
  }
  if (cover.width * cover.height > MAX_DECODE_PIXELS) {
    throw new StegoError('IMAGE_TOO_LARGE', 'Image exceeds 40 MP safety ceiling.');
  }

  if (!options.allowWeakPassphrase) {
    assertStrongPassphrase(options.key);
  }

  const profile: RobustProfile = options.robustProfile ?? 'ROBUST_Q80';
  const capacity = computeDeepwaterCapacity(cover.width, cover.height, profile);
  if (!capacity.suitable) {
    throw new StegoError('ROBUST_COVER_UNSUITABLE', capacity.reason ?? 'Cover unsuitable for M7.');
  }

  const message = options.message ?? '';
  const plainBytes = encodeUtf8(message);
  if (plainBytes.length === 0) {
    throw new StegoError('EMPTY_MESSAGE', 'Enter a payload message first');
  }
  if (plainBytes.length > capacity.maxPayloadBytes) {
    throw new StegoError(
      'ROBUST_CAPACITY_EXCEEDED',
      `Payload (${plainBytes.length.toLocaleString('en-US')} B) exceeds ${profile} robust capacity (${capacity.maxPayloadBytes.toLocaleString('en-US')} B) for this image. Shorten the message, use a larger cover, or explicitly switch to Capacity mode.`,
      {
        neededBits: plainBytes.length * 8,
        capacityBits: capacity.maxPayloadBytes * 8
      }
    );
  }

  const opaqueCover = flattenOpaqueRgba(cover);
  const { width, height } = opaqueCover;
  const totalBlocks = Math.floor(width / 8) * Math.floor(height / 8);
  const profileParams = ROBUST_PROFILE_PARAMS[profile];
  const argon2Params = options.argon2Override ?? PRODUCTION_ARGON2_PARAMS;

  // Derive Argon2id master + subkeys ONCE per embed (reused cleanly across tier retries)
  const salt = options.salt ? new Uint8Array(options.salt) : randomBytes(16);
  const headerNonce = options.headerNonce ? new Uint8Array(options.headerNonce) : randomBytes(12);
  const payloadNonce = options.payloadNonce ? new Uint8Array(options.payloadNonce) : randomBytes(12);
  const derivedKeys = await deriveVg3Keys(options.key, salt, argon2Params);

  const { metaBlocks, metaSet } = getMetaBlockOrder(totalBlocks);

  for (let tier = 0; tier < profileParams.stepTiers.length; tier++) {
    const delta = profileParams.stepTiers[tier];

    const envelope = await encryptVg3({
      plaintextBytes: plainBytes,
      passphrase: options.key,
      profile,
      tier,
      width,
      height,
      salt,
      headerNonce,
      payloadNonce,
      preDerivedKeys: derivedKeys,
      allowWeakPassphrase: true // already validated above
    });

    const metaCw = rsEncode(envelope.outerMeta.raw, VG3_OUTER_META_RS_PARITY);
    const hdrCw = rsEncode(envelope.encHeader, VG3_INNER_HEADER_RS_PARITY);
    const payloadInterleaved = encodeInterleavedPayload(envelope.encPayload, profile);
    const payloadBlocksNeeded = Math.ceil((payloadInterleaved.length * 8) / BITS_PER_BLOCK);

    const bodyBlocks = getBodyBlockOrder(
      totalBlocks,
      metaSet,
      envelope.orderKey,
      envelope.orderNonce,
      HDR_BLOCKS + payloadBlocksNeeded
    );

    const planes = rgbaToYCbCr(opaqueCover.data, width, height);
    writeBytesToDctBlocks(planes.y, width, metaBlocks, metaCw, delta);
    writeBytesToDctBlocks(planes.y, width, bodyBlocks.subarray(0, HDR_BLOCKS), hdrCw, delta);
    writeBytesToDctBlocks(
      planes.y,
      width,
      bodyBlocks.subarray(HDR_BLOCKS, HDR_BLOCKS + payloadBlocksNeeded),
      payloadInterleaved,
      delta
    );

    const outRgba = yCbCrToRgba(planes);
    const candidate: PixelBuffer = { width, height, data: outRgba };

    // Closed-loop post-embed + deterministic JPEG transport self-check (V3-DEEPWATER §3.6)
    let selfCheckPassed = true;
    if (!options.skipTransportSelfCheck) {
      selfCheckPassed = false;
      try {
        const directDec = await decodeDeepwater(candidate, options.key, {
          preDerivedKeys: derivedKeys
        });
        if (directDec.text === message) {
          // Simulate 10 quality points stricter under Annex K (Q70 ≈ MozJPEG Q80 Robidoux + trellis)
          const selfCheckQuality = Math.max(55, profileParams.targetQuality - 10);
          const transcoded = simulateJpegTransport(candidate, selfCheckQuality);
          const transDec = await decodeDeepwater(transcoded, options.key, {
            preDerivedKeys: derivedKeys
          });
          // Require strict RS headroom (<= 2 corrected symbols at Q-10) on lower tiers
          const isLastTier = tier === profileParams.stepTiers.length - 1;
          const marginOk = isLastTier || (transDec.correctedSymbols ?? 0) <= 2;
          if (transDec.text === message && marginOk) {
            selfCheckPassed = true;
          }
        }
      } catch {
        selfCheckPassed = false;
      }
    }

    if (selfCheckPassed) {
      const deltaStats = computeDeltaStats(opaqueCover, candidate);
      return {
        output: candidate,
        stats: {
          protocolVersion: 'v3',
          robustProfile: profile,
          robustTierUsed: tier,
          selfCheckPassed: !options.skipTransportSelfCheck,
          psnr: deltaStats.psnr,
          maxChannelDelta: deltaStats.maxChannelDelta,
          alteredPixels: deltaStats.alteredPixels,
          totalPixels: deltaStats.totalPixels,
          alteredPercent: deltaStats.alteredPercent,
          capacityBytes: capacity.maxPayloadBytes,
          capacityBits: capacity.maxPayloadBytes * 8,
          usedBits: (metaCw.length + hdrCw.length + payloadInterleaved.length) * 8,
          payloadBytes: plainBytes.length,
          elapsedMs: performance.now() - t0
        }
      };
    }
  }

  throw new StegoError(
    'TRANSPORT_SELF_CHECK_FAILED',
    `M7 Deepwater closed-loop JPEG Q${profileParams.targetQuality} verification failed across all permitted quantization tiers on this cover image. Try a different photograph or a shorter payload — no silent fallback to LSB was performed.`
  );
}
