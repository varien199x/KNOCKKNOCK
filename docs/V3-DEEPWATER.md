# SPECTRE//STEGO v3.0.0 — DEEPWATER

**Status:** PROPOSED — RELEASE-BLOCKING ENGINEERING SPECIFICATION  
**Target:** v3.0.0  
**Supersedes:** the deferred Phase 2 M7 work in `docs/limitations.md`  
**Applies to:** protocol, embedding, decoding, UI, testing, CI, deployment, and release claims

---

## 0. Purpose

v3 is not another cosmetic mode, README remediation pass, or larger collection of synthetic tests.

The objective is a tool whose strongest claims survive hostile, independent, real-world testing:

> A user can embed a short encrypted payload into an ordinary photograph, transmit that image through a tested JPEG Q80 4:2:0 transcode, and recover the exact payload with a strong passphrase. The application works locally, requires a meaningful passphrase, automatically identifies the payload format, and proves every published claim against real images in CI.

If that sentence is not demonstrably true, v3 is not ready.

### The standard

The next version must be scary in five places at once:

1. **Cryptography:** memory-hard passphrase derivation and mandatory passphrase strength.
2. **Robustness:** a new default transform-domain mode that survives JPEG Q80.
3. **Verification:** real photographs, independent codecs, negative controls, and adversarial transport tests.
4. **Usability:** safe defaults, automatic detection, honest capacity reporting, and no silent downgrade.
5. **Release discipline:** no deployment unless every release gate is green.

Anything less is another incremental v2 release.

---

## 1. Current Problems to Eliminate

| Problem | Current evidence | Required v3 outcome |
|---|---|---|
| Spatial LSB payloads are fragile | M1–M5 modify bit 0 or bit 2 | New robust default independent of spatial LSB replacement |
| Blank passphrases are accepted | UI and VG v2 core accept `key: ''` | Blank and weak passphrases rejected before expensive work begins |
| The strongest property suite mainly exercises VG v1 | 10,000 legacy cases versus a much smaller VG v2 suite | Current protocol receives the largest randomized and boundary suite |
| Invisibility tests use synthetic gradients | Procedurally generated 128×128 images | Real-photo corpus covering photographs, screenshots, text, noise, and flat content |
| M4 resistance is tested with a plane-0 scanner | M4 deliberately stores in plane 2 | Plane-specific and model-based steganalysis for every profile |
| Several modes primarily add cosmetic distortion | Noise, chromatic split, and glitch transforms | Profiles are organized by transport/security purpose, not visual gimmick |
| Browser CI is not consistently green | Chromium E2E failure on current main | Repeatedly green CI before any deployment |
| Documentation can run ahead of evidence | Detailed claims tracked manually in Markdown | Every public claim mapped to an executable gate and retained result |
| Live deployment does not require full CI success | Pages build/deploy is separate from CI | Deployment only after the complete release pipeline succeeds |
| Third-party resources remain in the page | Google Fonts requests | Fully self-hosted assets and a restrictive CSP |

---

## 2. Product Profiles

Replace the current collection of six similarly presented “attack styles” with four purpose-driven profiles.

### 2.1 Robust — M7 Deepwater

**Default for all new embeddings.**

- Transform-domain luma embedding.
- Designed and tested for JPEG Q80 4:2:0 survival.
- Uses error correction, interleaving, and confidence-based erasure recovery.
- Mandatory Argon2id passphrase derivation.
- Closed-loop post-embed and simulated-transport verification before export.
- No fallback to LSB when robust capacity or verification fails.

Public label:

> **Robust encrypted embedding — tested through JPEG quality 80.**

Do not call it undetectable unless the steganalysis gates in §10 justify that claim.

### 2.2 Capacity — Existing VG v2 Spatial Modes

Keep the best existing VG v2 functionality for users who prioritize capacity over transport resilience.

- Available only under an **Advanced / Legacy capacity** section.
- Clearly labeled as spatial and lossless-transport-only.
- Same strengthened passphrase rules as M7.
- No claim that bit-plane changes make the payload hard to detect.
- M2/M4/M5 may remain as visual variants, but they no longer imply distinct security levels.

