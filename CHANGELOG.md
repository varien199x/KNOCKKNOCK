# Changelog

All notable changes to **SPECTRE//STEGO (KNOCKKNOCK)** are documented in this file.

## [3.1.0] - 2026-12-17 — Precision Redesign, HEIC Support & Bulletproof Offline Releases

### Highlights
- **Precision Instrument UI Redesign (`PR #12`):** Rebuilt Embed, Output Lab, Decode, and Field Manual with self-hosted `Jost`, `Barlow`, and `SUSE Mono` WOFF2 fonts, Obsidian Dark & Paper Light themes, simplified top-level hierarchy, and guided 6-cell recovery diagnostics.
- **100% Local `.heic` / `.heif` Support (`PR #14`):** Accepts iPhone `.heic` / `.heif` images via native Safari fast-path (`0 KB` extra) or lazy-loaded on-demand `libheif-js` WASM fallback on Chrome/Firefox/Edge with canvas PNG previews, pre-allocation 40 MP zip-bomb guard, and strict `connect-src 'none'` compliance.
- **Orthogonal DC Headroom Shift & 180-Image Real Corpus (`PR #11`):** Eliminated rail-clipping loss on bright highlights (`384/384 = 100%` across Kodak 24 + DIV2K 100 + Pre-JPEG + Grayscale + UI captures across PNG, MozJPEG Q95–Q80, `libjpeg-turbo` Q80, and `2× Q85`).
- **Fixed Offline Release Packaging & Double-Clickable `file://` Build (`PR #15`):**
  - Replaced Windows-separator ZIPs (`assets\...`) with a verified pure-Node POSIX forward-slash (`/`) ZIP builder (`scripts/build-release.ts`) asserting zero `\` characters in central-directory entries.
  - Added `knockknock-v3.1.0-standalone.html` — a single self-contained HTML file with SHA-256 script CSP hashing (`connect-src 'none'`) and clean `file://` worker fallback so users can double-click it directly off a folder or flash drive without a local HTTP server or `Ctrl+S`.
- **UTF-8 BOM Regression Fix (`PR #10`):** Preserved leading/embedded/trailing `U+FEFF` across VG v1/v2/v3 (`ignoreBOM: true`) and expanded core mutation suite to `23/23 (100%)`.

## [3.0.0] - 2026-12-15 — DEEPWATER

### Transform-Domain Robustness (`M7 Deepwater`, Default)
- **M7 Deepwater transform-domain codec (`src/core/deepwater/`):** New default embedding profile operating strictly in full-range BT.601 luma (`Y`) 8×8 orthonormal DCT-II mid-frequency AC STDM differential pairs (`[1,8], [2,16], [9,17], [10,3]`) with DC untouched and 4:2:0 chroma immunity.
- **Error correction & confidence erasures (`reed-solomon.ts`):** Systematic GF(256) Reed–Solomon (`0x11d`, `alpha=2`, `fcr=0`) with Berlekamp–Massey / Chien / Forney error-and-erasure decoding, confidence-capped erasure budgets (`<= 65%` of `nsym`), strict zero-syndrome verification, and cross-chunk column interleaving (`RS(110, 46)` outer meta, `RS(54, 22)` header, `RS(128, 96)` for `ROBUST_Q80`, `RS(128, 104)` for `ROBUST_Q85`).
- **Closed-loop pre-export JPEG self-check (`selfcheck.ts`):** Pure-TypeScript deterministic ISO/IEC 10918-1 JPEG 4:2:0 loss simulator (zero Node `Buffer` dependencies, works identically in Chromium/Firefox/WebKit/Node Web Workers) verifies every embed across adaptive quantization tiers (`ROBUST_Q80: [16, 24, 40]`, `ROBUST_Q85: [12, 18, 28]`) before enabling export — **zero silent fallback to spatial LSB** (`TRANSPORT_SELF_CHECK_FAILED` / `ROBUST_COVER_UNSUITABLE` / `ROBUST_CAPACITY_EXCEEDED`).
- **Independent cross-validation:** Verified against native `sharp` MozJPEG (Q95/Q90/Q85/Q80 4:2:0 + 2× Q85) & `libjpeg-turbo` Q80 across all 10 hostile content classes (`tests/gates/gate-v3-transport.test.ts`), 32 B / 512 B / 4 KiB payload cells on 1024×1024, AND an independent Python reference decoder (`scripts/independent_v3_decoder.py`).

### Cryptography & Passphrase Hardening (VG v3)
- **Memory-hard KDF (`src/core/crypto/v3.ts`):** Locally bundled WASM **Argon2id** (`64 MiB`, `t=3`, `p=1`, `32 B`) via `hash-wasm` -> `HKDF-SHA-256` -> 256-bit ChaCha20 block permutation + dual `AES-256-GCM` binding 46-byte outer metadata, image dimensions (`W || H`), and decrypted inner header as AAD.
- **Mandatory strong passphrases (`src/core/crypto/passphrase.ts`):** Rejects blank, whitespace-only, common, sequential, `< 12`-char, or `< 48`-bit passphrases in both UI and core APIs (`WEAK_PASSPHRASE`), plus one-click CSPRNG 5-word passphrase generator.
- **Unified automatic decode (`decodeAutoAsync`):** Users only drop an image and enter a passphrase; decoder automatically negotiates VG v3 -> VG v2 (with salt-deduped KDF caching) -> VG v1 legacy with zero silent downgrade on `AUTH_FAILED`.

