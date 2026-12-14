# Security Policy — SPECTRE//STEGO (KNOCKKNOCK)

## Supported Versions

| Version | Wire Protocol | Security Status |
| --- | --- | --- |
| `2.0.x` | **VG v2** (default) + VG v1 decode-compat | Actively maintained; cryptographic confidentiality & integrity |
| `1.0.x` | VG v1 only | Legacy unauthenticated obfuscation (32-bit FNV-1a seed ceiling, fixed keystream, no MAC) — upgrade to `2.0.x` |

## Cryptographic Guarantees & Boundaries

### What VG v2 Protects
- **Key derivation:** Per-message 128-bit CSPRNG `salt` + `PBKDF2-HMAC-SHA256` (600,000 iterations, OWASP 2024+ baseline) -> `HKDF-SHA-256` deriving independent 256-bit subkeys (`orderKey`, `headerKey`, `payloadKey`) and 96-bit nonces.
- **No magic or length oracle:** Neither the `VG` magic bytes nor the 24-bit payload length `L` appear in plaintext anywhere in the image. Both live inside a 22-byte `AES-256-GCM` ciphertext authenticated with `AAD = salt`.
- **No many-time pad:** Every embed draws a fresh 128-bit CSPRNG salt, producing independent channel permutations and independent AES-GCM keys/nonces across messages.
- **Integrity & tamper separation:** Payload bytes are encrypted with `AES-256-GCM` bound to `AAD = salt || innerHeader`. Bit flips in transit trigger `PAYLOAD_TAMPERED` separately from `AUTH_FAILED`.
- **Channel permutation:** 256-bit RFC 8439 ChaCha20 forward Fisher-Yates shuffle over all non-salt pixels.

### Explicit Non-Goals & Residual Risks
- **Statistical steganalysis:** Bit-plane-0 modes (`M1`, `M2`, `M3`, `M5`) remain detectable by RS-analysis or chi-square tests at high payload fill ratios. `M4 Spectral Fringe` leaves bit-plane 0 untouched (embedding in bit-plane 2), defeating plane-0 scanners, though plane-2 inspection will reveal it.
- **Lossy transport:** JPEG recompression and lossy social-media transcoding destroy spatial-domain LSB payloads. Share exported PNGs over lossless channels only.
- **Browser extension threat & `localStorage`:** By default, passphrases remain strictly in volatile RAM and are **never** written to `localStorage`. If you enable the opt-in *"Remember passphrase in localStorage"* checkbox, any browser extension with storage permissions on the origin can read the stored passphrase. Do not enable key persistence on shared or untrusted browsers.
- **Export metadata / filenames:** Cover-story filenames (`IMG_xxxx.png`) are enabled by default to avoid broadcasting mode or timestamp metadata.
- **VG v1 Legacy Mode:** Retained solely for decoding legacy images and golden-vector regression testing. Never use VG v1 for real secrets.
- **No key recovery:** Forgotten passphrases cannot be recovered.

## Reporting a Vulnerability

Please report cryptographic, XSS, parser, or memory-safety vulnerabilities privately via GitHub Security Advisories on `varien199x/KNOCKKNOCK` rather than opening a public issue. Include a minimal reproduction, affected version/mode, and expected vs actual behavior.