Public label:

> **Higher capacity — PNG must remain pixel-identical.**

### 2.3 Art — M6 Double Exposure

Retain as an artistic feature, not a secrecy feature.

- Explicitly marked unauthenticated and quantized.
- Never display a VG v2/v3 authenticated badge for M6.
- Do not suggest that a passphrase protects the buried image.

### 2.4 Legacy Decode

VG v1 and VG v2 remain decodable indefinitely.

- VG v1 embedding may be removed from the normal UI.
- Legacy protocols move behind an advanced compatibility option.
- Existing golden vectors and legacy recovery tests must continue to pass.
- A user must never need to know whether an old image is VG v1, VG v2, or VG v3 before clicking Decode.

---

## 3. M7 Deepwater — Reference Architecture

QIM/STDM-style DCT embedding is the reference design. A different algorithm may replace it only if it passes the same or stricter tests, has a complete public specification, and does not weaken the API or failure behavior.

### 3.1 Color and Block Processing

1. Normalize the cover to opaque sRGB using the existing ingest rules.
2. Convert RGB to full-range BT.601 luma and chroma.
3. Embed only in **luma**. JPEG 4:2:0 chroma subsampling must not affect payload recovery.
4. Divide the luma plane into aligned 8×8 blocks.
5. Compute forward DCT using a pinned integer or explicitly specified floating-point implementation.
6. Leave DC coefficients untouched.
7. Use a documented set of mid-frequency AC coefficients, selected to survive the target JPEG quantization tables.
8. Avoid chroma-only, high-frequency, clipping-prone, and visually smooth regions where appropriate.

The exact color conversion, DCT, rounding, clipping, and coefficient indexing rules belong in `docs/protocol-v3.md`.

### 3.2 Coefficient Selection

Coefficient eligibility must be deterministic and stable under the expected distortion.

Selection may consider:

- Local luminance variance.
- Edge and texture energy.
- Distance from flat blocks.
- JPEG quantization-step sensitivity.
- Expected RGB round-trip clipping.
- Coefficient magnitude and proximity to a quantization boundary.
- A keyed ChaCha20 permutation over otherwise eligible blocks.

Do not rely on an unstable cover-versus-stego ranking unless invariance is formally guaranteed and independently tested.

### 3.3 Quantized Embedding

Use dithered quantization or spread-transform dither modulation rather than naïve coefficient replacement.

The quantization step must account for:

- The target JPEG Q80 quantization table.
- Coefficient frequency.
- Local visual masking.
- Payload profile and requested robustness level.
- RGB/IDCT round-trip error.

After IDCT, recompute the relevant coefficients and verify that the intended symbols remain recoverable. If rounding or clipping damaged them, retry with another eligible coefficient or a stronger quantization step.

### 3.4 Robust Metadata Discovery

Use one mode-independent robust metadata channel for:

- Protocol version.
- KDF identifier and parameters.
- Embedding profile.
- Error-correction profile.
- Public salt and nonces.

This metadata may be public if necessary for reliable discovery. If so, stop treating “no plaintext protocol marker” as an absolute design goal.

The following remain encrypted and authenticated:

- Payload length.
- Payload content type.
- Optional filename or other future metadata.
- Plaintext payload.
- Integrity-related internal parameters.

The outer metadata must be bound into every AEAD operation as associated data.

### 3.5 Error Correction

M7 must not rely on repetition alone.

Reference construction:

- Split the encrypted payload into bounded chunks.
- Apply Reed–Solomon over GF(256), or another documented code with equivalent recovery properties.
- Interleave encoded symbols across distant blocks and coefficient positions.
- Repeat and majority-vote the small protocol header where useful.
- Derive per-symbol confidence from the distance to quantization boundaries.
- Mark low-confidence symbols as erasures before error-correction decoding.
- Run AES-GCM verification only after error correction.

