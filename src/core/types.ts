export type AttackMode = 'deepwater' | 'ghost' | 'storm' | 'edge' | 'fringe' | 'glitch' | 'mask';

export type ProtocolVersion = 'v3' | 'v2' | 'v1';

export type RobustProfile = 'ROBUST_Q80' | 'ROBUST_Q85';

export type ProductProfile = 'ROBUST_Q80' | 'ROBUST_Q85' | 'CAPACITY' | 'ART';

export interface ProfileCapacity {
  profile: ProductProfile;
  maxPayloadBytes: number;
  suitable: boolean;
  reason?: string;
}

export const ATTACK_MODES: readonly AttackMode[] = [
  'deepwater',
  'ghost',
  'storm',
  'edge',
  'fringe',
  'glitch',
  'mask'
] as const;

export const LEGACY_SPATIAL_MODES: readonly AttackMode[] = [
  'ghost',
  'storm',
  'edge',
  'fringe',
  'glitch'
] as const;

export interface ModeMeta {
  readonly id: AttackMode;
  readonly code: string;
  readonly name: string;
  readonly shortDesc: string;
  readonly threatPosture: string;
  readonly bitPlane: number | 'bits 1-0' | 'DCT AC';
  readonly hasSlider: boolean;
  readonly sliderLabel?: string;
  readonly sliderDefault: number;
  readonly sliderUnit?: string;
  readonly requiresGuest: boolean;
}

export const MODE_CATALOG: Record<AttackMode, ModeMeta> = {
  deepwater: {
    id: 'deepwater',
    code: 'M7',
    name: 'Deepwater',
    shortDesc:
      'Robust transform-domain luma DCT + STDM + Reed–Solomon ECC — tested through JPEG Q80 4:2:0.',
    threatPosture:
      'Argon2id (64 MiB) + AES-256-GCM + closed-loop JPEG Q80 verification before export.',
    bitPlane: 'DCT AC',
    hasSlider: false,
    sliderDefault: 1,
    requiresGuest: false
  },
  ghost: {
    id: 'ghost',
    code: 'M1',
    name: 'Ghost Byte',
    shortDesc: 'Invisible bit-0 embed across a key-shuffled channel permutation.',
    threatPosture: 'Imperceptible to the eye; detectable by plane-0 LSB histograms.',
    bitPlane: 0,
    hasSlider: false,
    sliderDefault: 1,
    requiresGuest: false
  },
  storm: {
    id: 'storm',
    code: 'M2',
    name: 'Adversarial Storm',
    shortDesc: 'Deterministic noise wash seeded by key, then bit-0 keyed payload embed.',
    threatPosture: 'Whole-frame plane-0 scramble resembles adversarial perturbation residue.',
    bitPlane: 0,
    hasSlider: true,
    sliderLabel: 'Storm Amplitude',
    sliderDefault: 1,
    sliderUnit: 'lv',
    requiresGuest: false
  },
  edge: {
    id: 'edge',
    code: 'M3',
    name: 'Edge Camo',
    shortDesc: 'Quantized Sobel gradient ranking targets high-frequency edges first.',
    threatPosture: 'Flat regions remain untouched when payload fits inside top 35% edges.',
    bitPlane: 0,
    hasSlider: false,
    sliderDefault: 1,
    requiresGuest: false
  },
  fringe: {
    id: 'fringe',
    code: 'M4',
    name: 'Spectral Fringe',
    shortDesc: 'Chromatic R/B horizontal split with payload hidden in bit-plane 2.',
    threatPosture: 'Leaves plane-0 untouched; bypasses naive plane-0 LSB scanners.',
    bitPlane: 2,
    hasSlider: true,
    sliderLabel: 'Chromatic Split',
    sliderDefault: 6,
    sliderUnit: 'px',
    requiresGuest: false
  },
  glitch: {
    id: 'glitch',
    code: 'M5',
    name: 'Datamosh Veil',
    shortDesc: 'Key-seeded band shifts and channel rotations masking a bit-0 payload.',
    threatPosture: 'Loud glitch camouflage discourages casual bit-plane inspection.',
    bitPlane: 0,
    hasSlider: true,
    sliderLabel: 'Glitch Intensity',
    sliderDefault: 6,
    sliderUnit: 'lv',
    requiresGuest: false
  },
  mask: {
    id: 'mask',
    code: 'M6',
    name: 'Double Exposure',
    shortDesc:
      'Buries a 2-bpp quantized second image in bits 1–0 of RGB (visible signature — art/watermarks, not covert).',
    threatPosture:
      'Quantized 2-bpp layer leaves a measurable plane-1/0 signature; suitable for art/watermarks, weak for secrecy.',
    bitPlane: 'bits 1-0',
    hasSlider: false,
    sliderDefault: 1,
    requiresGuest: true
  }
};

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type StegoErrorCode =
  | 'EMPTY_MESSAGE'
  | 'WEAK_PASSPHRASE'
  | 'CAPACITY_EXCEEDED'
  | 'ROBUST_CAPACITY_EXCEEDED'
  | 'ROBUST_COVER_UNSUITABLE'
  | 'ROBUST_PARAMETER_EXHAUSTED'
  | 'TRANSPORT_SELF_CHECK_FAILED'
  | 'UNSUPPORTED_PROTOCOL'
  | 'WRONG_MODE'
  | 'AUTH_FAILED'
  | 'PAYLOAD_TAMPERED'
  | 'MAGIC_MISMATCH'
  | 'WRONG_KEY'
  | 'CORRUPT_LENGTH'
  | 'PAYLOAD_TRUNCATED'
  | 'INVALID_UTF8'
  | 'WORKER_TIMEOUT'
  | 'MISSING_GUEST'
  | 'INVALID_IMAGE'
  | 'IMAGE_TOO_LARGE'
  | 'TEXT_UNSUPPORTED_IN_MASK';

