# SPECTRE//STEGO

> Upload an image, pick an attack style, walk away with a new picture carrying secrets nobody can see.

**SPECTRE//STEGO** is a zero-backend, 100% client-side steganographic payload injector, forensic analyzer, and recovery suite implementing the normative **VG v1** protocol. Everything runs locally in your browser with Canvas 2D and Web Workers — no images, keys, or payloads ever leave your device.

## Capabilities

- **Six Attack Styles (M1–M6)**
  - **M1 · Ghost Byte:** Identity cover transform; payload hidden in bit-plane 0 via keyed Fisher-Yates pixel permutation (`ord:+key`).
  - **M2 · Adversarial Storm:** Deterministic key-seeded noise wash (`storm:+key`, tunable amplitude 1–14) followed by Ghost Byte embed into bit-plane 0.
  - **M3 · Edge Camo:** Integer Sobel gradient ranking over bit-0-masked luminance quantized into width-8 buckets (`O(W·H)` counting sort) so payload targets high-frequency edges first and stays 100% rank-stable between cover and stego without requiring the original image.
  - **M4 · Spectral Fringe:** Horizontal chromatic split (`R` at `x+s`, `B` at `x-s`, `G` intact) with payload written into **bit-plane 2** — leaving bit-plane 0 completely untouched to defeat naive plane-0 LSB scanners.
  - **M5 · Datamosh Veil:** Key-seeded horizontal band shifts and RGB channel rotations (`glitch:+key`, tunable intensity 1–14) masking a bit-plane 0 payload.
  - **M6 · Double Exposure:** Buries a full second image at 2 bpp inside bits `1..0` of every RGB channel, decoded via exact `0..192 → 0..255` linear level stretching.
- **Forensic Output Lab**
  - **Result View:** Letterboxed preview with purely cosmetic CSS scanlines (DOM-only, never alters exported pixels).
  - **Forensic Diff View:** Amplified signed delta view (`Red = darkened`, `Green = brightened`, suppressed base luminance) with live debounced `×2–×64` gain slider over a cached base diff.
  - **Bit Plane Inspector:** Instant `R/G/B × Bit 0–3` (12 combinations) bilevel viewer + live Westfeld-Pfitzmann Plane-0 Pairs-of-Values Chi-Square readout.
- **Lossless PNG Export & Decoder**
  - Exports byte-identical sRGB PNG files (`spectre_{mode}_{yyyymmdd_hhmmss}.png`).
  - Built-in decoder distinguishes `WRONG_MODE`, `MAGIC_MISMATCH` (wrong key), `WRONG_KEY`, `CORRUPT_LENGTH`, and `PAYLOAD_TRUNCATED` cleanly.
- **Accessible & Privacy-First**
  - WCAG 2.1 AA dark & light themes, full keyboard flow, responsive down to 360px.
  - Only `key`, `mode`, `sliders`, and `theme` persist in `localStorage`; messages and images stay strictly in volatile memory.

## Protocol Documentation

The normative **VG v1** binary wire specification, PRNG seeding namespaces (`ord:`, `xor:`, `storm:`, `glitch:`), bit-plane assignments, and Double Exposure layout are documented verbatim in [docs/protocol.md](docs/protocol.md).

## Honest Threat Model

- **What it defends against:** casual visual inspection, accidental exposure, cleartext scraping (XOR keystream masking), and naive plane-0 LSB scanners (when using M4 Spectral Fringe).
- **What it does NOT defend against:** statistical steganalysis (RS-analysis, chi-square attacks on bit-0 modes), lossy re-encoding (JPEG/social media recompression destroys LSB payloads), or a determined adversary who knows or guesses the key.
- **Key recovery:** Keys are never uploaded or recoverable. If you forget the key, the payload cannot be decoded.

## Development & Verification

```bash
npm install
npm run dev          # Local dev server
npm run build        # Strict TypeScript check + production Vite bundle
npm test             # Unit tests + Acceptance Gates A, B, C, D, E, G, I
npm run test:e2e     # Playwright E2E + Acceptance Gates F & H (export integrity + axe-core a11y)
npm run test:all     # Full verification pipeline
```

### Acceptance Gates

| Gate | Scope | Implementation |
| --- | --- | --- |
| GATE-A | 10,000 property-based random round-trips (all modes, keys, capacity-edge, 6-script Unicode, Emoji, M6) | `tests/gates/gate-a-roundtrip.test.ts` |
| GATE-B | Visual invisibility on 200-image corpus (mean PSNR > 50 dB, mean SSIM > 0.995) | `tests/gates/gate-b-invisibility.test.ts` |
| GATE-C | Plane-0 PoV Chi-Square scanner resistance (M4 natural > 90%, M1 embedded > 90%) | `tests/gates/gate-c-scanner.test.ts` |
| GATE-D | M3 Edge Camo rank stability across 200 covers (recomputed strictly from stego, 100% pass) | `tests/gates/gate-d-edge-stability.test.ts` |
| GATE-E | Performance budgets (2048² Ghost median < 300 ms, 12 bit-planes @ 1400² < 50 ms, Diff < 32 ms) | `tests/gates/gate-e-perf.test.ts` |
| GATE-F | Browser PNG export byte-identical pixel round-trip + fresh-context decode | `tests/e2e/spectre.e2e.spec.ts` |
| GATE-G | Malicious & corrupted bitstream fuzzing (typed errors only, 40 MP allocation guard) | `tests/gates/gate-g-fuzz.test.ts` |
| GATE-H | WCAG 2.1 AA axe-core zero critical/serious violations (dark & light) + keyboard + 360px | `tests/e2e/spectre.e2e.spec.ts` |
| GATE-I | Canonical golden vector SHA-256 verification (`fixtures/parrot.png`, key `nightcity-2077`) | `tests/gates/gate-i-golden.test.ts` |
