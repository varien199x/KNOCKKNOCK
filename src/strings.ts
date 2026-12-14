import type { AttackMode } from './core/types.ts';

export const STRINGS = {
  app: {
    brand: 'SPECTRE//STEGO',
    version: 'VG v1.0',
    tagline: 'Upload an image, pick an attack style, walk away with a new picture carrying secrets nobody can see.',
    tabs: {
      inject: 'INJECT',
      decode: 'DECODE',
      manual: 'FIELD MANUAL'
    }
  },
  ingest: {
    coverHeading: '01 / COVER CARRIER',
    coverDropTitle: 'DROP COVER IMAGE OR BROWSE',
    coverDropHint: 'PNG, JPEG, WebP, AVIF up to 30 MB. Downsampled locally to <= 1400 px.',
    guestHeading: 'HIDDEN GUEST IMAGE (2 BPP)',
    guestDropTitle: 'DROP BURIED IMAGE OR BROWSE',
    guestDropHint: 'Center-cropped if larger than cover; stretched on decode.',
    decodeDropTitle: 'DROP STEGO PNG OR BROWSE',
    decodeDropHint: 'Lossless PNG required for reliable bit-plane extraction.',
    errUnsupportedType: 'Unsupported file format — upload a browser-decodable PNG, JPEG, WebP, or AVIF image.',
    errTooLarge: 'File exceeds 30 MB limit — resize or compress the source image before uploading.',
    errDecodeFailed: 'Could not decode image file — the file may be corrupted or unsupported.',
    errTooManyPixels: 'Image exceeds the 40 MP safety ceiling — resize before loading.'
  },
  inject: {
    styleHeading: '02 / ATTACK STYLE',
    payloadHeading: '03 / PAYLOAD & KEY',
    messageLabel: 'SECRET PAYLOAD (UTF-8)',
    messagePlaceholder: 'Enter coordinates, keys, manifesto, or multi-script UTF-8 text...',
    keyLabel: 'MASKING KEY',
    keyPlaceholder: 'Shared passphrase (empty key uses deterministic default)',
    keyHint: 'Keys are never recoverable. Store shared keys in a password manager. Only key & mode persist in localStorage — messages and images never leave RAM.',
    runCta: 'RUN ATTACK ▸',
    runningCta: 'PROCESSING...',
    missingGuestError: 'Pick a hidden image first',
    emptyMessageError: 'Enter a payload message first',
    maskModeTextHint: 'Double Exposure embeds a second image, not text. Switch to M1–M5 for text payloads.',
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
    jpegWarning:
      'PNG / lossless WebP / GIF-safe export only. JPEG recompression or lossy messaging apps (SMS, WhatsApp standard, X/Twitter re-encode) will destroy LSB-class payloads. Share as lossless PNG (e.g., Discord file upload, Signal original, Drive, email attachment).'
  },
  decode: {
    heading: 'PAYLOAD RECOVERY',
    modeLabel: 'ATTACK MODE USED',
    keyLabel: 'DECODING KEY',
    keyPlaceholder: 'Enter the exact key used during injection',
    extractCta: 'EXTRACT ◂',
    extractingCta: 'EXTRACTING...',
    copyCta: 'COPY PLAINTEXT',
    copiedCta: 'COPIED',
    downloadBuriedCta: 'SAVE BURIED PNG',
    errMagicMismatch: 'Magic mismatch — wrong mode or key',
    errCorruptLength: 'Bad length field — payload corrupted (was this saved as JPEG?)',
    errPayloadTruncated: 'Payload truncated (corrupt length field) — image too small or damaged',
    errWrongMode: (detectedName: string, selectedName: string): string =>
      `Wrong mode — VG v1 header detected in ${detectedName}, not ${selectedName}`,
    errWrongKeyUtf8: 'Wrong key (magic mismatch / invalid UTF-8) — Edge Camo header matched, but keystream failed UTF-8 validation'
  },
  threatModel: {
    title: 'HONEST THREAT MODEL & PRIVACY',
    privacyLine:
      '100% client-side execution. Zero backend, zero uploads, zero content telemetry. Messages and images stay in browser memory only.',
    securityLine:
      'Defends against casual human inspection and naive plane-0 LSB scanners (Spectral Fringe leaves bit-0 intact; XOR key masking prevents cleartext dumps). Does NOT defend against statistical RS-analysis, chi-square steganalysis on bit-0 modes, or an adversary holding the key. Keys are unrecoverable if forgotten.'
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
  }
} as const;
