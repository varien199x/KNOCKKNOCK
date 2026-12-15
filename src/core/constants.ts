export const VG_MAGIC_0 = 0x56; // 'V'
export const VG_MAGIC_1 = 0x47; // 'G'
export const VG_VERSION_1 = 1;
export const VG_VERSION_2 = 2;
export const VG_VERSION_3 = 3;

// VG v3 / M7 Deepwater constants (V3-DEEPWATER §3 & §4)
export const VG3_OUTER_META_BYTES = 46; // [4 magic/ver, 1 profile, 1 kdf/tier, 16 salt, 12 hdrNonce, 12 msgNonce]
export const VG3_OUTER_META_RS_PARITY = 64; // RS(110, 46): corrects up to 32 byte errors / 64 erasures
export const VG3_OUTER_META_CODEWORD_BYTES = VG3_OUTER_META_BYTES + VG3_OUTER_META_RS_PARITY; // 110 bytes
export const VG3_INNER_HEADER_PLAIN_BYTES = 6; // [0x56, 0x47, 0x03, L2, L1, L0]
export const VG3_INNER_HEADER_ENC_BYTES = VG3_INNER_HEADER_PLAIN_BYTES + 16; // 22 bytes
export const VG3_INNER_HEADER_RS_PARITY = 32; // RS(54, 22): corrects up to 16 byte errors / 32 erasures
export const VG3_INNER_HEADER_CODEWORD_BYTES =
  VG3_INNER_HEADER_ENC_BYTES + VG3_INNER_HEADER_RS_PARITY; // 54 bytes
export const VG3_HKDF_INFO = 'spectre-stego-vg3-keys-v1';
export const VG3_META_SCATTER_SEED = 'vg3:meta';
export const VG3_ARGON2_MEMORY_KIB = 65536; // 64 MiB
export const VG3_ARGON2_ITERATIONS = 3;
export const VG3_ARGON2_PARALLELISM = 1;
export const VG3_ARGON2_HASH_LEN = 32;
export const VG3_KDF_ID_ARGON2ID_64M_T3 = 1;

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
