# Changelog

All notable changes to **SPECTRE//STEGO (KNOCKKNOCK)** are documented in this file.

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