export interface StegoErrorDetails {
  neededBits?: number;
  capacityBits?: number;
  detectedMode?: AttackMode;
  detectedVersion?: ProtocolVersion;
  declaredLength?: number;
}

export class StegoError extends Error {
  readonly code: StegoErrorCode;
  readonly details: StegoErrorDetails;

  constructor(code: StegoErrorCode, message: string, details: StegoErrorDetails = {}) {
    super(message);
    this.name = 'StegoError';
    this.code = code;
    this.details = details;
  }
}

export interface EmbedOptions {
  mode: AttackMode;
  key: string;
  message?: string;
  slider?: number;
  guest?: PixelBuffer;
  /** Robust profile for M7 Deepwater (default 'ROBUST_Q80') */
  robustProfile?: RobustProfile;
  /** Protocol version: 'v3' (M7 Deepwater Argon2id), 'v2' (spatial PBKDF2), or 'v1' (legacy) */
  protocolVersion?: ProtocolVersion;
  /** Optional explicit 16-byte salt for deterministic tests only (production uses CSPRNG) */
  salt?: Uint8Array;
  /** Optional explicit 12-byte header nonce for deterministic tests only */
  headerNonce?: Uint8Array;
  /** Optional explicit 12-byte payload nonce for deterministic tests only */
  payloadNonce?: Uint8Array;
  /** Optional PBKDF2 iteration override for fast property testing (VG v2 only) */
  kdfIterations?: number;
  /** Optional Argon2id parameter override for fast property testing (VG v3 tests only) */
  argon2Override?: { memorySize: number; iterations: number; parallelism: number };
  /** Skip mandatory passphrase strength enforcement ONLY for legacy v1/v2 backward-compat tests */
  allowWeakPassphrase?: boolean;
  /** Skip closed-loop JPEG self-check ONLY when testing raw codec internals */
  skipTransportSelfCheck?: boolean;
}

export interface DecodeOptions {
  /** 'auto' (unified detect VG v3 -> VG v2 -> VG v1), 'v3', 'v2', or 'v1' */
  protocolVersion?: ProtocolVersion | 'auto';
  /** Optional PBKDF2 iteration override for fast property testing (VG v2 only) */
  kdfIterations?: number;
  /** Optional Argon2id parameter override for fast property testing (VG v3 tests only) */
  argon2Override?: { memorySize: number; iterations: number; parallelism: number };
}

export interface EmbedStats {
  protocolVersion: ProtocolVersion;
  robustProfile?: RobustProfile;
  robustTierUsed?: number;
  selfCheckPassed?: boolean;
  psnr: number;
  maxChannelDelta: number;
  alteredPixels: number;
  totalPixels: number;
  alteredPercent: number;
  capacityBytes: number;
  capacityBits: number;
  usedBits: number;
  payloadBytes: number;
  guestWidth?: number;
  guestHeight?: number;
  elapsedMs: number;
  edgePurityTop35?: boolean;
}

export interface EmbedResult {
  output: PixelBuffer;
  stats: EmbedStats;
}

export interface TextDecodeResult {
  kind: 'text';
  mode: AttackMode;
  protocolVersion: ProtocolVersion;
  robustProfile?: RobustProfile;
  correctedSymbols?: number;
  authenticated: boolean;
  text: string;
  byteLength: number;
  elapsedMs: number;
}

export interface ImageDecodeResult {
  kind: 'image';
  mode: 'mask';
  protocolVersion: ProtocolVersion;
  authenticated: false;
  image: PixelBuffer;
  elapsedMs: number;
}

export type DecodeResult = TextDecodeResult | ImageDecodeResult;
