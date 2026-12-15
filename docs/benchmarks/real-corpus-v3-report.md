# SPECTRE//STEGO v3 — Real-Image Corpus Transport & Steganalysis Report

**Generated:** 2026-12-15  
**Protocol:** VG v3 / M7 Deepwater (`ROBUST_Q80`, Argon2id `64 MiB, t=3, p=1`, orthogonal DC headroom shift)  
**Corpus Manifest:** [corpus/manifest.json](../../corpus/manifest.json) (`180` unique real/real-derived images, SHA-256 pinned)  
**Machine-Readable Results:** [real-corpus-v3-results.json](real-corpus-v3-results.json)  
**Evaluation Harness:** [scripts/eval-real-corpus.ts](../../scripts/eval-real-corpus.ts)

---

## 1. Corpus Composition & Honest Scope Statement

This evaluation uses **180 genuine non-synthetic images** (zero procedural gradient stand-ins):

| Content Class | Count | Source / Provenance |
| --- | ---: | --- |
| `kodak-film-scan` | 24 | Kodak Lossless True Color Image Suite (`768×512` / `512×768` uncompressed PNG film scans) |
| `div2k-dslr-photo` | 100 | ETH Zurich DIV2K Validation Set `LR_bicubic_X2` (~`1020×678` uncompressed PNG DSLR photographs) |
| `real-pre-jpeg-q90` | 24 | Kodak Lossless photographs pre-compressed through MozJPEG Q90 4:2:0 prior to embedding |
| `real-grayscale` | 20 | DIV2K photographs (`0801–0820`) converted to true sRGB grayscale |
| `real-ui-screenshot` | 6 | Chromium Playwright rendered UI screens (`1024×768`, dark & light themes) |
| `real-text-document` | 6 | Chromium Playwright rendered high-contrast black-on-white typography pages (`1024×768`) |
| **Total** | **180** | **402 payload-size trials × 10 independent-codec checks = 4,020 decode trials** |

> **Scope honesty note:** This 180-image / 402-trial corpus substantially closes the synthetic-only gap on real photographs, pre-compressed JPEGs, grayscale images, UI screenshots, and text documents, but it is **smaller than V3-DEEPWATER §7/§8's full 1,000-photo-per-cell scale target** (notably only `42` images had sufficient block count for the `4096 B` payload cell, and `random-noise` / `transparent` classes are covered separately in the CI suite). No covers were silently excluded; every rejection and failure is reported below.

---

## 2. Independent-Codec Transport Survival (Sliced by Content Class)

All embeds used production **Argon2id (`64 MiB, t=3, p=1`)**. All transport transcodes used independent native `sharp` (**MozJPEG** and **`libjpeg-turbo`** with explicit `4:2:0` chroma subsampling; **libwebp** for the stretch probe).

| Content Class | Trials | Embed OK | Embed Rejected | Mean PSNR (dB) | Mean SSIM | PNG | MozJPEG Q95–Q80 | `libjpeg` Q80 | `2× Q85` | Wrong Key `AUTH_FAILED` | Stretch Q75 | Stretch WebP Q80 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `kodak-film-scan` | 48 | 48 | 0 | 46.08 | 0.9868 | 48/48 | **48/48 (100%)** | 48/48 | **48/48 (100%)** | 48/48 | 48/48 | 16/48 |
| `div2k-dslr-photo` | 223 | 223 | 0 | 48.20 | 0.9864 | 223/223 | **223/223 (100%)** | 223/223 | **223/223 (100%)** | 223/223 | 223/223 | 56/223 |
| `real-pre-jpeg-q90` | 48 | 48 | 0 | 46.65 | 0.9881 | 48/48 | **48/48 (100%)** | 48/48 | **48/48 (100%)** | 48/48 | 48/48 | 11/48 |
| `real-grayscale` | 47 | 47 | 0 | 49.15 | 0.9899 | 47/47 | **47/47 (100%)** | 47/47 | **47/47 (100%)** | 47/47 | 47/47 | 3/47 |
| `real-ui-screenshot` | 18 | 18 | 0 | 39.65 | 0.9124 | 18/18 | **18/18 (100%)** | 18/18 | **18/18 (100%)** | 18/18 | 18/18 | 8/18 |
| `real-text-document` | 18 | 16 | **2** | 33.72 | 0.9274 | 16/16 | **16/16 (100%)** | 16/16 | 15/16 (93.8%) | 16/16 | 16/16 | 16/16 |
| **Overall (All 180)** | **402** | **400** | **2** | **46.91** | **0.9814** | **400/400** | **400/400 (100% of accepted)** | **400/400** | **399/400 (99.75%)** | **400/400** | **400/400** | **110/400 (27.5%)** |

### DIV2K Real-Photo Sub-Slices (Luminance & Contrast)

| Sub-Slice | Trials | Embed OK | Tiers (T0/T1/T2) | Mean PSNR (dB) | Mean SSIM | MozJPEG Q80 | `2× Q85` |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| `div2k-standard-photo` | 103 | 103 | 80 / 19 / 4 | 48.95 | 0.9888 | 103/103 | 103/103 |
| `div2k-low-light` (`meanLuma < 85`) | 48 | 48 | 30 / 12 / 6 | 47.53 | 0.9889 | 48/48 | 48/48 |
| `div2k-smooth-low-contrast` (`meanStd < 45`) | 17 | 17 | 16 / 1 / 0 | 50.26 | 0.9923 | 17/17 | 17/17 |
| `div2k-high-contrast` (`meanStd >= 65`) | 55 | 55 | 30 / 17 / 8 | 46.77 | 0.9782 | 55/55 | 55/55 |