Error-correction parameters must be fixed by a named profile and included in the public protocol specification.

Required profiles:

| Profile | Intended use | Required transport |
|---|---|---|
| `ROBUST_Q80` | Default | Independent JPEG Q80 4:2:0 |
| `ROBUST_Q85` | Lower visual impact | Independent JPEG Q85 4:2:0 |

Additional profiles are optional and must not delay v3.

### 3.6 Closed-Loop Verification

Before displaying or exporting an M7 result:

1. Decode the newly produced pixel buffer and compare the recovered payload byte-for-byte.
2. Simulate the advertised JPEG transport using the deterministic test codec.
3. Decode the transcoded result and again compare byte-for-byte.
4. If either check fails, retry using a stronger permitted parameter set.
5. If all permitted attempts fail, reject the operation with a typed error.

Never silently fall back to M1–M5.

Required new errors include:

- `ROBUST_CAPACITY_EXCEEDED`
- `ROBUST_COVER_UNSUITABLE`
- `ROBUST_PARAMETER_EXHAUSTED`
- `TRANSPORT_SELF_CHECK_FAILED`
- `WEAK_PASSPHRASE`

The UI must preserve the original cover and message after a failure so the user can adjust the profile or choose a different image.

### 3.7 Capacity Reporting

Expose an API equivalent to:

```ts
interface ProfileCapacity {
  profile: 'ROBUST_Q80' | 'ROBUST_Q85' | 'CAPACITY' | 'ART';
  maxPayloadBytes: number;
  suitable: boolean;
  reason?: string;
}
```

Capacity is image- and profile-dependent for M7.

The UI must show the robust capacity before embedding. If the payload does not fit:

- Do not fall back to LSB.
- Offer a lower-robustness profile only if one exists and the user explicitly selects it.
- Offer the existing capacity profile as a separate, clearly explained choice.
- Preserve the entered message and passphrase.

---

## 4. Cryptographic Hardening

### 4.1 Argon2id

Add a pinned, locally bundled Argon2id WASM implementation.

Initial production parameters:

```text
algorithm: Argon2id
memory:    64 MiB
time:      3 iterations
parallel:  1
salt:      16 random bytes
output:    32 bytes
```

These parameters may be adjusted only after measured desktop and mid-tier mobile benchmarks. Parameter selection must happen before the protocol freezes and must not silently vary by device.

The existing PBKDF2/HKDF/AES-GCM flow remains for VG v2 compatibility.

### 4.2 VG v3 Key Schedule

Recommended construction:

```text
masterKey  = Argon2id(passphrase, salt, approvedParameters)
subkeys    = HKDF-SHA-256(masterKey, salt, "spectre-stego-vg3-keys-v1")

orderKey   = subkeys[0..32)
headerKey  = subkeys[32..64)
payloadKey = subkeys[64..96)
```

Use fresh random AES-GCM nonces stored in the authenticated outer metadata.

Bind the following into AEAD associated data:

- Protocol version.
- KDF parameters.
- Embedding profile.
- Error-correction profile.
- Image dimensions where available.
- Outer salt/nonce metadata.
- Decrypted inner header for payload decryption.

### 4.3 Mandatory Passphrases

All encrypted v3 profiles must reject:

- Empty passphrases.
- Whitespace-only passphrases.
- Common trivial passwords.
- Inputs below the approved local strength threshold.

Provide a one-click generator for a high-entropy passphrase using `crypto.getRandomValues`.

Rename the field from **Masking passphrase** to **Encryption passphrase**.

Passphrase rules must be enforced in both the UI and core cryptographic functions so direct API callers receive the same protection.

### 4.4 No Silent Security Downgrade

The application must never:

- Convert a v3 operation into v2 because M7 failed.
- Retry with a weaker KDF without explicit user action.
- Reduce error correction below the advertised transport profile.
- Treat an unauthenticated legacy decode as equivalent to a v3 decode.
- Display “authenticated” for M6.

---

## 5. Automatic Decode and Recovery

