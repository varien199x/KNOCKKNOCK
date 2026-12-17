# KNOCKKNOCK (`SPECTRE//STEGO` v3.0.0 — Deepwater)

[![Try Live in Browser](https://img.shields.io/badge/Try%20Live%20in%20Browser-GitHub%20Pages-38e89e?style=for-the-badge)](https://varien199x.github.io/KNOCKKNOCK/)
[![Protocol v3](https://img.shields.io/badge/Protocol-VG%20v3%20Argon2id%20%2B%20M7%20DCT-11151b?style=for-the-badge)](docs/protocol-v3.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)

> Hide encrypted text payloads — secret notes, prompt-injection strings, dead-drops, or CTF flags — or a second image inside an ordinary photo, 100% locally in your browser. Tested through JPEG quality 80, 4:2:0 chroma subsampling, with automatic VG v3 / v2 / v1 decode.

![KNOCKKNOCK (SPECTRE//STEGO v3.0 Deepwater) — Obsidian Dark UI with real lighthouse photo, JPEG Q80 self-check passed, and lossless PNG export](docs/assets/hero-dark.png)

**KNOCKKNOCK** (`SPECTRE//STEGO` v3.1.0 — Deepwater) is a zero-backend, self-hosted, 100% client-side steganographic suite running locally via WebAssembly (**Argon2id 64 MiB** + lazy on-demand **libheif** for `.heic`/`.heif`), WebCrypto (**HKDF-SHA-256** + dual **AES-256-GCM**), Canvas 2D, and Web Workers under a strict `connect-src 'none'` Content Security Policy. No images, passphrases, or payloads ever leave your browser tab.

> **Offline / USB / Air-Gapped Use:** Download **`knockknock-v3.1.0-standalone.html`** from [GitHub Releases](https://github.com/varien199x/KNOCKKNOCK/releases/latest) and double-click it directly (`file://`, zero local server required — no browser `Ctrl+S` needed), or download the POSIX **`knockknock-v3.1.0-offline.zip`** to self-host via `python3 -m http.server`.

---

## Visual Tour

### Real MozJPEG Q80 4:2:0 Survival & Forensic Diff (`×64`)

| Auto-Decode from Native MozJPEG Q80 (`58.4 KB` `.jpg` → `Authenticated · 123 ms`) | Forensic Amplified Diff (`×64` DCT Block Deltas · Red = Darkened, Green = Brightened) |
| --- | --- |
| ![Decode tab authenticating a 58.4 KB native MozJPEG Q80 4:2:0 JPEG automatically](docs/assets/jpeg-q80-decode.png) | ![Forensic amplified diff view at 64x gain showing luma DCT block edits](docs/assets/forensic-diff.png) |

<details>
<summary>Bit-Plane Inspector, Paper Light Theme & 360px Mobile Views</summary>

| Bit-Plane 0 & χ² Inspector | Paper Light Theme |
| --- | --- |
| ![Bit-Plane 0 inspector with live Plane 0 chi-square readout](docs/assets/bitplane-moneyshot.png) | ![Paper light theme output view](docs/assets/hero-light.png) |

| 360px Responsive Mobile Viewport |
| --- |
| ![360px responsive mobile UI](docs/assets/mobile-360.png) |

</details>

---

## Purpose-Driven Profiles

| Profile | Mechanism | Tested Transport | Cryptographic Protection |
| --- | --- | --- | --- |
| **Robust — M7 Deepwater (Default)** | Luma-only 8×8 DCT mid-frequency AC STDM pairs + GF(256) Reed–Solomon + interleaving + closed-loop self-check | **Tested through JPEG quality 80, 4:2:0 chroma subsampling** (and 2× Q85) via independent MozJPEG & `libjpeg-turbo` | Mandatory strong passphrase → **Argon2id (`64 MiB`, `t=3`, `p=1`)** → HKDF-SHA-256 → ChaCha20 + dual AES-256-GCM (`VG v3`) |
| **Capacity — Spatial (`M1–M5`, Advanced)** | Bit-plane 0 (`M1/M2/M3/M5`) or bit-plane 2 (`M4` Spectral Fringe) spatial replacement | **Lossless pixel-identical PNG only** (no JPEG, resize, or crop) | Mandatory strong passphrase → `PBKDF2-HMAC-SHA256` (600k) → HKDF-SHA-256 → ChaCha20 + dual AES-256-GCM (`VG v2`) |
| **Art — Double Exposure (`M6`)** | Quantized 2-bpp buried visual image layer (`0..192 → 0..255` stretch) | Lossless PNG | **Unauthenticated art feature** — no passphrase, not covert secrecy |
| **Unified Auto-Decode** | Automatic version/profile negotiation (`VG v3 → VG v2 → VG v1`) | Drop any image + passphrase (no mode guessing required) | Strict separation; never silently downgrades on `AUTH_FAILED` |

> **Scope clarification:** Text modes carry arbitrary encrypted UTF-8 bytes for extraction with this decoder (they are **not** optical/OCR prompt-injection exploits). `M6` Double Exposure is explicitly an unauthenticated 2 bpp art feature.

---

## Four Separate Security Properties (Honest Threat Model)

Success in one property never implies success in another:

1. **Confidentiality:** VG v3 requires a strong passphrase (`>= 12` chars, `>= 48` bits estimated entropy, rejecting blank/common/sequential strings in both UI and core APIs) fed into locally bundled WASM **Argon2id (`64 MiB`, `t=3`, `p=1`)** → `HKDF-SHA-256` → 256-bit RFC 8439 ChaCha20 block permutation + dual `AES-256-GCM` with fresh per-message 128-bit salt and 96-bit nonces.
2. **Integrity:** Dual 128-bit `AES-256-GCM` tags bind VG v3 outer metadata (`version`, `profile`, `kdfId`, `tier`, `salt`, `headerNonce`, `payloadNonce`), image dimensions (`W || H`), and decrypted inner header (`L`) as associated data. Tampering or wrong passphrases fail closed with typed errors (`AUTH_FAILED` / `PAYLOAD_TAMPERED`); M7 Deepwater never silently falls back to spatial LSB.
3. **Robustness (M7 Deepwater only):** Every M7 embed runs a deterministic pure-TypeScript ISO/IEC 10918-1 JPEG 4:2:0 closed-loop self-check inside the browser worker before enabling export, and CI verifies survival against independent native **MozJPEG** (`Q95`, `Q90`, `Q85`, `Q80`, `2× Q85`) and **`libjpeg-turbo`** (`Q80`) across 10 content classes plus an independent Python reference decoder (`scripts/independent_v3_decoder.py`). **Not supported in v3.0:** arbitrary cropping, resizing, rotation, post-embed grain/blur, or heavy recompression below Q80. Prefer original file attachments when sending images.
4. **Stealth (Measured, Not Overstated):** Visually subtle and robust to the listed transforms; **statistical detectability depends on image content and occupancy**. Our own CI steganalysis suite (`src/core/forensics/steganalysis.ts`) measures plane-0/1/2 PoV chi-square, spatial RS asymmetry, and M7 DCT periodicity — all targeted detectors separate embedded synthetic test images cleanly (`AUC = 1.000` at test fill rates), and real-photo AUCs with 95% confidence intervals are published below. Do not rely on steganographic stealth against forensic steganalysis.

### Protocol & Engineering Specifications
- Real-Image Corpus Transport & Steganalysis Report (`180` real images, `402` trials, `124` Kodak + DIV2K photographs): [docs/benchmarks/real-corpus-v3-report.md](docs/benchmarks/real-corpus-v3-report.md) ([manifest](corpus/manifest.json), [raw JSON](docs/benchmarks/real-corpus-v3-results.json))
- Normative **VG v3 / M7 Deepwater** protocol spec: [docs/protocol-v3.md](docs/protocol-v3.md)
- Normative **VG v2 & VG v1** spatial wire specification: [docs/protocol.md](docs/protocol.md)
- v3.0.0 release-blocking engineering spec: [docs/V3-DEEPWATER.md](docs/V3-DEEPWATER.md)
- Known Limitations & Failure Mode Register: [docs/limitations.md](docs/limitations.md)
- Security policy & vulnerability disclosure: [SECURITY.md](SECURITY.md)
- Release history: [CHANGELOG.md](CHANGELOG.md)

---

## Measured Verification Evidence (v3.0.0)

| Check | Measured Result | Implementation |
| --- | --- | --- |
| **Real-Image Corpus Transport (`180` real images, `402` trials)** | **384/384 (`100%`)** on Kodak 24 + DIV2K 100 + Pre-JPEG Q90 24 + Grayscale 20 + UI 6 across PNG, MozJPEG Q95–Q80, `libjpeg-turbo` Q80, `2× Q85`, wrong-key `AUTH_FAILED`, and stretch Q75 (real-photo mean `46.1–50.3 dB` PSNR, `0.986–0.992` SSIM); pure-white dense serif text doc (`doc_paper_twocol.png`) had `2` clean closed-loop rejections + `1` `2× Q85` miss; stretch WebP Q80 `27.5%` | [real-corpus-v3-report.md](docs/benchmarks/real-corpus-v3-report.md) & `scripts/eval-real-corpus.ts` |
| **Real-Photo Steganalysis (`124` Kodak + DIV2K photos, 95% CI)** | M7 DCT periodicity (`delta ∈ {16,24,40}`): `32 B = 0.493 [0.427, 0.569]`, `512 B = 0.625 [0.554, 0.698]`, `4096 B = 0.998 [0.993, 1.000]`; M1 Ghost RS asymmetry: `0.770` (`5%`) → `0.962` (`10%`) → `1.000` (`50%`); M4 Fringe Plane-2 PoV: `0.568` (`10%`) → `0.862` (`50%`) | [real-corpus-v3-results.json](docs/benchmarks/real-corpus-v3-results.json) |
| **CI Synthetic 10-Class MozJPEG Q95–Q80 + 2× Q85** | **100% exact decode** across all 10 CI slices + 32 B / 512 B / 4 KiB cells on 1024² on every PR/push | `tests/gates/gate-v3-transport.test.ts` |
| **Independent Python Cross-Validation** | Deterministic VG v3 vectors decode byte-identically in Python (`PIL` + `numpy` + `cryptography`) after MozJPEG Q80 4:2:0 | `scripts/independent_v3_decoder.py` & `tests/core/vg3-deepwater.test.ts` |
| **Production KDF & M7 1 MP Performance (V3 §11)** | Argon2id 64 MiB `p95 = 121.7 ms` (<= 1.5 s); M7 1 MP embed w/ Q80 self-check excl. KDF `p95 = 244.5 ms` (<= 3 s); M7 1 MP decode excl. KDF `p95 = 6.5 ms` (<= 2 s) | `tests/gates/gate-e-perf.test.ts` |
| **Honest Steganalysis Suite (V3 §10)** | `Ghost-Plane0 AUC = 1.000`, `Fringe-Plane2 AUC = 1.000`, `Ghost-RS AUC = 1.000`, `M7-DCT AUC = 1.000` (proves detectors work & prevents overclaiming) | `tests/gates/gate-v3-steganalysis.test.ts` |
| **Property-Based Round-Trips (GATE-A)** | 10,000 randomized VG v1 + VG v2 + 250 KB on 1400² stress + M6 + UTF-8 BOM regression (dynamic seed, replayable via `GATE_A_SEED`) | `tests/gates/gate-a-roundtrip.test.ts` |
| **Core Coverage & Mutation Score** | `src/core/deepwater` `95.97%` statements / `100%` functions; **23/23 (`100%`)** core mutants killed (`>= 65%` gate) | `vitest.config.ts` & `scripts/mutation-test.ts` |
| **Production Bundle & Zero-Network CSP** | **`110.15 KB` gzipped** core (`31.5%` of 350 KB budget, Argon2id WASM & 9 self-hosted WOFF2 fonts included) + `699.79 KB` lazy on-demand HEIC WASM codec; `0` external network requests & `0` CSP violations verified in Playwright | `scripts/check-bundle-size.ts` & `tests/e2e/spectre.e2e.spec.ts` |
| **Browser E2E & Accessibility (GATE-F, H)** | M7 Deepwater → PNG export → native MozJPEG Q80 → fresh-context auto-decode; 0 critical/serious axe-core violations (Dark & Light); 0 horizontal overflow @ 360px | `tests/e2e/spectre.e2e.spec.ts` |

> **Corpus scope note:** CI runs our deterministic 10-class corpus (`tests/helpers/corpus.ts`) on every PR/push so builds remain self-contained; our retained real-image evaluation ([docs/benchmarks/real-corpus-v3-report.md](docs/benchmarks/real-corpus-v3-report.md), [corpus/manifest.json](corpus/manifest.json)) exercises 180 real/real-derived images (`24` Kodak film scans + `100` ETH Zurich DIV2K DSLR photos + `24` pre-JPEG Q90 + `20` grayscale + `12` Chromium UI/document renders) via `scripts/eval-real-corpus.ts`. Reaching V3-DEEPWATER §7/§8's full 1,000-photo-per-cell scale remains an open benchmark expansion tracked transparently in the report.

---

## Development & Verification

Fast verification requires **no Playwright browser download**:

```bash
npm install
npm run verify:light   # Typecheck + ESLint + all 12 Vitest unit/transport/steganalysis/golden gates
npm run test:coverage  # V8 coverage report with enforced src/core/** thresholds
npm run bench          # Uninstrumented performance benchmarks (Gate E + V3 §11 Argon2id & M7 1 MP)
npm run test:mutation  # Executable 23-mutant src/core/ mutation gate (>= 65% required)
```

Full browser E2E, MozJPEG round-trip, zero-network CSP, and WCAG 2.1 AA accessibility checks:

```bash
npm run build          # Strict TypeScript check + Vite production bundle (~110.2 KB core gzipped + lazy HEIC WASM)
npm run check:bundle   # Enforced <= 350 KB gzipped bundle size budget
npm run test:e2e       # Playwright E2E + MozJPEG Q80 auto-decode + axe-core Dark/Light + 360px
npm run test:all       # Full pipeline (verify:light + build + test:e2e)
```

Independent Python reference decoder (requires `pip install pillow numpy cryptography`):

```bash
python scripts/independent_v3_decoder.py <stego.jpg|stego.png> "<passphrase>"
```
