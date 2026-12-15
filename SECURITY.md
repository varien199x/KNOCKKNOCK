# Security Policy — SPECTRE//STEGO (KNOCKKNOCK)

## Supported Versions

| Version | Wire Protocol | Security Status |
| --- | --- | --- |
| `3.0.x` | **VG v3 / M7 Deepwater** (default) + VG v2 (Capacity) + VG v1 decode-compat | Actively maintained; memory-hard Argon2id (64 MiB), mandatory strong passphrases, dual AES-256-GCM, transform-domain Q80 robustness, zero-network CSP |
| `2.x` | VG v2 (PBKDF2 600k) + VG v1 decode-compat | Superseded by `3.0.x`; still decodable automatically in `3.0.x` |
| `1.0.x` | VG v1 only | Legacy unauthenticated obfuscation (32-bit FNV-1a seed ceiling, fixed keystream, no MAC) — upgrade to `3.0.x` |

## Four Separate Security Properties

SPECTRE//STEGO strictly separates its claims into four independent properties — success in one never implies success in another:

1. **Confidentiality (VG v3 / VG v2):**
   - **VG v3 (M7 Deepwater):** Mandatory strong passphrase (`>= 12` chars, `>= 48` bits estimated entropy, common/sequential rejection enforced in both UI and core APIs) -> locally bundled WASM **Argon2id** (`64 MiB`, `t=3`, `p=1`, `32 B`) -> `HKDF-SHA-256` -> independent 256-bit `orderKey` (RFC 8439 ChaCha20), `headerKey` (`AES-256-GCM`), and `payloadKey` (`AES-256-GCM`), with fresh per-message 128-bit salt and 96-bit nonces.
   - **VG v2 (Capacity spatial):** Mandatory strong passphrase -> `PBKDF2-HMAC-SHA256` (600,000 iterations) -> `HKDF-SHA-256` -> ChaCha20 + dual `AES-256-GCM`.
2. **Integrity (VG v3 / VG v2):**
   - Dual 128-bit `AES-256-GCM` authentication tags. In VG v3, `AAD` binds the 46-byte outer metadata (`version`, `profile`, `kdfId`, `tier`, `salt`, `headerNonce`, `payloadNonce`), image dimensions (`W || H`), and decrypted inner header (`L`). Tampering or wrong-passphrase attempts fail cleanly with typed errors (`AUTH_FAILED` / `PAYLOAD_TAMPERED`); there is no silent downgrade to spatial LSB or unauthenticated decode.
3. **Robustness (M7 Deepwater only):**
   - Tested through independent native MozJPEG Q95/Q90/Q85/Q80 4:2:0, libjpeg-turbo Q80 4:2:0, and two successive Q85 passes.
   - Does **not** survive arbitrary cropping, resizing, rotation, post-embed grain/blur, or heavy recompression below Q80.
   - Capacity spatial modes (`M1–M5`) require pixel-identical lossless PNG transport.
4. **Stealth (Measured, Never Exaggerated):**
   - Visually subtle, but **not statistically undetectable**. Our own CI steganalysis suite (`src/core/forensics/steganalysis.ts`) measures plane-specific PoV chi-square (planes 0, 1, 2), spatial RS asymmetry, and M7 DCT periodicity, reaching high separation (AUC = 1.000) against dedicated targeted detectors at test fill rates. Do not treat steganography here as covert resistance against forensic steganalysis.

## Supply Chain, Privacy & Residual Risks

- **Zero external runtime assets:** All code, Argon2id WASM, and pure-TS self-check routines are self-hosted; `index.html` enforces a restrictive CSP (`connect-src 'none'`, `font-src 'self'`, `object-src 'none'`, `form-action 'none'`).
- **M6 Art (Double Exposure):** Explicitly unauthenticated, quantized 2-bpp artistic feature. Passphrases are not used and never protect the buried image.
- **Browser extension threat & `localStorage`:** Passphrases remain in volatile RAM by default (`rememberKey: false`). Opting in to `localStorage` persistence exposes the passphrase to any browser extension with storage permissions on the origin.
- **Export metadata / filenames:** Cover-story filenames (`IMG_xxxx.png`) are enabled by default.
- **VG v1 Legacy Mode:** Retained for backward-compatible automatic decoding and golden-vector regression testing only. Never use VG v1 for real secrets.
- **No key recovery:** Forgotten passphrases are permanently unrecoverable.

## Reporting a Vulnerability

Please report cryptographic, XSS, parser, or memory-safety vulnerabilities privately via GitHub Security Advisories on `varien199x/KNOCKKNOCK` rather than opening a public issue. Include a minimal reproduction, affected version/profile, and expected vs actual behavior.
