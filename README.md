# SPECTRE//STEGO (`KNOCKKNOCK`)

[![Try Live in Browser](https://img.shields.io/badge/Try%20Live%20in%20Browser-GitHub%20Pages-38e89e?style=for-the-badge)](https://varien199x.github.io/KNOCKKNOCK/)
[![Protocol](https://img.shields.io/badge/Protocol-VG%20v2%20AES--256--GCM-11151b?style=for-the-badge)](docs/protocol.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)

> Upload an image, pick an attack style, walk away with a new picture carrying authenticated secrets nobody can see.

**SPECTRE//STEGO** is a zero-backend, 100% client-side authenticated steganographic payload injector, forensic analyzer, and recovery suite implementing the normative **VG v2** cryptographic protocol (with automatic backward-compatible **VG v1** decoding). Everything runs locally in your browser using Canvas 2D, WebCrypto, and Web Workers — no images, passphrases, or payloads ever leave your device.

---

## Visual Tour

### Output Lab — Bit-Plane 0 Noise Reveal & Forensic Amplified Diff

| Bit-Plane 0 Reveal (70 KB VG v2 payload @ 52.58 dB PSNR) | Forensic Amplified Diff (Red = Darkened, Green = Brightened) |
| --- | --- |
| ![Bit-Plane 0 reveal showing high-entropy VG v2 ciphertext in LSB plane](docs/assets/bitplane-moneyshot.png) | ![Forensic amplified diff view showing signed RGB channel deltas](docs/assets/forensic-diff.png) |

<details>
<summary>Full Desktop Dark UI & 360px Mobile Responsive Views</summary>

| Desktop Dark (Spectral Fringe + VG v2) | 360px Mobile Viewport |
| --- | --- |
| ![Full desktop dark UI](docs/assets/hero-dark.png) | ![360px responsive mobile UI](docs/assets/mobile-360.png) |

</details>

---

## Cryptographic & Steganographic Architecture

### VG v2 Authenticated Envelope (Default)
- **Per-Message 128-bit Salt:** Fresh CSPRNG salt (`crypto.getRandomValues`) on every embed eliminates fixed-keystream many-time-pad reuse.
- **Hardened KDF:** `PBKDF2-HMAC-SHA256` at **600,000 iterations** (OWASP 2024+ baseline) -> `HKDF-SHA-256` deriving independent 256-bit subkeys (`orderKey`, `headerKey`, `payloadKey`) and 96-bit nonces.
- **256-bit Channel Permutation:** Pure-TypeScript RFC 8439 **ChaCha20** forward Fisher-Yates shuffle over all non-salt pixels (verified against the official RFC 8439 §2.3.2 test vector).
- **Zero Plaintext Magic or Length Oracle:** Both the magic version bytes (`0x56 0x47 0x02`) and uint24 payload length `L` are encrypted & authenticated inside a 22-byte `AES-256-GCM` inner header (`AAD = salt`).
- **Authenticated Integrity & Tamper Separation:** Payload ciphertext is encrypted with `AES-256-GCM` (`AAD = salt || innerHeader`). Flipping even 1 bit in transit produces `PAYLOAD_TAMPERED`, strictly distinguished from `AUTH_FAILED`, `WRONG_MODE`, `PAYLOAD_TRUNCATED`, `CORRUPT_LENGTH`, and `INVALID_UTF8`.
- **OPSEC Export & Memory Hygiene:** Export defaults to innocent camera-style filenames (`IMG_xxxx.png`) so mode and timestamp aren't leaked (opt-out toggle restores `spectre_{mode}_{yyyymmdd_hhmmss}.png`). Passphrases remain strictly in volatile RAM by default (`localStorage` persistence is opt-in and explicitly warns about browser extension access).

### Six Attack Styles (M1–M6)

| Mode | Bit Plane | Cover Transform | Posture |
| --- | --- | --- | --- |
| **M1 · Ghost Byte** | `0` | Identity | Invisible (`> 50 dB` PSNR, `> 0.995` SSIM); detectable by plane-0 histograms at high fill |
| **M2 · Adversarial Storm** | `0` | Key-seeded per-pixel noise wash (1–14) | Whole-frame plane-0 scramble resembles adversarial perturbation |
| **M3 · Edge Camo** | `0` | Quantized integer Sobel bucket ranking (`width = 8`) | Concentrates payload into top 35% edges; 100% cover→stego rank-stable without original |
| **M4 · Spectral Fringe** | `2` | Horizontal chromatic R/B split (1–14 px) | Leaves bit-plane 0 untouched; defeats naive plane-0 LSB scanners |
| **M5 · Datamosh Veil** | `0` | Key-seeded horizontal band shifts + RGB channel rotations | Aesthetic glitch camouflage |
| **M6 · Double Exposure** | `1–0` | 2 bpp buried second image (`0..192 → 0..255` stretch) | Full visual shadow layer |

### Protocol & Security Docs
- Normative **VG v2** & **VG v1** wire specification (including pinned forward Fisher-Yates pseudocode & worked 4-pixel vector): [docs/protocol.md](docs/protocol.md)
- Known Limitations & Failure Mode Register (FM-01..07, EQ-01..11, live closure status): [docs/limitations.md](docs/limitations.md)
- Honest threat model, extension exposure notes, and vulnerability reporting: [SECURITY.md](SECURITY.md)
- Release history: [CHANGELOG.md](CHANGELOG.md)

---

## Operational Doctrine — The Last-Pixel Rule

```text
THE LAST-PIXEL RULE: The stego image must be the FINAL artifact.
Nothing may modify a single pixel after embedding.

Pipeline order (normative):
  edit -> grade -> grain -> crop -> resize -> FINAL FRAME -> EMBED -> export PNG -> attach as FILE
  EMBED IS ALWAYS LAST.
```

Apply film grain **before** embedding so the payload rides inside the grain texture. Post-embed grain, crop, resize, screenshots, or inline chat uploads destroy bit-plane payloads. Always share as a **file attachment** (Discord file upload, email attachment, cloud link, AirDrop, Signal original).

<details>
<summary>Failure Diagnostic Decision Tree ("My payload didn't survive")</summary>

```text
Extraction failed?
├─ WRONG_MODE (probe found valid VG v2/v1 header under a sibling mode)
│    -> Switch to detected mode. Payload INTACT.
├─ PAYLOAD_TAMPERED (VG v2 header authenticated, payload GCM tag failed)
│    -> Right passphrase & mode, but pixels inside payload were modified in transit.
├─ AUTH_FAILED (VG v2) or MAGIC_MISMATCH (VG v1)
│    ├─ File passed through chat/social/screenshot/edit pipeline?
│    │    -> YES: Re-encoding/transcode destroyed bit plane. Re-embed & attach as FILE.
│    └─ NO transfer hops -> Wrong passphrase or wrong mode.
├─ CORRUPT_LENGTH / PAYLOAD_TRUNCATED
│    -> Crop, resize, or post-embed grain damaged payload.
└─ INVALID_UTF8 / WRONG_KEY (VG v1 legacy)
     -> Unauthenticated VG v1 payload corrupted or wrong passphrase.
```

</details>

---

## Honest Threat Model

- **What VG v2 defends against:** unauthorized decryption, passphrase brute-forcing (600k PBKDF2-SHA256 + 256-bit keyspace), many-time-pad crib dragging (per-message 128-bit salt), plaintext magic/length oracles, in-transit bit tampering (dual AES-256-GCM), casual visual observation, and naive plane-0 LSB scanners (via M4 Spectral Fringe).
- **What it does NOT defend against:** statistical steganalysis (RS-analysis / chi-square on bit-0 modes at high fill ratios), lossy transport (JPEG / social-media recompression destroys spatial-domain LSB payloads), or compromised browser extensions if you opt in to `localStorage` key persistence.
- **No key recovery:** Forgotten passphrases are permanently unrecoverable.

---

## Development & Verification

Fast verification requires **no Playwright browser download**:

```bash
npm install
npm run verify:light   # Typecheck + ESLint + all Vitest unit/property/fuzz/golden gates (~4 s)
npm run test:coverage  # V8 statement/branch/function coverage report
npm run bench          # Uninstrumented 20-run p50/p95 performance harness (Gate E)
npm run test:mutation  # Executable src/core/ mutation testing gate (>= 65% required)
```

Full browser E2E & WCAG 2.1 AA accessibility verification (requires Chromium via `npx playwright install chromium`):

```bash
npm run build          # Strict TypeScript check + Vite production bundle (~40 KB gzipped)
npm run check:bundle   # Enforced <= 350 KB gzipped bundle size budget (EQ-05)
npm run test:e2e       # Playwright E2E export byte-equality + axe-core Dark/Light + 360px (Gates F, H)
npm run test:all       # Full pipeline (verify:light + build + test:e2e)
```

### Executable Acceptance Gates

| Gate | Scope | Implementation |
| --- | --- | --- |
| **GATE-A** | 10,000 randomized property round-trips (dynamic seed, replayable via `GATE_A_SEED`) + VG v2 property suite + 250 KB on 1400² stress + M6 | `tests/gates/gate-a-roundtrip.test.ts` |
| **GATE-B** | Visual invisibility on 200-image corpus (mean PSNR > 50 dB, mean SSIM > 0.995) | `tests/gates/gate-b-invisibility.test.ts` |
| **GATE-C** | Plane-0 PoV Chi-Square scanner resistance (M4 natural > 90%, M1 embedded > 90%) | `tests/gates/gate-c-scanner.test.ts` |
| **GATE-D** | M3 Edge Camo rank stability across 200 covers (recomputed strictly from stego, 100% pass) | `tests/gates/gate-d-edge-stability.test.ts` |
| **GATE-E** | 20-run p50/p95 benchmarks (2048² VG v1 & VG v2 600k KDF, 12 bit-planes @ 1400², cached Diff) | `tests/gates/gate-e-perf.test.ts` |
| **GATE-F** | Live browser PNG export byte-identical pixel round-trip + OPSEC filename + fresh-context VG v2 decode | `tests/e2e/spectre.e2e.spec.ts` |
| **GATE-G** | Malicious & corrupted bitstream fuzzing + non-overlapping error taxonomy + 40 MP allocation guard | `tests/gates/gate-g-fuzz.test.ts` |
| **GATE-H** | WCAG 2.1 AA axe-core zero critical/serious violations (Dark & Light) + keyboard flow + 360px | `tests/e2e/spectre.e2e.spec.ts` |
| **GATE-I** | Canonical golden vector SHA-256 verification (`fixtures/parrot.png`, key `nightcity-2077`) | `tests/gates/gate-i-golden.test.ts` |
| **VG v2 + E3** | RFC 8439 ChaCha20 test vector, salt uniqueness, GCM tamper separation, OPSEC storage, 30 s worker watchdog | `tests/core/vg2-crypto.test.ts` |