### 5.1 Unified Decode Entry Point

The normal Decode flow requires only:

1. An image.
2. A passphrase for encrypted profiles.

The decoder should automatically determine:

- VG v1, VG v2, or VG v3.
- Robust or spatial placement.
- Error-correction profile.
- Payload type.
- Legacy mode where recoverable.

Expensive passphrase derivation should occur at most once per distinct salt/KDF-parameter set.

### 5.2 Manual Fallback

An advanced manual mode selector may remain for malformed legacy images and diagnostic purposes.

It is a fallback, not the default user burden.

### 5.3 Error Accuracy

Update the recovery guide so it no longer assumes every modified image went through an unsupported operation.

Distinguish:

- Wrong passphrase.
- Unsupported protocol version.
- Unsupported transport damage.
- Recoverable errors corrected by ECC.
- Unrecoverable payload damage.
- Robust self-check failure.
- Weak or empty passphrase.

If error correction recovered symbols, the successful decode metadata may report:

> Recovered after correcting N damaged symbols.

Do not expose this as a warning unless it has diagnostic value to the user.

---

## 6. UI Simplification

The default Inject screen should contain:

1. Cover image.
2. Payload.
3. Encryption passphrase.
4. Profile selector defaulting to **Robust**.
5. Image-specific capacity and transport description.
6. Embed button.

Move everything else into Advanced options.

### Required UI changes

- Remove “RUN ATTACK”; use **Embed encrypted payload**.
- Remove security-sounding descriptions from visual glitch variants.
- Show the precise tested transport guarantee beside each profile.
- Show a clear warning when Capacity mode requires pixel-identical PNG delivery.
- Show a strong-passphrase generator and local strength feedback.
- Indicate when M7 is performing its transport self-check.
- Do not show an export button until M7 verification succeeds.
- Preserve all user input after any error.
- Replace unsupported-channel assumptions with a concise recommendation to use original file attachments.

### Transport wording

Allowed only after passing the relevant gate:

> Tested through JPEG quality 80, 4:2:0 chroma subsampling.

Not allowed without additional evidence:

- “Survives social media.”
- “Undetectable.”
- “Works after resizing.”
- “Military grade.”
- “Invisible to forensic analysis.”
- “Nobody can see the payload.”

---

## 7. Real-Image Corpus

Create a versioned corpus manifest containing source, license, dimensions, content class, and SHA-256 for every fixture.

Minimum coverage:

| Class | Minimum unique images |
|---|---:|
| Ordinary color photographs | 1,000 |
| Low-light/high-ISO photographs | 200 |
| Flat or smooth images | 150 |
| Random-noise images | 100 |
| Screenshots and UI captures | 200 |
| Text, documents, and line art | 150 |
| Already-JPEG-compressed images | 200 |
| Transparent/palette/grayscale inputs | 100 |
| High-detail textures | 200 |
| Small and unusually shaped images | 100 |

Suitable public sources may include BOSSBase, BOWS2, DIV2K, and appropriately licensed photographic datasets.

Synthetic images remain useful for deterministic unit tests, but they no longer constitute the primary evidence for invisibility or steganalysis.

### Corpus slicing

Every result must be reported by:

- Content class.
- Image dimensions.
- Payload size.
- Occupancy rate.
- Transport operation.
- Browser/runtime.
- Encoder/decoder version.

A high aggregate pass rate must not hide systematic failure on flat, noisy, textual, or previously compressed images.

---

## 8. Transport Verification

All transport transformations must use at least one independent codec such as MozJPEG, Pillow, `cjpeg`, or an equivalently independent implementation.

Browser Canvas JPEG output alone is insufficient because its quantization behavior varies.

### Reference test

