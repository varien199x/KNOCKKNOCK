# SPECTRE//STEGO — Normative Data & Protocol Specification (VG v2 & VG v1)

> Living normative specification. All third-party encoders and decoders MUST conform to these bit layouts, key derivations, and shuffle directions to guarantee interoperability.

---

## Part A: VG v2 — Authenticated Wire Format (Default in v2.0+)

VG v2 eliminates the 32-bit keyspace ceiling, plaintext magic oracle, plaintext length disclosure, fixed-keystream many-time pad, and missing integrity tag of VG v1.

### A.1 Cryptographic Primitives

- **Salt:** 16 bytes (128-bit) fresh CSPRNG per embed (`crypto.getRandomValues`).
- **KDF:** `MK = PBKDF2-HMAC-SHA256(UTF8(passphrase), salt, iterations = 600_000, length = 256 bits)`.
- **Subkey Expansion:** `OKM (132 bytes) = HKDF-SHA-256(ikm = MK, salt = salt, info = UTF8("spectre-stego-vg2-keys-v1"))`:
  - `orderKey` = `OKM[0..32)` (32 bytes, RFC 8439 ChaCha20 key)
  - `orderNonce` = `OKM[32..44)` (12 bytes, RFC 8439 ChaCha20 nonce)
  - `headerKey` = `OKM[44..76)` (32 bytes, AES-256-GCM key)
  - `headerNonce` = `OKM[76..88)` (12 bytes, AES-256-GCM IV)
  - `payloadKey` = `OKM[88..120)` (32 bytes, AES-256-GCM key)
  - `payloadNonce` = `OKM[120..132)` (12 bytes, AES-256-GCM IV)
- **Channel Permutation PRNG:** RFC 8439 ChaCha20 block stream initialized with `(orderKey, counter = 1, orderNonce)`, emitting little-endian `uint32` words converted to `[0, 1)` via `word / 4294967296`.

### A.2 Authenticated Wire Segments (54-byte total overhead)

1. **`salt` (16 bytes = 128 bits):**
   - Unmasked uniform random bytes (zero magic or structure).
   - **M1 / M2 / M4 / M5:** Written into the first 128 RGB slots of 43 uniformly scattered pixels selected by **forward Fisher-Yates** seeded with `fnv1a32("vg2:salt")` via `mulberry32` over `[0, W·H)`. These 43 pixel indices form the excluded set `S_salt`.
   - **M3 (Edge Camo):** Written into the first 128 slots of the bit-0-masked Sobel bucket ranking cursor.
2. **`encHeader` (22 bytes = 176 bits):**
   - Plaintext inner header (6 bytes): `[0x56, 0x47, 0x02, (L >>> 16) & 0xFF, (L >>> 8) & 0xFF, L & 0xFF]`.
   - Encrypted via `AES-256-GCM(key = headerKey, iv = headerNonce, plaintext = innerHeader, aad = salt, tagLength = 128)`.
   - Output is 6 ciphertext bytes + 16 authentication tag bytes = **22 bytes**. Neither magic nor length `L` appears in plaintext.
3. **`encPayload` (`L + 16` bytes):**
   - Encrypted via `AES-256-GCM(key = payloadKey, iv = payloadNonce, plaintext = UTF8(message), aad = salt || innerHeader, tagLength = 128)`.
   - Output is `L` ciphertext bytes + 16 authentication tag bytes.

### A.3 Channel Placement & Pinned Forward Fisher-Yates Direction

For every mode (both VG v2 and VG v1), byte serialization is **MSB-first** (`bit = (byte >>> (7 - (bitIdx & 7))) & 1`) and Fisher-Yates is **normatively forward-direction**:

```text
# Forward Fisher-Yates over pixel indices [0, N) where N = W * H
a = [0, 1, 2, ..., N - 1]
for i from 0 to N - 1:
    remaining = N - i
    j = i + floor(rng() * remaining)
    swap(a[i], a[j])
    px = a[i]
    if px in excludedSet: continue   # S_salt in VG v2 keyed modes; empty in VG v1
    emit RGBA offsets: px*4 + 0, px*4 + 1, px*4 + 2   # alpha (+3) skipped
```

- **Bit-plane write op:** `value = (value & ~(1 << p)) | (bit << p)` where `p = 0` for `M1/M2/M3/M5` and `p = 2` for `M4`.

### A.4 Worked 4-Pixel Forward Fisher-Yates Example (Normative Interop Vector)

To eliminate any ambiguity for third-party decoder authors, here is an exact step-by-step trace on a `2×2` image (`N = 4` pixels `[0, 1, 2, 3]`) using VG v1 key `"test"` (`seed = fnv1a32("ord:test") = 0x8b685576 = 2338870646`):

