import type { AttackMode } from './core/types.ts';

export const STRINGS = {
  app: {
    brand: 'SPECTRE//STEGO',
    version: 'VG v2.0',
    tagline:
      'Upload an image, pick an attack style, walk away with a new picture carrying authenticated secrets nobody can see.',
    tabs: {
      inject: 'INJECT',
      decode: 'DECODE',
      manual: 'FIELD MANUAL'
    }
  },
  ingest: {
    coverHeading: '01 / COVER CARRIER',
    coverDropTitle: 'DROP COVER IMAGE OR BROWSE',
    coverDropHint:
      'PNG, JPEG, WebP, AVIF up to 30 MB. Downsampled locally to <= 1400 px; alpha flattened to opaque sRGB.',
    alphaFlattenedNote:
      'Alpha channel flattened to opaque sRGB on ingest (transparency is discarded and never carries payload bits).',
    guestHeading: 'HIDDEN GUEST IMAGE (2 BPP)',
    guestDropTitle: 'DROP BURIED IMAGE OR BROWSE',
    guestDropHint: 'Center-cropped if larger than cover; stretched on decode.',
    decodeDropTitle: 'DROP STEGO PNG OR BROWSE',
    decodeDropHint: 'Lossless PNG required for reliable bit-plane extraction.',
    errUnsupportedType:
      'Unsupported file format — upload a browser-decodable PNG, JPEG, WebP, or AVIF image.',
    errTooLarge:
      'File exceeds 30 MB limit — resize or compress the source image before uploading.',
    errDecodeFailed:
      'Could not decode image file — the file may be corrupted or unsupported.',
    errTooManyPixels: 'Image exceeds the 40 MP safety ceiling — resize before loading.'
  },
  inject: {
    styleHeading: '02 / ATTACK STYLE',
    payloadHeading: '03 / PAYLOAD & KEY',
    messageLabel: 'SECRET PAYLOAD (UTF-8)',
    messagePlaceholder: 'Enter coordinates, keys, manifesto, or multi-script UTF-8 text...',
    keyLabel: 'MASKING PASSPHRASE',
    keyPlaceholder: 'Shared passphrase (PBKDF2-SHA256 600k + AES-256-GCM in VG v2)',
    rememberKeyLabel: 'Remember passphrase in localStorage (readable by browser extensions)',
    keyHint:
      'Keys are never recoverable. Passphrases stay in volatile RAM unless you opt in above. Messages and images are never stored.',
    protocolLabel: 'PROTOCOL VERSION',
    runCta: 'RUN ATTACK ▸',
    runningCta: 'DERIVING KEY & EMBEDDING...',
    missingGuestError: 'Pick a hidden image first',
    emptyMessageError: 'Enter a payload message first',
    maskModeTextHint:
      'Double Exposure embeds a second image, not text. Switch to M1–M5 for text payloads.',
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
      'PNG / lossless WebP / GIF-safe export only. JPEG recompression or lossy messaging apps (SMS, WhatsApp standard, X/Twitter re-encode) will destroy LSB-class payloads. Share as lossless PNG (e.g., Discord file upload, Signal original, Drive, email attachment).'
  },
  delivery: {
    heading: 'DELIVERY RULES — THE LAST-PIXEL RULE',
    ruleLine:
      'THE LAST-PIXEL RULE: The stego image must be the FINAL artifact. Nothing may modify a single pixel after embedding.',
    pipelineLine:
      'edit -> grade -> grain -> crop -> resize -> FINAL FRAME -> EMBED -> export PNG -> attach as FILE (EMBED IS ALWAYS LAST)',
    grainTip:
      'Apply film grain BEFORE embedding so the payload rides inside the grain texture — post-embed grain destroys LSBs.',
    safeChannels:
      'SAFE (attach as FILE): Discord file upload, email attachment, cloud link (Drive/Dropbox/S3), AirDrop, Signal original/file.',
    unsafeChannels:
      'UNSAFE (destroys payload): inline chat image previews, screenshots, social feeds (X/IG/WhatsApp standard), "Save Image" from chat clients, or any crop/resize/filter after embed.'
  },
  decode: {
    heading: 'PAYLOAD RECOVERY',
    modeLabel: 'ATTACK MODE USED',
    keyLabel: 'DECODING PASSPHRASE',
    keyPlaceholder: 'Enter the exact passphrase used during injection',
    extractCta: 'EXTRACT ◂',
    extractingCta: 'DERIVING KEY & EXTRACTING...',
    copyCta: 'COPY PLAINTEXT',
    copiedCta: 'COPIED',
    downloadBuriedCta: 'SAVE BURIED PNG',
    recoveryHelpCta: 'RECOVERY HELP ▸',
    recoveryHelpCloseCta: 'HIDE RECOVERY HELP ▾',
    errAuthFailed:
      'Authentication failed — wrong passphrase, wrong mode, or corrupted header (was this saved as JPEG?)',
    errPayloadTampered:
      'Integrity check failed (GCM tag mismatch) — header authenticated, but payload bytes were tampered with or corrupted in transit',
    errMagicMismatch: 'Magic mismatch — wrong mode or key',
    errCorruptLength: 'Corrupt length field — declared length is zero or exceeds 5 MB protocol cap',
    errPayloadTruncated:
      'Payload truncated — image has fewer channel bits than declared payload length',
    errInvalidUtf8:
      'Decrypted payload is not valid UTF-8 — bitstream corrupted or unauthenticated key mismatch',
    errWrongMode: (detectedName: string, selectedName: string): string =>
      `Wrong mode — valid payload detected in ${detectedName}, not ${selectedName}`,
    errWrongKeyUtf8:
      'Wrong key (invalid UTF-8) — VG v1 Edge Camo header matched, but keystream failed UTF-8 validation',
    errWorkerTimeout:
      'Worker timed out after 30 s — terminated and recovered cleanly'
  },
  threatModel: {
    title: 'HONEST THREAT MODEL & PRIVACY',
    privacyLine:
      '100% client-side execution. Zero backend, zero uploads, zero content telemetry. Passphrases stay in volatile RAM by default (localStorage persistence is opt-in and readable by browser extensions).',
    securityLine:
      'VG v2 protects confidentiality and integrity with per-message 128-bit CSPRNG salt, PBKDF2-HMAC-SHA256 (600,000 iterations), HKDF-SHA-256, 256-bit RFC 8439 ChaCha20 channel permutation, and dual AES-256-GCM (encrypted header + payload, zero plaintext magic/length oracle). Steganographic undetectability remains best-effort: M4 Spectral Fringe leaves plane 0 intact, but bit-0 modes remain detectable by statistical RS/chi-square analysis, and JPEG re-encoding destroys LSB payloads. VG v1 legacy mode is unauthenticated obfuscation only.'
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