```ts
for (const cover of realCorpus) {
  for (const payloadBytes of [32, 512, 4096]) {
    const embedded = await embed(cover, {
      profile: 'ROBUST_Q80',
      passphrase: STRONG_TEST_PASSPHRASE,
      payload: deterministicPayload(payloadBytes)
    });

    for (const quality of [95, 90, 85, 80]) {
      const transcoded = await independentJpeg.encode(embedded, {
        quality,
        chromaSubsampling: '420'
      });

      const decoded = await decode(transcoded, {
        passphrase: STRONG_TEST_PASSPHRASE
      });

      expect(decoded.bytes).toEqual(payload);
    }
  }
}
```

### Release-blocking transport matrix

| Test | Minimum accepted cases | Required result |
|---|---:|---:|
| PNG pixel-identical round-trip | 2,000 | 100% exact |
| JPEG Q95 4:2:0 | 1,000 per payload-size cell | 100% exact |
| JPEG Q90 4:2:0 | 1,000 per payload-size cell | 100% exact |
| JPEG Q85 4:2:0 | 1,000 per payload-size cell | 100% exact |
| JPEG Q80 4:2:0 | 1,000 per payload-size cell | 100% exact |
| Two successive Q85 transcodes | 500 | 100% exact |
| Wrong passphrase after Q80 | 500 | Always `AUTH_FAILED`, never plaintext |
| Bit/header/payload corruption | 1,000 | Typed errors only |
| Robust self-check | Every M7 browser E2E case | Must precede export |

Required payload-size cells are 32 B, 512 B, and 4 KiB. If 4 KiB is unavailable on a particular image, the corpus must contain enough larger images to satisfy the minimum accepted-case count independently.

### Stretch tests

These do not block v3 unless advertised:

- JPEG Q75.
- WebP Q80.
- 90% proportional resize.
- 95% center crop.
- Gamma adjustment.
- Mild blur or sharpening.
- Multiple mixed transforms.

Publish their results, but do not silently turn a stretch result into a release claim.

---

## 9. Protocol and Boundary Tests

VG v3 must receive the most extensive suite, not the legacy protocol.

Required:

- 10,000 randomized VG v3 round-trips across accepted covers and payload lengths.
- Exact-capacity and capacity-plus-one tests for every profile.
- All Unicode scripts and arbitrary binary payloads if binary support is added.
- Empty, blank, common, and weak passphrase rejection.
- Salt and nonce uniqueness.
- Header/payload tamper separation.
- Sparse/dense cursor equivalence.
- Coefficient-selection invariance.
- DCT/IDCT known vectors.
- QIM boundary vectors.
- Reed–Solomon correction and erasure limits.
- RGB clipping and extreme-color vectors.
- Deterministic M7 vectors with explicit salt/nonces.
- Independent second-implementation decode vectors.

No mutation of the public test inputs may be used to make a difficult case pass.

---

## 10. Steganalysis and Visual Quality

PSNR and SSIM remain useful but are not evidence of undetectability.

### Required analysis

Run, for every profile and multiple fill rates:

- PoV chi-square on planes 0, 1, and 2.
- RS/SPA-style spatial analysis.
- Rich-model or equivalent higher-order steganalysis where practical.
- Coefficient histogram comparison for M7.
- Negative controls using random noise and naturally high-texture images.
- Positive controls using near-full legacy LSB images.

Report ROC/AUC and confidence intervals at:

```text
1%, 5%, 10%, 25%, 50%, and maximum supported occupancy
```

### Claim rule

Use “statistically difficult to distinguish” only when the measured AUC and confidence interval support it at the stated occupancy.

Otherwise say:

> Visually subtle and robust to the listed transforms; statistical detectability depends on image content and occupancy.

### Visual floor

For the default robust profile on accepted real-photo cases:

- Mean SSIM ≥ 0.98.
- Mean PSNR ≥ 40 dB.
- No recurring visible block, ringing, or contour artifacts in manual review.
- No systematic quality collapse on flat or previously compressed images.

Failure to meet an undetectability aspiration does not block a robust release, but overstating the result does.

---

## 11. Performance and Resource Limits

Measure with production KDF parameters and production codecs.

