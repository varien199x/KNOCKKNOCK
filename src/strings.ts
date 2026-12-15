import type { AttackMode } from './core/types.ts';

export const STRINGS = {
  app: {
    brand: 'SPECTRE//STEGO',
    version: 'VG v3.0 · DEEPWATER',
    tagline:
      'Local encrypted steganography with M7 Deepwater transform-domain embedding — tested through JPEG quality 80, 4:2:0 chroma subsampling.',
    tabs: {
      inject: 'EMBED',
      decode: 'DECODE',
      manual: 'FIELD MANUAL'
    }
  },
  ingest: {
    coverHeading: '01 / COVER IMAGE',
    coverDropTitle: 'DROP COVER IMAGE OR BROWSE',
    coverDropHint:
      'PNG, JPEG, WebP, AVIF up to 30 MB. Downsampled locally to <= 1400 px; alpha flattened to opaque sRGB.',
    alphaFlattenedNote:
      'Alpha channel flattened to opaque sRGB on ingest (transparency is discarded and never carries payload bits).',
    guestHeading: 'HIDDEN GUEST IMAGE (2 BPP ART LAYER)',
    guestDropTitle: 'DROP BURIED IMAGE OR BROWSE',
    guestDropHint: 'Unauthenticated 2-bpp quantized art layer; stretched on decode.',
    decodeDropTitle: 'DROP IMAGE TO DECODE OR BROWSE',
    decodeDropHint:
      'Auto-detects VG v3 (M7 Deepwater PNG/JPEG Q80), VG v2 (lossless PNG), and VG v1 legacy.',
    errUnsupportedType:
      'Unsupported file format — upload a browser-decodable PNG, JPEG, WebP, or AVIF image.',
    errTooLarge:
      'File exceeds 30 MB limit — resize or compress the source image before uploading.',
    errDecodeFailed:
      'Could not decode image file — the file may be corrupted or unsupported.',
    errTooManyPixels: 'Image exceeds the 40 MP safety ceiling — resize before loading.'
  },
  inject: {
    styleHeading: '02 / EMBEDDING PROFILE',
    payloadHeading: '03 / PAYLOAD & ENCRYPTION PASSPHRASE',
    messageLabel: 'SECRET PAYLOAD (UTF-8)',
    messagePlaceholder: 'Enter coordinates, notes, or multi-script UTF-8 text...',
    keyLabel: 'ENCRYPTION PASSPHRASE',
    keyPlaceholder: 'Minimum 12 characters / >= 48 bits entropy — or click GENERATE',
    rememberKeyLabel: 'Remember passphrase in localStorage (readable by browser extensions)',
    keyHint:
      'Mandatory strong passphrase enforced by core & UI. Keys are never recoverable and stay in volatile RAM unless opted in above.',
    protocolLabel: 'COMPATIBILITY PROTOCOL',
    runCta: 'EMBED ENCRYPTED PAYLOAD ▸',
    runningCta: 'DERIVING ARGON2ID & VERIFYING JPEG Q80...',
    runningSpatialCta: 'DERIVING KEY & EMBEDDING...',
    missingGuestError: 'Pick a hidden image first',
    emptyMessageError: 'Enter a payload message first',
    maskModeTextHint:
      'Double Exposure is an unauthenticated 2-bpp art profile for images, not encrypted text.',
    oversizeError: (neededBits: number, capacityBits: number): string =>
      `Payload (${neededBits.toLocaleString('en-US')} bits) exceeds capacity (${capacityBits.toLocaleString('en-US')} bits) — shorten the message or use a larger image`
  },
  output: {
    heading: '04 / OUTPUT LAB',
    tabs: {
      result: 'RESULT',
      diff: 'FORENSIC DIFF',
      bitplane: 'BIT PLANE'
    },
    diffGainLabel: 'AMPLIFICATION GAIN',
    diffLegend: 'RED = DARKENED  |  GREEN = BRIGHTENED  |  BASE LUMINANCE SUPPRESSED',
    bitplaneChannelLabel: 'CHANNEL',
    bitplaneBitLabel: 'BIT PLANE',
    exportCta: 'EXPORT LOSSLESS PNG',
    opsecFilenameLabel: 'Cover-story filename (IMG_xxxx.png — hides mode & timestamp)',
    jpegWarning:
      'Robust M7 Deepwater is tested through JPEG quality 80, 4:2:0 chroma subsampling (original file attachments still recommended). Spatial Capacity modes (VG v2) require pixel-identical lossless PNG delivery.'
  },
  delivery: {
    heading: 'TRANSPORT & DELIVERY GUIDANCE',
    ruleLine:
      'THE LAST-PIXEL RULE: Perform all cropping, resizing, grading, and grain BEFORE embedding. Embed is always the final step before export.',
    pipelineLine:
      'edit -> grade -> grain -> crop -> resize -> FINAL FRAME -> EMBED -> export PNG -> share original file',
    grainTip:
      'M7 Deepwater is tested through JPEG Q80 4:2:0 (and two Q85 passes), but cropping or resizing still breaks block alignment. Prefer original file attachments whenever available.',
    safeChannels:
      'ROBUST M7 (VG v3): Tested through JPEG Q80 4:2:0 and original file attachments (Discord file, email, Drive, AirDrop).',
    unsafeChannels:
      'UNSUPPORTED / DESTRUCTIVE: Cropping, resizing, screenshots, heavy recompression below Q80; Capacity LSB modes require pixel-identical PNG.'
  },
  decode: {
    heading: 'UNIFIED PAYLOAD RECOVERY',
    modeLabel: 'MANUAL MODE OVERRIDE (ADVANCED)',
    keyLabel: 'ENCRYPTION PASSPHRASE',
    keyPlaceholder: 'Enter the encryption passphrase used during embedding',
    extractCta: 'EXTRACT ◂',
    extractingCta: 'DETECTING FORMAT & DERIVING KEY...',
    copyCta: 'COPY PLAINTEXT',
    copiedCta: 'COPIED',
    downloadBuriedCta: 'SAVE BURIED PNG',
    recoveryHelpCta: 'RECOVERY HELP ▸',
    recoveryHelpCloseCta: 'HIDE RECOVERY HELP ▾',
    errAuthFailed:
      'Authentication failed — wrong passphrase, wrong mode, or unsupported transport damage (crop/resize/heavy recompression)',
    errPayloadTampered:
      'Integrity check failed (AES-256-GCM tag mismatch) — unrecoverable payload damage or tampering in transit',
    errMagicMismatch:
      'Magic mismatch — no valid VG v3 / v2 / v1 payload detected (wrong mode, wrong passphrase, or destroyed transport)',
    errCorruptLength: 'Corrupt length field — declared length is zero or exceeds 5 MB protocol cap',
    errPayloadTruncated:
      'Payload truncated — image has fewer slots/blocks than declared payload length',
    errInvalidUtf8:
      'Decrypted payload is not valid UTF-8 — bitstream corrupted or unauthenticated legacy key mismatch',
    errWrongMode: (detectedName: string, selectedName: string): string =>
      `Wrong mode — valid payload detected in ${detectedName}, not ${selectedName}`,
    errWrongKeyUtf8:
      'Wrong key (invalid UTF-8) — legacy VG v1 Edge Camo header matched, but keystream failed UTF-8 validation',
    errWorkerTimeout: 'Worker timed out after 30 s — terminated and recovered cleanly'
  },
  threatModel: {
    title: 'FOUR-PROPERTY THREAT MODEL & ZERO-NETWORK PRIVACY',
    privacyLine:
      '100% local execution with self-hosted assets and CSP connect-src none. Passphrases remain in volatile RAM unless you opt in to localStorage.',
    securityLine:
      'Confidentiality: Argon2id (64 MiB, t=3, p=1) + HKDF-SHA-256 + AES-256-GCM with mandatory strong passphrases. Integrity: dual AES-256-GCM tags bound to outer metadata & dimensions. Robustness: M7 Deepwater is tested through independent MozJPEG/libjpeg Q80 4:2:0 (no crop/resize claim). Stealth: visually subtle and robust to listed transforms; statistical detectability depends on image content and occupancy (never claimed undetectable).'
  },
  exportFilename: (mode: AttackMode, now: Date = new Date()): string => {
    const pad = (n: number): string => String(n).padStart(2, '0');
    const yyyy = now.getFullYear();
    const mm = pad(now.getMonth() + 1);
    const dd = pad(now.getDate());
    const hh = pad(now.getHours());
    const min = pad(now.getMinutes());
    const ss = pad(now.getSeconds());
    return `spectre_${mode}_${yyyy}${mm}${dd}_${hh}${min}${ss}.png`;
  },
  coverStoryFilename: (): string => {
    const buf = new Uint16Array(1);
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
      globalThis.crypto.getRandomValues(buf);
    } else {
      buf[0] = Math.floor(Math.random() * 9000);
    }
    const num = 1000 + (buf[0] % 9000);
    return `IMG_${num}.png`;
  }
} as const;
