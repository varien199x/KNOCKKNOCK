# SPECTRE//STEGO — Data & Protocol Specification (VG v1)

> Living normative specification reproduced verbatim from PRD Section 7.
> All implementations MUST conform to this specification to preserve decode compatibility.

## 7. Data & Protocol Specification (NORMATIVE)

### 7.1 Wire header — magic VG v1

Any text payload, all bit-plane modes, is stored bit-packed as:

```
Offset Size Field
0      2    magic bytes: 0x56 0x47 ("VG")
2      3    uint24 big-endian: payload byte-length L
5      L    masked ciphertext bytes (§7.3)
Total bits: (5+L) × 8
```

Validation on decode: magic match; `0 < L ≤ 5,000,000`; declared bits `≤ capacity`.

*Bit packing order (normative implementation note):* each byte is serialized MSB-first (bit 7 down to bit 0: `(byte >>> (7 - (bitIndex & 7))) & 1`).

### 7.2 Channel ordering — keyed permutation

- **PRNG:** FNV-1a-32 string hash (`0x811c9dc5` offset basis, `0x01000193` prime over UTF-8 bytes) → `mulberry32` stream.
- **Permutation domain:** pixel indices `[0, W·H)`. Shuffle Fisher-Yates with seed `hash("ord:" + key)`.
- **Expanded to channel offsets:** each permuted pixel yields 3 entries `[px·4+0, +1, +2]` (alpha skipped).
- Embedding consumes entries sequentially from this stream. Encode and decode MUST reproduce identical streams — implementation note: the expansion table may be regenerated lazily if `W·H·3` exceeds `Int32Array` comfort (`> ~30 MP`), but semantics are fixed.

### 7.3 Payload masking — XOR keystream

Keystream of length `L` seeded `hash("xor:" + key)` through `mulberry32`, one byte per RNG draw:

```
cipher[i] = utf8_msg[i] ^ ks[i]
```

Symmetric for decode. (Assessment honestly documented: obfuscation-grade, not cryptographic; upgrade path to AES-GCM via WebCrypto tagged v2 headers `[PHASE 2]`.)

### 7.4 Capacity accounting

`Capacity(channel slots) = W·H·3`. Effective payload cap per mode:

- **M1/M2/M4/M5:** `header + msg bits ≤ slot count`.
- **M3 (Edge):** slots consumed in descending-gradient order until `header + msg` exhausted; embedded over full ranked domain (ranking is total, skip-list only affects quality, not capacity); `capacity = W·H·3` same as M1 — flat-region purity is an optimization toggle: if `L+5 ≤ 0.35·slots`, limit consumption to top-35% gradient pixels. Decode mirrors the same threshold logic from `L` read in the header. (Bucket-quantization per §5.1 prevents rank instability; luminance is computed on bit-0-masked channels `c & 0xFE` with bucket width `8`.)
- **M6:** capacity = 1 buried image; text payload rejected with mode-switch hint.

### 7.5 Plane assignment

- Plane: **M1 / M2 / M3 / M5 → bit 0**. **M4 → bit 2**.
- Write op: `value = (value & ~(1 << p)) | (bit << p)`.

### 7.6 Double Exposure bitmap layout

Guest normalized to host `W×H` via nearest-neighbor sample. For each channel `c`:

```
host_c := (host_c & 0xFC) | (guest_c >> 6)
```

Decode:

```
buried_c := (host_c & 3) << 6
```

then linear stretch `×(255/192)`. Guests `> host dims`: crop-center before sampling.

### 7.7 Determinism guarantees

Given identical `(image, key, message, mode, slider values, W, H)`, the encoder output is byte-stable across runs/platforms (needed for golden-file tests, §12.3). Float ops restricted to gradient computation; Sobel approximations use exact integer luminance (`Y = (77*(R&0xFE) + 150*(G&0xFE) + 29*(B&0xFE)) >> 8`) and integer L1 Sobel magnitude `|Gx| + |Gy|`.

### 7.8 Export constraints

PNG only for v1. Embedded canvas → `toBlob('image/png')` → object URL → revoke after 2 s.
