# SPECTRE//STEGO — VG v3 / M7 Deepwater Normative Protocol Specification

**Status:** NORMATIVE (v3.0.0)  
**Cross-Validation:** Verified against independent Python decoder (`scripts/independent_v3_decoder.py`) after independent MozJPEG Q80 4:2:0 transcoding.

---

## 1. Overview & Four Separate Security Properties

VG v3 / M7 Deepwater is a transform-domain, luma-only, error-corrected authenticated steganographic protocol designed to survive standard JPEG quality 80 (4:2:0 chroma subsampling) transcoding.

Security claims are strictly separated into four independent properties:

1. **Confidentiality:** Mandatory strong passphrase + Argon2id (`64 MiB`, `t=3`, `p=1`) + HKDF-SHA-256 + AES-256-GCM.
2. **Integrity:** Dual 128-bit AES-256-GCM authentication tags binding outer metadata, image dimensions, and decrypted inner header as AAD.
3. **Robustness:** Tested through independent native MozJPEG and libjpeg-turbo Q95/Q90/Q85/Q80 4:2:0 and two successive Q85 passes. Does NOT survive arbitrary crop, resize, or heavy recompression below Q80.
4. **Stealth:** Visually subtle; statistical detectability depends on image content and occupancy (measured explicitly via DCT periodicity & multi-plane steganalysis; never claimed undetectable).

---

## 2. Color Conversion & 8×8 Orthonormal DCT-II

1. Input cover is normalized to opaque sRGB (`alpha = 255`, max dimension `<= 1400 px` on ingest).
2. Convert RGB to full-range BT.601 YCbCr:
   ```text
   Y  =  0.299    * R + 0.587    * G + 0.114    * B
   Cb = -0.168736 * R - 0.331264 * G + 0.5      * B + 128
   Cr =  0.5      * R - 0.418688 * G - 0.081312 * B + 128
   ```
3. Only luma `Y` is transformed and modified; `Cb` and `Cr` remain untouched so JPEG 4:2:0 chroma subsampling does not directly corrupt embedded symbols.
4. Partition `Y` into `bx = floor(W / 8)` by `by = floor(H / 8)` aligned 8×8 blocks (`totalBlocks = bx * by`, indexed row-major `blockId = byIdx * bx + bxIdx`).
5. Level-shift each block by `-128.0` and compute the orthonormal 8×8 2D Type-II DCT:
   ```text
   C[k, n] = alpha(k) * 0.5 * cos((2n + 1) * k * pi / 16),  alpha(0) = 1/sqrt(2), alpha(k>0) = 1
   F = C * (B - 128) * C^T
   ```
   Inverse: `B = clamp(round(C^T * F * C + 128), 0, 255)`.
6. DC coefficient `F[0, 0]` is untouched.

---

## 3. STDM Pair Modulation & Quantization Tiers

Each 8×8 block carries **4 bits** across 4 disjoint mid-frequency AC differential pairs (row-major flat indices in `0..63`):

| Bit Slot | Pair `(idxA, idxB)` | `(v, u)` Coordinates | Annex K Q80 Steps |
| --- | --- | --- | --- |
| 0 | `(1, 8)` | `(0, 1)` vs `(1, 0)` | `4, 5` |
| 1 | `(2, 16)` | `(0, 2)` vs `(2, 0)` | `4, 6` |
| 2 | `(9, 17)` | `(1, 1)` vs `(2, 1)` | `5, 5` |
| 3 | `(10, 3)` | `(1, 2)` vs `(0, 3)` | `6, 6` |

- **Projection:** `p = (F[idxA] - F[idxB]) / sqrt(2)`.
- **QIM Embed (`delta`):**
  - `bit = 0`: `p* = 2*delta * round(p / (2*delta))`
  - `bit = 1`: `p* = 2*delta * round((p - delta) / (2*delta)) + delta`
  - Update: `d = (p* - p) / sqrt(2)`; `F[idxA] += d`; `F[idxB] -= d`.
- **Orthogonal DC Headroom Shift & Post-Clipping Re-Projection:** On Tier 0 and Tier 1 (`delta <= 24`), if a block clips against only one luminance rail (`max > 255` with `min >= 64`, or `min < 0` with `max <= 191`), shift all 64 spatial luma pixels uniformly inward by `min(overshoot, oppositeHeadroom - 32)`. Because a uniform shift modifies only DC (`F[0,0]`, never read by decode), 100% of the mid-frequency AC STDM projection survives without clipping. Clipped blocks run up to 4 FDCT→QIM→IDCT convergence passes (unclipped blocks exit immediately on pass 0).
- **QIM Decode:** `scaled = p / delta`, `k = round(scaled)`, `bit = abs(k) & 1`, `confidence = max(0, 1 - 2 * abs(scaled - k)) ∈ [0, 1]`.

### Named Profiles & Adaptive Tiers

| Profile | ID | Target Transport | Step Tiers `delta` | Payload RS Chunk |
| --- | --- | --- | --- | --- |
| `ROBUST_Q80` | `0x01` | JPEG Q80 4:2:0 & 2× Q85 | `[16, 24, 40]` | `RS(128, 96)` (`nsym = 32`) |
| `ROBUST_Q85` | `0x02` | JPEG Q85 4:2:0 | `[12, 18, 28]` | `RS(128, 104)` (`nsym = 24`) |

---

## 4. Outer Metadata, Key Schedule & AEAD Binding

