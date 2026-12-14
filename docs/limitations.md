# KNOWN LIMITATIONS & FAILURE MODE REGISTER — SPECTRE//STEGO

**Document:** `docs/limitations.md` | **Applies to:** VG v1 (legacy) & VG v2 (default, v2.0+)  
**Audience:** Contributors, auditors, and build agents — normative context for all PRs touching `src/core/` or `docs/protocol.md`.  
**Status:** Derived from (a) adversarial audit of `9a967cc` (v1.0.0), (b) observed real-world payload-loss incident in transport, (c) PRD §13 risks promoted to confirmed limitations.

> **Rule of engagement:** Every limitation here is either (1) mitigated with an executable acceptance criterion, (2) explicitly accepted with a user-facing disclosure obligation, or (3) deferred with a written justification. Nothing may remain undocumented. "Silent gap" is a defect class.

---

## Live Remediation Status Summary

| ID | Summary | Severity | Status (v2.1.0) | Evidence / Resolution |
| --- | --- | --- | --- | --- |
| **FM-01** | Transport transcoding & post-embed editing destroy LSB payloads | P0 | **MITIGATED (UX/Docs)** · M7 DCT **DEFERRED [PHASE 2]** | Delivery Rules card + Last-Pixel Rule in Inject/Output Lab/Field Manual/README (`AC-FM01.1`); interactive Decode Recovery Help diagnostic tree (`AC-FM01.2`); M7 Deepwater DCT deferred until Q80 100% GATE-A survival (`AC-FM01.3`). |
| **FM-02** | VG v1 32-bit FNV-1a keyspace + plaintext magic oracle | P0 | **CLOSED in VG v2** *(Argon2id memory-hardness noted)* | VG v2 default uses 128-bit CSPRNG salt + `PBKDF2-HMAC-SHA256` (600,000 iters) + `HKDF-SHA-256` + 256-bit RFC 8439 ChaCha20 + encrypted inner header (`AES-256-GCM`). Zero plaintext magic oracle. *Note:* PBKDF2-SHA256 is compute-hard, not memory-hard against custom GPU rigs; WASM Argon2id (`m >= 64 MiB`) tracked for v2.2. |
| **FM-03** | VG v1 nonce-less fixed keystream = many-time pad | P0 | **CLOSED in VG v2** | Per-message 128-bit CSPRNG salt derives unique ChaCha20 order keys and AES-256-GCM keys/nonces on every embed. Verified in `tests/core/vg2-crypto.test.ts`. |
| **FM-04** | VG v1 unmasked header leaks plaintext length `L` | P1 | **CLOSED in VG v2** *(VG v1 disclosed)* | VG v2 encrypts `[0x56, 0x47, 0x02, L]` inside a fixed 22-byte AES-256-GCM ciphertext (`AAD = salt`). VG v1 disclosure added to Field Manual & `SECURITY.md`. |
| **FM-05** | VG v1 lacks MAC / integrity protection | P1 | **CLOSED in VG v2** | Dual 128-bit `AES-256-GCM` tags (`AAD = salt` on header, `AAD = salt \|\| innerHeader` on payload) strictly separate `PAYLOAD_TAMPERED` from `AUTH_FAILED`. |
| **FM-06** | Export filename `spectre_{mode}_{ts}.png` leaks tradecraft | P2 | **CLOSED** | Default export switched to innocent cover-story `IMG_xxxx.png`; opt-out toggle restores lab timestamp naming. Verified in GATE-F E2E. |
| **FM-07** | Plaintext key stored in `localStorage` | P2 | **CLOSED** | Passphrases stay in volatile RAM by default (`rememberKey: false`). Explicit opt-in checkbox + browser extension threat disclosure in UI, `SECURITY.md`, and README. |
| **EQ-01** | Hard-coded GATE-A seeds + toy cover sizes only | P1 | **CLOSED** | Dynamic default seed (replayable via `GATE_A_SEED`) + 250 KB VG v2 payload stress across 1400×1400 covers in `gate-a-roundtrip.test.ts`. |
| **EQ-02** | Wall-clock perf gate max-of-5 flakes on shared CI | P1 | **CLOSED** | 20-run p50/p95 harness (`gate-e-perf.test.ts`), separated from instrumented V8 coverage, with CI jitter tolerance and telemetry logging. |
| **EQ-03** | No worker watchdog timeout | P2 | **CLOSED** | 30 s watchdog in `src/workers/client.ts` (`runWithWorkerWatchdog`) terminates wedged workers and falls back cleanly; unit-tested. |
| **EQ-04** | Misleading decode error taxonomy | P2 | **CLOSED** | `AUTH_FAILED`, `PAYLOAD_TAMPERED`, `WRONG_MODE`, `CORRUPT_LENGTH`, `PAYLOAD_TRUNCATED`, and `INVALID_UTF8` strictly separated and tested in GATE-G. |
| **EQ-05** | CI bundle size step asserted nothing | P2 | **CLOSED** | Enforced `scripts/check-bundle-size.ts` (`npm run check:bundle`) asserting total gzipped `dist/` `<= 350 KB` in CI. |
| **EQ-06** | Single-OS CI (no macOS cross-platform determinism check) | P2 | **CLOSED** | Added `[ubuntu-latest, macos-latest]` matrix job in `.github/workflows/ci.yml` running GATE-I golden hashes & VG v2 vectors. |
| **EQ-07** | Mutation testing missing | P3 | **CLOSED** | Added `scripts/mutation-test.ts` (`npm run test:mutation`, 14/14 = 100% killed vs `>= 65%` threshold) enforced in CI. |
| **EQ-08** | Chromium-only Playwright E2E | P3 | **CLOSED (CI matrix)** | Added Chromium + Firefox + WebKit projects in `playwright.config.ts` (`CI_ALL_BROWSERS=1`) and cross-browser CI job. |
| **EQ-09** | `docs/protocol.md` omitted Fisher-Yates direction & worked example | P2 | **CLOSED** | Forward Fisher-Yates pinned with pseudocode AND verified 4-pixel worked example (`key="test"`) pinned by unit test in `protocol.test.ts`. |
| **EQ-10** | No live demo link or README visuals | P3 | **CLOSED** | Live GitHub Pages demo (`https://varien199x.github.io/KNOCKKNOCK/`) + Bit-Plane 0, Forensic Diff, Dark UI, and 360px Mobile screenshots in README. |
| **EQ-11** | Missing `SECURITY.md`, Dependabot, `CHANGELOG.md`, tags | P3 | **CLOSED** | All committed and tagged (`v2.0.0`, `v2.1.0`). |