| Operation | Desktop p95 | Mid-tier mobile p95 |
|---|---:|---:|
| Argon2id derivation | ≤ 1.5 s | ≤ 4 s |
| M7 embed, 1 MP, excluding KDF | ≤ 3 s | ≤ 8 s |
| M7 decode, 1 MP, excluding KDF | ≤ 2 s | ≤ 5 s |
| Export after verification | ≤ 1 s | ≤ 2 s |

Also enforce:

- No unbounded payload allocation.
- No full-corpus test state in the production bundle.
- No worker stall longer than the existing watchdog permits.
- Lazy loading for Argon2id, JPEG self-check, and other large WASM modules.
- A documented memory ceiling appropriate for 40 MP decode inputs.

The old bundle budget may be increased only by a recorded architectural decision. It must not force weaker cryptography or remove transport verification.

---

## 12. Privacy and Supply Chain

### Required

- Remove Google Fonts and other third-party runtime assets.
- Self-host fonts, WASM, workers, and icons.
- Add a restrictive Content Security Policy compatible with the pinned WASM loader.
- Keep `connect-src 'none'` unless a future feature explicitly requires networking.
- Pin every GitHub Action to a commit SHA.
- Keep the dependency lockfile mandatory.
- Produce deterministic release archives and checksums.
- Deploy Pages only after the entire CI matrix passes.
- Publish test summaries and robust-transport results as CI artifacts.

### Release artifacts

Provide:

- Static browser build.
- Offline-capable archive.
- SHA-256 checksums.
- Protocol specification corresponding exactly to the build.
- Corpus and transport-test result summary.
- Changelog identifying every compatibility change.

---

## 13. CI and Test Integrity

### Immediate changes

- Diagnose and fix the current Chromium E2E failure.
- Add coverage thresholds for core modules.
- Replace the small hand-picked mutation set with broader mutation coverage, or stop presenting it as a general core mutation score.
- Run VG v3 randomized tests with replayable seeds and retained failure cases.
- Make real-corpus transport jobs required checks.
- Require several consecutive clean main-branch runs before release to expose flakiness.
- Prevent Pages deployment when any required check fails.

### Anti-self-deception rules

A gate does not count when:

- Encoder and decoder are tested only against each other on a claimed transport.
- Synthetic gradients stand in for the entire image corpus.
- The only scanner used is guaranteed to inspect the wrong plane.
- A lower KDF setting is substituted during the claimed production-security test.
- Test fixtures are modified after seeing failures without recording why.
- Unsuitable covers are silently excluded from acceptance-rate reporting.
- A README statement is treated as evidence of a limitation being closed.

---

## 14. Documentation Requirements

Create `docs/protocol-v3.md` before M7 is considered complete.

It must specify:

- Outer and inner metadata layouts.
- KDF and subkey derivation.
- Nonce generation.
- DCT and color-conversion arithmetic.
- Coefficient eligibility and ordering.
- Quantization and dither rules.
- Error-correction and erasure rules.
- Interleaving.
- Capacity computation.
- Closed-loop retry order.
- Decode and error taxonomy.
- Version negotiation.
- Deterministic test vectors.

Update the threat model to distinguish four separate properties:

1. **Confidentiality:** passphrase protects plaintext.
2. **Integrity:** altered ciphertext fails authentication.
3. **Robustness:** listed transforms preserve recoverability.
4. **Stealth:** measured difficulty of distinguishing cover from stego.

A success in one category must never be used to imply success in another.

---

## 15. Work Breakdown

### Track A — Foundation

- [ ] Fix Chromium E2E and make deployment conditional on full CI.
- [ ] Remove third-party runtime assets and add CSP.
- [ ] Enforce strong passphrases in UI and core.
- [ ] Add exact VG v2 capacity-boundary tests while VG v3 is developed.
- [ ] Create the real-image corpus manifest and slicing infrastructure.
- [ ] Introduce independent JPEG codec test support.

### Track B — VG v3 Cryptography