### 4.1 Outer Public Metadata (`46 bytes`)
```text
Offset  Size  Field
0       4     Magic & Version: 0x56 0x47 0x03 0x00 ("VG\x03\x00")
4       1     Profile ID: 0x01 (ROBUST_Q80) | 0x02 (ROBUST_Q85)
5       1     KDF & Tier byte: (kdfId << 4) | (tier & 0x0F); kdfId = 1 (Argon2id 64MiB t=3 p=1)
6       16    salt (128-bit CSPRNG)
22      12    headerNonce (96-bit CSPRNG AES-GCM IV)
34      12    payloadNonce (96-bit CSPRNG AES-GCM IV)
```

Encoded with systematic `RS(110, 46)` (`nsym = 64`, corrects up to 32 byte errors / 64 erasures) and written across `220` scattered 8×8 blocks chosen by forward Fisher-Yates seeded with `fnv1a32("vg3:meta")` via `mulberry32`.

### 4.2 Argon2id + HKDF-SHA-256 Key Schedule
```text
masterKey (32 B) = Argon2id(
  password    = UTF8(passphrase),
  salt        = salt (16 B),
  memoryCost  = 65536 KiB (64 MiB),
  iterations  = 3,
  parallelism = 1,
  hashLength  = 32
)

OKM (108 B) = HKDF-SHA-256(
  ikm  = masterKey,
  salt = salt,
  info = UTF8("spectre-stego-vg3-keys-v1")
)

orderKey   = OKM[0..32)    # RFC 8439 ChaCha20 256-bit block-permutation key
headerKey  = OKM[32..64)   # AES-256-GCM inner header key
payloadKey = OKM[64..96)   # AES-256-GCM payload key
orderNonce = OKM[96..108)  # RFC 8439 ChaCha20 96-bit nonce (counter = 1)
```

### 4.3 Encrypted Inner Header & Payload
- `dimBytes = uint16_BE(W) || uint16_BE(H)` (4 bytes).
- **Inner Header (`6 B` plaintext -> `22 B` ciphertext):**
  - `innerHeader = [0x56, 0x47, 0x03, (L >>> 16) & 0xFF, (L >>> 8) & 0xFF, L & 0xFF]`
  - `encHeader = AES-256-GCM(headerKey, headerNonce, innerHeader, AAD = outerMeta || dimBytes)`
  - RS-encoded as `RS(54, 22)` (`nsym = 32`, `108` blocks) at the start of the ChaCha20(`orderKey`, `orderNonce`) forward Fisher-Yates block permutation excluding the 220 metadata blocks.
- **Encrypted Payload (`L B` plaintext -> `L + 16 B` ciphertext):**
  - `encPayload = AES-256-GCM(payloadKey, payloadNonce, UTF8(message), AAD = outerMeta || dimBytes || innerHeader)`
  - Split into `ceil((L+16) / chunkDataBytes)` chunks, each systematic RS-encoded with `chunkParityBytes` parity bytes, then **column-interleaved** across all chunks before writing to the remaining ChaCha20-permuted blocks.

---

## 5. Reed–Solomon GF(256) & Erasure Confidence

- Field: $\text{GF}(2^8)$ with primitive polynomial `0x11d` ($x^8 + x^4 + x^3 + x^2 + 1$), generator $\alpha = 2$, first consecutive root `fcr = 0` (`g(x) = \prod_{i=0}^{nsym-1}(x - \alpha^i)`).
- Per-byte confidence = `min(bitConfidence[0..7])`.
- Decoding attempts direct Berlekamp-Massey error-only decode first; on failure, progressively marks up to `floor(nsym * 0.75)` lowest-confidence byte positions as erasures for Forney error-and-erasure decoding, strictly verifying zero post-correction syndromes prior to AES-256-GCM tag verification.

---

## 6. Capacity, Closed-Loop Self-Check & Version Negotiation

- Minimum cover size: `totalBlocks >= 424` (e.g., `>= 176×176 px`). Smaller images return `ROBUST_COVER_UNSUITABLE`.
- Usable bytes: `payloadBlocks = totalBlocks - 220 - 108`, `rawBytes = floor(payloadBlocks * 4 / 8)`, chunked by `RS(128, 96)` (`ROBUST_Q80`) or `RS(128, 104)` (`ROBUST_Q85`), minus `16` bytes for the payload AES-GCM tag.
- **Closed-Loop Verification:** For `tier = 0, 1, 2`: embed -> decode raw pixels -> simulate baseline ISO/IEC 10918-1 JPEG 4:2:0 loss in pure TypeScript (`src/core/deepwater/selfcheck.ts`: full-range BT.601 RGB↔YCbCr, 4:2:0 chroma subsampling, Annex K luma & chroma 8×8 DCT quantization) at `targetQuality - 10` (`Q70` Annex K ≈ MozJPEG `Q80` Robidoux + trellis) -> decode transcoded pixels -> require exact byte match and `<= 2` corrected symbols on lower tiers. If all tiers fail, throw `TRANSPORT_SELF_CHECK_FAILED` — **never silently fall back to spatial LSB**.
- **Unified Auto-Decode:** Probe VG v3 outer metadata (`< 1 ms`) -> if found, decode VG v3 authoritatively (never downgrade on `AUTH_FAILED`) -> else probe VG v2 spatial (salt-deduped KDF cache) -> else probe VG v1 legacy.