### Privacy, Honest Steganalysis, UI & Release Gating
- **Zero-network CSP & self-hosted assets:** Removed Google Fonts CDN completely; added strict CSP (`connect-src 'none'`, `font-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`).
- **Purpose-driven UI:** Simplified Inject flow around **Robust (Deepwater)** default, **Capacity (Spatial VG v2)** advanced section, and **Art (M6 Double Exposure — explicitly UNAUTHENTICATED)**; replaced "RUN ATTACK" with "EMBED ENCRYPTED PAYLOAD"; preserved user inputs on all errors.
- **Honest multi-plane & transform steganalysis (`src/core/forensics/steganalysis.ts`):** Plane-0/1/2 PoV chi-square, spatial RS asymmetry, and M7 DCT periodicity ROC/AUC suite proving none of our profiles are claimed "undetectable".
- **Release & CI hardening:** Fixed Linux Chromium 360px overflow, enforced V8 coverage thresholds on `src/core/**`, expanded core mutation testing to 22/22 mutants (`100%`), added V3 §11 production performance gates, SHA-pinned all GitHub Actions, and gated GitHub Pages deployment strictly on full CI matrix success.

## [2.1.0] - 2026-12-14

### Operational Resilience & Disclosures (FM-01, §3 Accepted Limitations)
- **Known Limitations & Failure Mode Register:** Committed normative `docs/limitations.md` tracking FM-01..FM-07 and EQ-01..EQ-11 with explicit mitigations, disclosures, and Phase 2 deferrals.
- **THE LAST-PIXEL RULE & Delivery Rules card (`AC-FM01.1`):** Added prominent safe-vs-unsafe channel & pipeline order cards in the Inject workspace, Output Lab, Field Manual, and README.
- **Decode Recovery Help tree (`AC-FM01.2`):** Added an interactive failure-tree diagnostic panel on Decode errors mapping `WRONG_MODE`, `PAYLOAD_TAMPERED`, `AUTH_FAILED`, `MAGIC_MISMATCH`, `CORRUPT_LENGTH`, `PAYLOAD_TRUNCATED`, and `INVALID_UTF8` to actionable root causes.
- **Accepted Limitation disclosures:** Disclosed alpha-channel flattening directly on cover ingest, clarified M6 Double Exposure as 2-bpp quantized (not invisible), and strictly separated VG v1 legacy "obfuscated" wording from VG v2 "encrypted & authenticated".

### CI & Protocol Verification (EQ-05, EQ-06, EQ-08, EQ-09)
- **Enforced bundle size gate (`EQ-05`):** Added `scripts/check-bundle-size.ts` (`npm run check:bundle`) asserting total gzipped `dist/` `<= 350 KB`.
- **Cross-OS & multi-browser CI (`EQ-06`, `EQ-08`):** Added `macos-latest` golden-vector determinism leg and Chromium/Firefox/WebKit Playwright matrix in `.github/workflows/ci.yml`.
- **Worked 4-pixel Fisher-Yates vector (`EQ-09`):** Documented exact step-by-step 2×2 forward Fisher-Yates trace (`key="test"`) in `docs/protocol.md` and pinned it in `tests/core/protocol.test.ts`.

## [2.0.0] - 2026-12-14

### Security (A1–A5)
- **VG v2 Authenticated Protocol (default):** Replaced 32-bit FNV-1a + fixed mulberry32 keystream with per-message 128-bit CSPRNG salt, `PBKDF2-HMAC-SHA256` (600,000 iterations), `HKDF-SHA-256`, 256-bit RFC 8439 ChaCha20 forward Fisher-Yates channel permutation, and dual `AES-256-GCM` encryption (encrypted inner header + encrypted payload with AAD binding).
- **Eliminated plaintext magic & length oracle:** Magic (`0x56 0x47 0x02`) and uint24 length `L` are now encrypted & authenticated inside the 22-byte inner header ciphertext.
- **Eliminated many-time pad:** Fresh 128-bit random salt per embed ensures independent permutations and ciphertexts even for identical `(key, message)` pairs.
- **Strict tamper detection:** Separate `PAYLOAD_TAMPERED` vs `AUTH_FAILED` vs `WRONG_MODE` diagnostics.
- **OPSEC export & key hygiene:** Export defaults to cover-story `IMG_xxxx.png` filenames (opt-out toggle restores `spectre_{mode}_{yyyymmdd_hhmmss}.png`); passphrases stay in volatile RAM by default with explicit opt-in checkbox for `localStorage`.
- **VG v1 backward compatibility:** Decoder auto-detects VG v2 and legacy VG v1 payloads transparently, displaying an explicit authentication badge (`VG v2 AUTHENTICATED` vs `VG v1 LEGACY`).

### Engineering & Quality (E1–E6)
- **30-second worker watchdog:** `runWithWorkerWatchdog` terminates wedged embed/decode workers cleanly and recovers on the main thread without locking the UI.
- **Exact error taxonomy:** Fixed `parseWireHeader` and `readWirePayloadFromPlane` so `PAYLOAD_TRUNCATED`, `CORRUPT_LENGTH`, and `INVALID_UTF8` never misreport each other.
- **Randomized property testing & realistic stress (GATE-A):** Dynamic default seed (replayable via `GATE_A_SEED`) plus 250 KB VG v2 payload stress across 1400×1400 covers.
- **20-run p50/p95 perf harness (GATE-E):** Computes true p50 and p95 with CI runner jitter tolerance.
- **Hygiene & CI:** Added ESLint flat config, V8 code coverage (`test:coverage`), executable `src/core/` mutation runner (`test:mutation`, asserting `>= 65%`), `SECURITY.md`, Dependabot, split `verify:light` (zero Playwright download), pinned forward Fisher-Yates pseudocode in `docs/protocol.md`, live GitHub Pages workflow, and README visuals.

## [1.0.0] - 2026-12-14

- Initial release implementing the VG v1 wire protocol, all 6 attack modes (M1–M6), Output Lab (Result, Forensic Diff, Bit Plane Inspector), Web Workers, and Acceptance Gates A–I.