```text
Initial array: a = [0, 1, 2, 3]

i = 0 (remaining = 4): rng() = 0.896135712 -> j = 0 + floor(r * 4) = 3
  swap(a[0], a[3]) -> a = [3, 1, 2, 0] -> emit pixel 3 -> RGBA offsets [12, 13, 14]
i = 1 (remaining = 3): rng() = 0.827782661 -> j = 1 + floor(r * 3) = 3
  swap(a[1], a[3]) -> a = [3, 0, 2, 1] -> emit pixel 0 -> RGBA offsets [0, 1, 2]
i = 2 (remaining = 2): rng() = 0.123155478 -> j = 2 + floor(r * 2) = 2
  swap(a[2], a[2]) -> a = [3, 0, 2, 1] -> emit pixel 2 -> RGBA offsets [8, 9, 10]
i = 3 (remaining = 1): rng() = 0.821805180 -> j = 3 + floor(r * 1) = 3
  swap(a[3], a[3]) -> a = [3, 0, 2, 1] -> emit pixel 1 -> RGBA offsets [4, 5, 6]

Emitted 12-slot RGBA sequence: [12, 13, 14, 0, 1, 2, 8, 9, 10, 4, 5, 6]
```

This exact vector is pinned by unit test in `tests/core/protocol.test.ts`.
- **Two-stage decode & tamper separation:**
  1. Read `salt` (16 B), derive subkeys, read `encHeader` (22 B), authenticate & decrypt `innerHeader` with `AAD = salt`. Failure -> `AUTH_FAILED` (or `WRONG_MODE` if another mode authenticates).
  2. Validate `0 < L <= 5_000_000` and `(54 + L) * 8 <= effectiveCapacityBits`. Capacity failure -> `PAYLOAD_TRUNCATED`.
  3. Read `encPayload` (`L + 16` B), authenticate & decrypt with `AAD = salt || innerHeader`. GCM failure here (after Stage 1 succeeded) -> `PAYLOAD_TAMPERED`.

---

## Part B: VG v1 — Legacy Specification (PRD Section 7 Verbatim + Pinned Shuffle Direction)

Retained for backward-compatible decoding and golden-vector verification. **Do not use VG v1 for real secrets** — its 32-bit FNV-1a key space, plaintext magic oracle, fixed keystream, and lack of MAC are obfuscation-grade only.

### 7.1 Wire header — magic VG v1

Any text payload, all bit-plane modes, is stored bit-packed as:

```text
Offset Size Field
0      2    magic bytes: 0x56 0x47 ("VG")
2      3    uint24 big-endian: payload byte-length L
5      L    masked ciphertext bytes (§7.3)
Total bits: (5+L) × 8
```

Validation on decode: magic match; `0 < L ≤ 5,000,000`; declared bits `≤ capacity`. Each byte is serialized MSB-first (`(byte >>> (7 - (bitIdx & 7))) & 1`).

### 7.2 Channel ordering — keyed permutation

- **PRNG:** FNV-1a-32 string hash (`0x811c9dc5` offset basis, `0x01000193` prime over UTF-8 bytes) → `mulberry32` stream.
- **Permutation domain:** pixel indices `[0, W·H)`. **Forward Fisher-Yates** (`i = 0 .. N-1`, `j = i + floor(rng() * (N - i))`, `swap(a[i], a[j])`, see §A.3 pseudocode) with seed `hash("ord:" + key)`.
- **Expanded to channel offsets:** each permuted pixel yields 3 entries `[px·4+0, +1, +2]` (alpha skipped).

### 7.3 Payload masking — XOR keystream

Keystream of length `L` seeded `hash("xor:" + key)` through `mulberry32`, one byte per RNG draw (`nextUint32() >>> 24`, identically equal to `Math.floor(mulberry32(seed)() * 256)`):

```text
cipher[i] = utf8_msg[i] ^ ks[i]
```

### 7.4 Capacity accounting

`Capacity(channel slots) = W·H·3`.

- **M1/M2/M4/M5:** `header + msg bits ≤ slot count`.
- **M3 (Edge):** Integer luminance over bit-0-masked channels `Y = (77*(R&0xFE) + 150*(G&0xFE) + 29*(B&0xFE)) >>> 8`, integer L1 Sobel magnitude `|Gx| + |Gy|` quantized into width-8 buckets (`floor(mag / 8)`), sorted descending via `O(W·H)` counting sort with ascending pixel-index tie-breaking. When `(overhead + L) * 8 <= 0.35 * slots`, embedding stays strictly inside the top-35% edge pixels.
- **M6:** capacity = 1 buried image; text payload rejected with mode-switch hint.

### 7.5 Plane assignment

- Plane: **M1 / M2 / M3 / M5 → bit 0**. **M4 → bit 2**.
- Write op: `value = (value & ~(1 << p)) | (bit << p)`.

### 7.6 Double Exposure bitmap layout

Guest normalized to host `W×H` via nearest-neighbor sample (guests `> host dims`: crop-center before sampling). For each RGB channel `c`:

```text
host_c   := (host_c & 0xFC) | (guest_c >> 6)
buried_c := round((((host_c & 3) << 6) * 255) / 192)
```

### 7.7 Determinism guarantees

Given identical `(image, key, message, mode, slider values, W, H)` (and explicit `salt` in VG v2 test vectors), encoder output is byte-stable across platforms. All Sobel luminance and gradient computations use exact integer arithmetic.

### 7.8 Export constraints

PNG only. Embedded canvas → `toBlob('image/png')` → object URL → revoke after 2 s. Cover-story filenames (`IMG_xxxx.png`) are used by default to prevent mode/timestamp metadata leakage.