### Payload Size Cells

| Payload Size | Trials | Embed OK | Tiers (T0/T1/T2) | Mean PSNR (dB) | Mean SSIM | MozJPEG Q80 | `2× Q85` |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| `32 B` | 180 | 180 | 147 / 22 / 11 | 51.66 | 0.9971 | 180/180 | 179/180 |
| `512 B` | 180 | 179 | 102 / 53 / 24 | 44.82 | 0.9860 | 179/179 | 179/179 |
| `4096 B` | 42 | 41 | 16 / 8 / 17 | 35.20 | 0.8924 | 41/41 | 41/41 |

### Complete Failure Accounting (3 of 402 Trials — Zero Silent Exclusions)

All 3 failures occurred on a single extreme cover image (`real-text-document/doc_paper_twocol.png`, a dense `#000000` serif two-column text render on pure `#ffffff` background where individual 8×8 blocks span `[0, 255]` simultaneously, leaving zero DC headroom):

1. `doc_paper_twocol.png` (`512 B`): Rejected before export with `TRANSPORT_SELF_CHECK_FAILED` (no silent LSB fallback).
2. `doc_paper_twocol.png` (`4096 B`): Rejected before export with `TRANSPORT_SELF_CHECK_FAILED` (no silent LSB fallback).
3. `doc_paper_twocol.png` (`32 B`, Tier 2, `39.39 dB`): Survived PNG, MozJPEG Q95/Q90/Q85/Q80 (`24` RS symbols corrected), `libjpeg-turbo` Q80, and stretch Q75/WebP Q80; failed `2× Q85` with `PAYLOAD_TAMPERED`.

**Ablation note (orthogonal DC headroom shift):** Before adding per-block orthogonal DC headroom shifting to `writeBytesToDctBlocks`, the exact same 180-image run had `15` closed-loop embed rejections (`1` DIV2K photo + `14` pure-white UI/document trials) plus `1` `2× Q85` failure on `kodim20.png` (blown-out white sky). Adding orthogonal DC headroom shifting eliminated `13/15` rejections and brought **all 168 real photographs/pre-JPEG/grayscale covers + 6 UI screenshots (`384/384` trials) to 100.0% survival across every required transport**.

---

## 3. Honest Steganalysis on Real Photographs (124 Kodak + DIV2K Photos)

All AUCs include 500-resample 95% bootstrap confidence intervals (`[ciLow, ciHigh]`).

### M7 Deepwater (`ROBUST_Q80`) across 124 Real Uncompressed Photographs

| Payload Size | `n` (stego) | M7 Multi-Delta DCT Periodicity (`delta ∈ {16,24,40}`) | Plane-0 PoV Chi-Square | Spatial RS Asymmetry |
| --- | ---: | --- | --- | --- |
| `32 B` | 124 | `0.493 [0.427, 0.569]` | `0.512 [0.464, 0.552]` | `0.505 [0.432, 0.579]` |
| `512 B` | 124 | `0.625 [0.554, 0.698]` | `0.514 [0.466, 0.555]` | `0.465 [0.395, 0.537]` |
| `4096 B` | 23 | **`0.998 [0.993, 1.000]`** | `0.537 [0.454, 0.626]` | `0.399 [0.298, 0.511]` |

### Spatial Capacity Profiles (`M1 Ghost Byte` & `M4 Spectral Fringe`, VG v2) across 40 Real Photographs

| Occupancy | M1 Ghost Plane-0 PoV | M1 Ghost Spatial RS | M4 Fringe Plane-0 PoV | M4 Fringe Plane-2 PoV |
| ---: | --- | --- | --- | --- |
| `1%` | `0.502 [0.430, 0.576]` | `0.427 [0.307, 0.554]` | `0.502 [0.430, 0.576]` | `0.509 [0.381, 0.639]` |
| `5%` | `0.502 [0.430, 0.576]` | `0.770 [0.661, 0.882]` | `0.502 [0.429, 0.576]` | `0.536 [0.403, 0.664]` |
| `10%` | `0.502 [0.430, 0.576]` | **`0.962 [0.918, 0.994]`** | `0.502 [0.430, 0.576]` | `0.568 [0.429, 0.691]` |
| `25%` | `0.505 [0.435, 0.578]` | **`0.999 [0.995, 1.000]`** | `0.502 [0.430, 0.576]` | `0.679 [0.554, 0.789]` |
| `50%` | `0.553 [0.472, 0.629]` | **`1.000 [1.000, 1.000]`** | `0.502 [0.430, 0.576]` | **`0.862 [0.774, 0.931]`** |

### Interpretation (Following V3-DEEPWATER §10 Claim Rule)
- **M7 Deepwater** shows near-chance separation to these three hand-crafted detectors at `32 B` (`AUC = 0.493`), measurable DCT periodicity at `512 B` (`AUC = 0.625`), and near-certain detectability at `4096 B` (`AUC = 0.998`). Rich-model / CNN steganalyzers (e.g., SRNet/J-SRM) were not run and may detect lower occupancies.
- **M1 Ghost Byte** is detected reliably by spatial RS analysis starting at `5%–10%` occupancy (`AUC = 0.770 → 0.962`) even where Plane-0 PoV remains near chance on real camera grain.
- **M4 Spectral Fringe** leaves Plane-0 PoV untouched (`0.502`), but Plane-2 PoV rises steadily from `0.536` (`5%`) to `0.862` (`50%`).
- **Authorized summary claim:** *Visually subtle and robust to independent JPEG Q80 4:2:0 on real photographs; statistical detectability depends strongly on image content and occupancy, and WebP lossy transcoding is not supported (`27.5%`).*