- [ ] Bundle and benchmark Argon2id.
- [ ] Implement the VG v3 key schedule and outer/inner metadata.
- [ ] Add deterministic crypto vectors.
- [ ] Preserve VG v1/v2 decode compatibility.
- [ ] Implement unified automatic decode.
- [ ] Add weak-passphrase and downgrade tests.

### Track C — M7 Deepwater

- [ ] Publish the draft transform-domain protocol.
- [ ] Implement and verify DCT/IDCT primitives.
- [ ] Implement coefficient selection and QIM/STDM.
- [ ] Implement error correction, interleaving, and erasure confidence.
- [ ] Implement image-specific robust capacity.
- [ ] Implement closed-loop decode and JPEG Q80 self-check.
- [ ] Add typed failure behavior with no LSB fallback.
- [ ] Produce an independent decoder for cross-validation.

### Track D — Adversarial Verification

- [ ] Run the complete JPEG Q95–Q80 matrix.
- [ ] Run repeated-transcode tests.
- [ ] Run all real-image content slices.
- [ ] Run VG v3 randomized and boundary suites.
- [ ] Run plane-specific and richer steganalysis.
- [ ] Benchmark production KDF, embed, decode, and export.
- [ ] Retain machine-readable and human-readable results.

### Track E — Product and Release

- [ ] Simplify the default Inject UI around Robust mode.
- [ ] Move spatial modes into Advanced/Capacity.
- [ ] Correct M6 authentication wording.
- [ ] Update recovery guidance and transport descriptions.
- [ ] Finalize protocol and threat-model documentation.
- [ ] Generate offline archives, checksums, and release notes.
- [ ] Obtain an independent adversarial review of M7 and the VG v3 envelope.
- [ ] Deploy only after all required checks pass.

Track order is deliberate. Do not begin with rebranding or new screenshots.

---

## 16. Release Blockers

v3.0.0 must not ship if any of the following is true:

- M7 still uses spatial LSB replacement as its primary mechanism.
- JPEG Q80 success depends on the project’s own encoder/decoder round-trip only.
- Any required transport cell has an unexplained failure.
- Empty or weak passphrases remain accepted.
- Robust failure silently selects a legacy mode.
- Normal Decode still requires users to guess the protocol/profile.
- The primary stealth evidence remains synthetic.
- Chromium, Firefox, WebKit, or the required corpus jobs are red or flaky.
- Documentation claims exceed the retained test evidence.
- The live site can deploy without the complete release pipeline.
- An independent implementationcannot decode the deterministic VG v3 vectors.

---

## 17. Explicitly Out of Scope for v3

These may be valuable later, but must not dilute the core release:

- Arbitrary crop/resize/rotation survival.
- Batch embedding.
- Cloud storage integrations.
- Accounts or servers.
- Plausible-deniability decoy volumes.
- Large-file payload support.
- Neural steganography.
- Additional visual glitch effects.
- More branding, badges, or screenshots.

If scale/crop synchronization is implemented successfully, it can become M8 with its own independent gates.

---

## 18. Final Definition of Done

v3 is finished only when all of these statements are true:

- [ ] Robust is the default profile.
- [ ] Robust uses a documented transform-domain algorithm, not LSB replacement.
- [ ] Every required real-image JPEG Q80 case decodes exactly.
- [ ] The result is verified again inside the browser before export.
- [ ] Strong passphrases and Argon2id are mandatory for new encrypted embeddings.
- [ ] No silent downgrade exists anywhere in the pipeline.
- [ ] Decode automatically handles VG v1, VG v2, and VG v3.
- [ ] Real-image, negative-control, boundary, and transport suites are all green.
- [ ] Steganalysis results are published without exaggeration.
- [ ] Production performance and memory budgets pass.
- [ ] All runtime assets are local.
- [ ] Independent codec and decoder checks pass.
- [ ] Documentation exactly matches the implementation.
- [ ] CI is repeatedly green, and deployment is gated on it.
- [ ] An independent reviewer has examined the robust algorithm and found no unresolved P0/P1 issue.

The goal is not to make the repository look audited.

The goal is to make the implementation genuinely difficult to break.