---

## 1. CRITICAL FAILURE MODES (Observed & Audited)

### FM-01: Transport transcoding & post-embed editing destroy all bit-plane payloads — CONFIRMED FIELD LOSS
**Severity:** P0 · **Class:** Environmental · **Observed:** Yes (chat-client upload path, Dec 2026)

**Mechanism.** Chat clients, social platforms, and messaging previews routinely re-encode images on upload: JPEG transcoding, thumbnail regeneration, and resampling rewrite pixel values wholesale. A payload living in bit-plane 0 (`M1/M2/M3/M5`) or bit-plane 2 (`M4`) does not survive even a single lossy pass, and does not survive resampling even when the container stays PNG.

**Kill chain reconstruction from the observed incident (four stacked destruction events):**

| Stage | Operation | Damage Mechanism | Survivable? |
| --- | --- | --- | --- |
| 1 | Film-grain overlay applied after embed | Pixel-level stochastic rewrite across LSB band | Only if applied **pre-embed** |
| 2 | Crop / reframe | Removes embedded pixels; payload slots cease to exist | Loss proportional to removed area |
| 3 | Resize (bicubic/lanczos) | Neighbor averaging destroys bit-exactness even in PNG | No |
| 4 | Chat-client transcode | JPEG recompression quantizes DCT coefficients; LSB plane randomized | No |

**Normative Operational Doctrine (published in UI, Field Manual, and README):**

```text
THE LAST-PIXEL RULE: The stego image must be the FINAL artifact.
Nothing may modify a single pixel after embedding.

Pipeline order (normative):
  edit -> grade -> grain -> crop -> resize -> FINAL FRAME -> EMBED -> export PNG -> attach as FILE
  EMBED IS ALWAYS LAST.
```

Apply film grain **before** embedding so the payload rides naturally inside the grain texture. Post-embed grain is an execution, not a disguise.

**Deferred Phase 2 Mitigation (`AC-FM01.3`):** DCT-coefficient embedding mode (`M7 "Deepwater"`) targeting JPEG Q >= 80 survival remains deferred to Phase 2 and will not ship until 100% survival at Q80 is proven across the GATE-A corpus.

---

### FM-02 through FM-05: VG v1 Cryptographic Limitations & VG v2 Resolution
In **VG v1** (`9a967cc`), all four cryptographic weaknesses were confirmed:
- **FM-02 (P0):** `fnv1a32` collapsed passphrases to a 32-bit seed with an unmasked `0x56 0x47` magic verification oracle.
- **FM-03 (P0):** Deterministic keystream `f(key)` without a per-message nonce created a many-time pad across messages sharing a key.
- **FM-04 (P1):** Unmasked `uint24` length `L` leaked exact payload byte count without any key.
- **FM-05 (P1):** Absence of a MAC prevented distinguishing in-transit bit tampering from wrong-key errors.

