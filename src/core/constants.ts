export const VG_MAGIC_0 = 0x56; // 'V'
export const VG_MAGIC_1 = 0x47; // 'G'
export const VG_VERSION_1 = 1;
export const VG_VERSION_2 = 2;

// VG v1 legacy wire constants
export const VG_HEADER_BYTES = 5;
export const VG_HEADER_BITS = VG_HEADER_BYTES * 8;
export const VG_MAX_PAYLOAD_BYTES = 5_000_000;

// VG v2 authenticated wire constants
export const VG2_SALT_BYTES = 16; // 128-bit per-message CSPRNG salt
export const VG2_SALT_BITS = VG2_SALT_BYTES * 8; // 128 bits
export const VG2_SALT_PIXELS = Math.ceil(VG2_SALT_BITS / 3); // 43 pixels (129 RGB slots)
export const VG2_INNER_HEADER_BYTES = 6; // [0x56, 0x47, 0x02, L2, L1, L0]
export const VG2_GCM_TAG_BYTES = 16; // 128-bit AES-GCM authentication tag
export const VG2_ENC_HEADER_BYTES = VG2_INNER_HEADER_BYTES + VG2_GCM_TAG_BYTES; // 22 bytes
export const VG2_ENC_HEADER_BITS = VG2_ENC_HEADER_BYTES * 8; // 176 bits
export const VG2_OVERHEAD_BYTES =
  VG2_SALT_BYTES + VG2_ENC_HEADER_BYTES + VG2_GCM_TAG_BYTES; // 54 bytes
export const VG2_OVERHEAD_BITS = VG2_OVERHEAD_BYTES * 8; // 432 bits
export const VG2_DEFAULT_PBKDF2_ITERATIONS = 600_000; // OWASP 2024+ PBKDF2-HMAC-SHA256
export const VG2_HKDF_INFO = 'spectre-stego-vg2-keys-v1';
export const VG2_SALT_SCATTER_SEED = 'vg2:salt';

export const SEED_NS_ORDER = 'ord:';
export const SEED_NS_XOR = 'xor:';
export const SEED_NS_STORM = 'storm:';
export const SEED_NS_GLITCH = 'glitch:';

export const MAX_WORKING_DIM = 1400;
export const MAX_FILE_BYTES = 30 * 1024 * 1024; // 30 MB
export const MAX_DECODE_PIXELS = 40_000_000; // 40 MP allocation guard

export const EDGE_BUCKET_WIDTH = 8;
export const EDGE_TOP_FRACTION = 0.35;

export const SLIDER_MIN = 1;
export const SLIDER_MAX = 14;

export const WORKER_PIXEL_THRESHOLD = 1_000_000;
export const WORKER_TIMEOUT_MS = 30_000; // 30-second worker watchdog (E3)
export const SPARSE_ORDER_PIXEL_THRESHOLD = 4_000_000;

export const EXPORT_REVOKE_DELAY_MS = 2000;
export const DIFF_DEBOUNCE_MS = 16;
export const DEFAULT_DIFF_GAIN = 16;
export const DIFF_GAIN_MIN = 2;
export const DIFF_GAIN_MAX = 64;
