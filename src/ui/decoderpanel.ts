import {
  ATTACK_MODES,
  MODE_CATALOG,
  StegoError,
  type AttackMode,
  type PixelBuffer,
  type StegoErrorCode
} from '../core/types.ts';
import { STRINGS } from '../strings.ts';
import { runDecodeAsync } from '../workers/client.ts';
import { exportStegoPng } from './exporter.ts';
import { createDropzone, ingestImageFile, type IngestedImage } from './ingest.ts';

export interface DecoderPanelHandle {
  element: HTMLElement;
  syncPrefs(mode: AttackMode, key: string): void;
}

export function createDecoderPanel(
  initialMode: AttackMode,
  initialKey: string,
  onKeyChange: (key: string) => void
): DecoderPanelHandle {
  const wrapper = document.createElement('div');
  wrapper.className = 'workspace-stack';

  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.setAttribute('aria-labelledby', 'decode-heading');

  const header = document.createElement('div');
  header.className = 'panel-header';

  const title = document.createElement('h2');
  title.id = 'decode-heading';
  title.className = 'panel-title';
  title.textContent = STRINGS.decode.heading;

  header.appendChild(title);

  let loadedStego: IngestedImage | null = null;
  let selectedMode: AttackMode = initialMode;
  let busy = false;
  let recoveredImage: PixelBuffer | null = null;

  const dropzone = createDropzone({
    id: 'decode',
    title: STRINGS.ingest.decodeDropTitle,
    hint: STRINGS.ingest.decodeDropHint,
    ariaLabel: 'Upload stego image to decode',
    onFile: async (file) => {
      dropzone.showError(null);
      clearOutput();
      try {
        // CRITICAL: Never downsample stego PNG on decode — preserve exact pixels!
        const ingested = await ingestImageFile(file, { downsample: false });
        loadedStego = ingested;
        dropzone.showLoaded(ingested);
        syncRunState();
      } catch (err) {
        loadedStego = null;
        dropzone.showLoaded(null);
        dropzone.showError(err instanceof Error ? err.message : STRINGS.ingest.errDecodeFailed);
        syncRunState();
      }
    }
  });

  // Mode dropdown
  const modeField = document.createElement('div');
  modeField.className = 'field';
  const modeLabel = document.createElement('label');
  modeLabel.className = 'field-label';
  modeLabel.htmlFor = 'decode-mode-select';
  modeLabel.textContent = STRINGS.decode.modeLabel;

  const modeSelect = document.createElement('select');
  modeSelect.id = 'decode-mode-select';
  modeSelect.className = 'select-input';
  modeSelect.dataset.testid = 'decode-mode-select';

  for (const m of ATTACK_MODES) {
    const meta = MODE_CATALOG[m];
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = `${meta.code} · ${meta.name} (${typeof meta.bitPlane === 'number' ? `bit ${meta.bitPlane}` : meta.bitPlane})`;
    if (m === initialMode) opt.selected = true;
    modeSelect.appendChild(opt);
  }

  modeSelect.addEventListener('change', () => {
    selectedMode = modeSelect.value as AttackMode;
    syncKeyVisibility();
  });
  modeField.append(modeLabel, modeSelect);

  // Key field
  const keyField = document.createElement('div');
  keyField.className = 'field';
  const keyLabel = document.createElement('label');
  keyLabel.className = 'field-label';
  keyLabel.htmlFor = 'decode-key-input';
  keyLabel.textContent = STRINGS.decode.keyLabel;

  const keyInput = document.createElement('input');
  keyInput.type = 'text';
  keyInput.id = 'decode-key-input';
  keyInput.className = 'text-input';
  keyInput.dataset.testid = 'decode-key-input';
  keyInput.placeholder = STRINGS.decode.keyPlaceholder;
  keyInput.autocomplete = 'off';
  keyInput.spellcheck = false;
  keyInput.value = initialKey;
  keyInput.addEventListener('input', () => onKeyChange(keyInput.value));
  keyField.append(keyLabel, keyInput);

  // Extract CTA
  const actionBar = document.createElement('div');
  actionBar.className = 'action-bar';

  const extractBtn = document.createElement('button');
  extractBtn.type = 'button';
  extractBtn.className = 'primary-btn';
  extractBtn.dataset.testid = 'decode-run-btn';
  extractBtn.disabled = true;
  extractBtn.textContent = STRINGS.decode.extractCta;

  const decodeStatus = document.createElement('span');
  decodeStatus.className = 'panel-meta';
  decodeStatus.setAttribute('aria-live', 'polite');

  actionBar.append(extractBtn, decodeStatus);

  // Error area (AC-08.4) + Recovery Help diagnostic tree (AC-FM01.2)
  const errorRow = document.createElement('div');
  errorRow.className = 'hidden';
  errorRow.style.display = 'flex';
  errorRow.style.flexDirection = 'column';
  errorRow.style.gap = '0.55rem';

  const errorBox = document.createElement('div');
  errorBox.className = 'inline-error hidden';
  errorBox.setAttribute('role', 'alert');
  errorBox.dataset.testid = 'decode-extract-error';

  const recoveryToggleBtn = document.createElement('button');
  recoveryToggleBtn.type = 'button';
  recoveryToggleBtn.className = 'secondary-btn hidden';
  recoveryToggleBtn.style.alignSelf = 'flex-start';
  recoveryToggleBtn.dataset.testid = 'decode-recovery-help-btn';
  recoveryToggleBtn.textContent = STRINGS.decode.recoveryHelpCta;

  const recoveryPanel = document.createElement('div');
  recoveryPanel.className = 'recovery-panel hidden';
  recoveryPanel.dataset.testid = 'decode-recovery-tree';

  const recoveryDiagnosis = document.createElement('div');
  recoveryDiagnosis.className = 'recovery-diagnosis';
  recoveryDiagnosis.dataset.testid = 'decode-recovery-diagnosis';

  const recoveryTreePre = document.createElement('pre');
  recoveryTreePre.className = 'code-block';
  recoveryTreePre.textContent = [
    'FAILURE DIAGNOSTIC TREE ("My payload did not survive"):',
    '├─ WRONG_MODE (valid VG v2/v1 header found in a sibling mode)',
    '│    -> Switch Attack Mode dropdown to the detected mode. Payload INTACT.',
    '├─ PAYLOAD_TAMPERED (VG v2 header authenticated, payload GCM tag failed)',
    '│    -> Right passphrase & mode, but pixels inside payload were modified in transit.',
    '├─ AUTH_FAILED (VG v2) or MAGIC_MISMATCH (VG v1)',
    '│    ├─ Passed through chat/social/screenshot/resize/grain pipeline?',
    '│    │    -> YES: Re-encoding/transcode destroyed bit plane. Re-embed & attach as FILE.',
    '│    └─ NO transfer hops -> Wrong passphrase or wrong mode. Retry passphrase candidates.',
    '├─ CORRUPT_LENGTH / PAYLOAD_TRUNCATED',
    '│    -> Header partially survived; crop, resize, or post-embed grain damaged payload.',
    '└─ INVALID_UTF8 / WRONG_KEY (VG v1 legacy)',
    '     -> Unauthenticated VG v1 bitstream corrupted or wrong key.',
    '',
    STRINGS.delivery.ruleLine,
    STRINGS.delivery.pipelineLine
  ].join('\n');

  recoveryPanel.append(recoveryDiagnosis, recoveryTreePre);
  errorRow.append(errorBox, recoveryToggleBtn, recoveryPanel);

  function describeFailureBranch(code: StegoErrorCode | null): string {
    switch (code) {
      case 'WRONG_MODE':
        return 'DIAGNOSIS [WRONG_MODE]: Payload is INTACT — select the detected mode in the Attack Mode dropdown and extract again.';
      case 'PAYLOAD_TAMPERED':
        return 'DIAGNOSIS [PAYLOAD_TAMPERED]: Passphrase and mode are CORRECT, but pixel bits inside the payload were altered in transit (tampering, filter, or partial corruption).';
      case 'AUTH_FAILED':
      case 'MAGIC_MISMATCH':
        return 'DIAGNOSIS [AUTH_FAILED / MAGIC_MISMATCH]: First double-check passphrase spelling and Attack Mode. If the file passed through any chat preview, screenshot, social upload, resize, or post-embed grain, transport transcoding destroyed the bit plane.';
      case 'CORRUPT_LENGTH':
      case 'PAYLOAD_TRUNCATED':
        return 'DIAGNOSIS [CORRUPT_LENGTH / PAYLOAD_TRUNCATED]: The image was cropped, resized, or edited after embedding. Re-embed on the final frame and share as a lossless PNG file attachment.';
      case 'INVALID_UTF8':
      case 'WRONG_KEY':
        return 'DIAGNOSIS [INVALID_UTF8 / WRONG_KEY]: Unauthenticated VG v1 payload failed UTF-8 validation — retry passphrase or check for bit corruption.';
      default:
        return 'DIAGNOSIS: Verify the image is the original unmodified lossless PNG exported directly from SPECTRE//STEGO.';
    }
  }

  recoveryToggleBtn.addEventListener('click', () => {
    const isHidden = recoveryPanel.classList.toggle('hidden');
    recoveryToggleBtn.textContent = isHidden
      ? STRINGS.decode.recoveryHelpCta
      : STRINGS.decode.recoveryHelpCloseCta;
  });

  // Output box
  const outputBox = document.createElement('div');
  outputBox.className = 'decode-output-box hidden';
  outputBox.dataset.testid = 'decode-output';

  const outputMetaRow = document.createElement('div');
  outputMetaRow.className = 'action-bar';

  const outputMeta = document.createElement('span');
  outputMeta.className = 'panel-meta';
  outputMeta.dataset.testid = 'decode-meta';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'secondary-btn hidden';
  copyBtn.dataset.testid = 'decode-copy-btn';
  copyBtn.textContent = STRINGS.decode.copyCta;

  const saveImgBtn = document.createElement('button');
  saveImgBtn.type = 'button';
  saveImgBtn.className = 'secondary-btn hidden';
  saveImgBtn.dataset.testid = 'decode-save-img-btn';
  saveImgBtn.textContent = STRINGS.decode.downloadBuriedCta;

  outputMetaRow.append(outputMeta, copyBtn, saveImgBtn);

  // Strictly textContent — never innerHTML (XSS mitigation §9)
  const plaintextPre = document.createElement('pre');
  plaintextPre.className = 'decode-plaintext hidden';
  plaintextPre.dataset.testid = 'decode-plaintext';

  const buriedStage = document.createElement('div');
  buriedStage.className = 'lab-stage hidden';
  const buriedCanvas = document.createElement('canvas');
  buriedCanvas.className = 'lab-canvas';
  buriedCanvas.dataset.testid = 'decode-buried-canvas';
  buriedCanvas.setAttribute('role', 'img');
  buriedCanvas.setAttribute('aria-label', 'Recovered Double Exposure hidden image');
  buriedStage.appendChild(buriedCanvas);

  outputBox.append(outputMetaRow, plaintextPre, buriedStage);

  let lastRecoveredText = '';

  copyBtn.addEventListener('click', async () => {
    if (!lastRecoveredText) return;
    try {
      await navigator.clipboard.writeText(lastRecoveredText);
      copyBtn.textContent = STRINGS.decode.copiedCta;
      setTimeout(() => {
        copyBtn.textContent = STRINGS.decode.copyCta;
      }, 1400);
    } catch {
      // Fallback copy unavailable in restricted context
    }
  });

  saveImgBtn.addEventListener('click', async () => {
    if (!recoveredImage) return;
    await exportStegoPng(recoveredImage, 'mask');
  });

  function clearOutput(): void {
    errorRow.classList.add('hidden');
    errorBox.textContent = '';
    errorBox.classList.add('hidden');
    recoveryToggleBtn.classList.add('hidden');
    recoveryToggleBtn.textContent = STRINGS.decode.recoveryHelpCta;
    recoveryPanel.classList.add('hidden');
    recoveryDiagnosis.textContent = '';
    outputBox.classList.add('hidden');
    outputBox.classList.remove('flash-success');
    plaintextPre.textContent = '';
    plaintextPre.classList.add('hidden');
    buriedStage.classList.add('hidden');
    copyBtn.classList.add('hidden');
    saveImgBtn.classList.add('hidden');
    recoveredImage = null;
    lastRecoveredText = '';
    decodeStatus.textContent = '';
  }

  function syncKeyVisibility(): void {
    keyField.classList.toggle('hidden', selectedMode === 'mask');
  }

  function syncRunState(): void {
    extractBtn.disabled = busy || !loadedStego;
  }

  function flashSuccess(): void {
    outputBox.classList.add('flash-success');
    setTimeout(() => outputBox.classList.remove('flash-success'), 400);
  }

  extractBtn.addEventListener('click', async () => {
    if (!loadedStego || busy) return;
    clearOutput();
    busy = true;
    syncRunState();
    extractBtn.textContent = STRINGS.decode.extractingCta;

    try {
      const res = await runDecodeAsync(loadedStego.buffer, selectedMode, keyInput.value);
      outputBox.classList.remove('hidden');

      if (res.kind === 'text') {
        lastRecoveredText = res.text;
        const authBadge = res.authenticated
          ? 'VG v2 AUTHENTICATED (AES-256-GCM)'
          : 'VG v1 LEGACY (UNAUTHENTICATED)';
        outputMeta.textContent = `RECOVERED ${res.byteLength.toLocaleString('en-US')} B · ${MODE_CATALOG[res.mode].name} · ${authBadge} · ${res.elapsedMs.toFixed(1)} ms`;
        plaintextPre.textContent = res.text;
        plaintextPre.classList.remove('hidden');
        copyBtn.classList.remove('hidden');
        decodeStatus.textContent = `Extracted ${res.byteLength} bytes (${authBadge}).`;
      } else {
        recoveredImage = res.image;
        outputMeta.textContent = `RECOVERED BURIED IMAGE ${res.image.width}×${res.image.height} (LEVELS STRETCHED 0–192 → 0–255) IN ${res.elapsedMs.toFixed(1)} ms`;
        buriedCanvas.width = res.image.width;
        buriedCanvas.height = res.image.height;
        const ctx = buriedCanvas.getContext('2d', { colorSpace: 'srgb' });
        if (ctx) {
          ctx.putImageData(
            new ImageData(
              new Uint8ClampedArray(res.image.data),
              res.image.width,
              res.image.height,
              { colorSpace: 'srgb' }
            ),
            0,
            0
          );
        }
        buriedCanvas.setAttribute(
          'aria-label',
          `Recovered buried image (${res.image.width} by ${res.image.height} pixels)`
        );
        buriedStage.classList.remove('hidden');
        saveImgBtn.classList.remove('hidden');
        decodeStatus.textContent = 'Buried image extracted.';
      }
      flashSuccess();
    } catch (err) {
      const code: StegoErrorCode | null = err instanceof StegoError ? err.code : null;
      errorBox.textContent =
        err instanceof Error ? err.message : STRINGS.decode.errCorruptLength;
      errorRow.classList.remove('hidden');
      errorBox.classList.remove('hidden');
      recoveryDiagnosis.textContent = describeFailureBranch(code);
      recoveryToggleBtn.classList.remove('hidden');
      decodeStatus.textContent = 'Extraction failed.';
    } finally {
      busy = false;
      extractBtn.textContent = STRINGS.decode.extractCta;
      syncRunState();
    }
  });

  syncKeyVisibility();
  panel.append(header, dropzone.element, modeField, keyField, actionBar, errorRow, outputBox);
  wrapper.appendChild(panel);

  return {
    element: wrapper,
    syncPrefs(mode: AttackMode, key: string): void {
      selectedMode = mode;
      modeSelect.value = mode;
      if (keyInput.value !== key) {
        keyInput.value = key;
      }
      syncKeyVisibility();
    }
  };
}