**Atomic Resolution in VG v2 (`v2.0.0+`, default):**
- **Salt:** Fresh 16-byte (128-bit) CSPRNG salt per embed, scattered across 43 fixed pixels (`vg2:salt`) or top Edge slots.
- **KDF:** `PBKDF2-HMAC-SHA256(passphrase, salt, 600_000 iterations)` -> `HKDF-SHA-256` deriving independent 256-bit `orderKey`, `headerKey`, `payloadKey` and 96-bit nonces.
- **Channel Permutation:** 256-bit RFC 8439 ChaCha20 forward Fisher-Yates over all non-salt pixels.
- **Dual AES-256-GCM:** Inner header `[0x56, 0x47, 0x02, L]` encrypted & authenticated with `AAD = salt` (zero plaintext magic/length oracle); payload encrypted & authenticated with `AAD = salt || innerHeader` (cleanly separates `PAYLOAD_TAMPERED` from `AUTH_FAILED`).
- **Remaining KDF nuance (explicitly documented):** Browser-native WebCrypto `PBKDF2-HMAC-SHA256` at 600,000 iterations is zero-dependency and meets OWASP 2024+ guidance, but is compute-hard rather than memory-hard (`Argon2id m >= 64 MiB`) against a dedicated GPU cluster. Users facing state-level or multi-GPU offline cracking should use high-entropy random passphrases (`>= 64` bits of entropy, e.g., 5+ Diceware words). Optional WASM Argon2id (`v2.2`) is tracked as a future enhancement.
- **VG v1 Legacy Mode:** Preserved exclusively for backward-compatible decoding and golden-vector testing. Never described as "encrypted" — always labeled **legacy obfuscated (unauthenticated)**.

---

### FM-06 & FM-07: Operational Security & Local Hygiene
- **FM-06 (Export filename metadata):** Default export filename is cover-story `IMG_xxxx.png` (zero mode or timestamp leakage). Lab naming (`spectre_{mode}_{yyyymmdd_hhmmss}.png`) is opt-in.
- **FM-07 (`localStorage` passphrase persistence):** Disabled by default (`rememberKey: false`). Passphrases live strictly in volatile RAM unless the user explicitly checks *"Remember passphrase in localStorage (readable by browser extensions)"*.

---

## 2. ACCEPTED LIMITATIONS (Disclosed Scope, Not Bugs)

1. **Statistical detectability of bit-0 modes:** `M1`, `M2`, `M3`, and `M5` raise plane-0 pairs-of-values entropy at high occupancy; RS-analysis and chi-square attacks detect them reliably. `M4 Spectral Fringe` leaves bit-plane 0 intact (defeating plane-0 scanners only). We ship the PoV chi-square detector (`chisquare.ts`) directly in the Output Lab.
2. **Payload capacity ceiling:** Text capacity is `floor((W * H * 3) / 8) - 54` bytes in VG v2 (`- 5` in VG v1). A `1400×1400` cover holds ~734 KB max; for lower statistical footprint, target `<= 10%` occupancy.
3. **M6 Double Exposure is quantized, not invisible:** 2 bpp burial leaves a measurable signature in bits `1..0`. Suitable for art, watermarks, and puzzle embeds — weak for covert secrecy.
4. **VG v1 legacy masking is obfuscation, not encryption:** Never use VG v1 for real secrets; VG v1 payload length is readable without a key.
5. **Alpha channel is flattened on ingest:** Transparency is composited against opaque black (`alpha = 255`) by `flattenOpaqueRgba` to prevent HTML5 Canvas premultiplied-alpha LSB corruption during PNG export/re-import. Alpha is never a payload carrier.
6. **Working-copy normalization:** Covers exceeding `1400 px` on their longest side are downsampled locally before embedding (30 MB file cap, 40 MP decode safety ceiling).

---

## 3. DECISION TREE — "My Payload Didn't Survive"

```text
Extraction failed?
├─ WRONG_MODE (probe found a valid VG v2 or v1 header under a sibling mode)
│    -> Switch to the detected mode. Root cause: operator selection. Payload INTACT.
├─ PAYLOAD_TAMPERED (VG v2 header authenticated, but payload GCM tag failed)
│    -> Right passphrase and right mode, but pixels inside the payload region were
│       modified in transit (bit flip, partial edit, or post-embed filter).
├─ AUTH_FAILED (VG v2) or MAGIC_MISMATCH (VG v1)
│    ├─ Did the file pass through ANY chat/social/screenshot/edit pipeline?
│    │    -> YES: Re-encoding/transcode/resize/grain destroyed the bit plane.
│    │       Payload DESTROYED. Re-embed on final frame & re-share as FILE attachment.
│    └─ NO transfer hops -> Wrong passphrase or wrong mode. Retry passphrase candidates.
├─ CORRUPT_LENGTH / PAYLOAD_TRUNCATED
│    -> Header survived partially or image was cropped/resized after embed.
│       Payload DAMAGED BEYOND RECOVERY.
└─ INVALID_UTF8 / WRONG_KEY (VG v1 legacy)
     -> Unauthenticated VG v1 payload corrupted or decoded with wrong passphrase.
```
