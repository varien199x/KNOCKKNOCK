export const VG_MAGIC_0 = 0x56; // 'V'
export const VG_MAGIC_1 = 0x47; // 'G'
export const VG_HEADER_BYTES = 5;
export const VG_HEADER_BITS = VG_HEADER_BYTES * 8;
export const VG_MAX_PAYLOAD_BYTES = 5_000_000;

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

export const WORKER_PIXEL_THRESHOLD = 1_000_000; // > 1 MP uses Web Worker
export const SPARSE_ORDER_PIXEL_THRESHOLD = 4_000_000; // > 4 MP prefers lazy sparse order

export const EXPORT_REVOKE_DELAY_MS = 2000;
export const DIFF_DEBOUNCE_MS = 16;
export const DEFAULT_DIFF_GAIN = 16;
export const DIFF_GAIN_MIN = 2;
export const DIFF_GAIN_MAX = 64;
