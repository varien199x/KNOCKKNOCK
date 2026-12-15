import {
  ATTACK_MODES,
  MODE_CATALOG,
  StegoError,
  type AttackMode,
  type DecodeResult,
  type PixelBuffer,
  type StegoErrorCode
} from '../core/types.ts';
import { runDecodeAsync } from '../workers/client.ts';
import { exportStegoPng } from './exporter.ts';
import { createArrowRightIcon, createChevronIcon } from './icons.ts';
import { createDropzone, ingestImageFile, type IngestedImage } from './ingest.ts';
import { drawResultToCanvas } from './outputlab/resultview.ts';

export interface DecoderPanelHandle {
  element: HTMLElement;
  syncPrefs(mode: AttackMode, key: string): void;
}

const DIAG_ITEMS: Array<{
  codes: StegoErrorCode[];
  title: string;
  body: string;
}> = [
  {
    codes: ['AUTH_FAILED'],
    title: 'AUTH_FAILED',
    body: "Wrong passphrase, or the image's size or metadata changed in transit. Check the spelling first, then ask for the original file."
  },
  {
    codes: ['WRONG_MODE'],
    title: 'WRONG_MODE',
    body: 'A valid payload exists in a different mode. Go back to auto-detect, or pick the mode the error names.'
  },
  {
    codes: ['PAYLOAD_TAMPERED'],
    title: 'PAYLOAD_TAMPERED',
    body: 'Passphrase and header are fine, but the damage went past what error correction can repair, or the payload was altered.'
  },
  {
    codes: ['MAGIC_MISMATCH'],
    title: 'MAGIC_MISMATCH',
    body: 'No VG v3, v2 or v1 marker found. Wrong file, an M6 art image, or the low bits were destroyed.'
  },
  {
    codes: ['CORRUPT_LENGTH', 'PAYLOAD_TRUNCATED'],
    title: 'CORRUPT_LENGTH · PAYLOAD_TRUNCATED',
    body: 'The image was cropped or resized, or a legacy header is damaged.'
  },
  {
    codes: ['INVALID_UTF8', 'WRONG_KEY'],
    title: 'INVALID_UTF8 · WRONG_KEY',
    body: 'An unauthenticated VG v1 bitstream that does not match this key.'
  }
];

export function createDecoderPanel(
  initialMode: AttackMode,
  initialKey: string,
  onKeyChanged: (key: string) => void
): DecoderPanelHandle {
  const page = document.createElement('div');
  page.className = 'page';

  const pageHead = document.createElement('div');
  pageHead.className = 'page__head';
  const h1 = document.createElement('h1');
  h1.className = 't-h2';
  h1.textContent = 'Read a hidden message';
  const sub = document.createElement('p');
  sub.className = 't-body-lg';
  sub.textContent = 'Decrypted in this tab. The format is detected for you.';
  pageHead.append(h1, sub);

  const workspace = document.createElement('div');
  workspace.className = 'workspace';

  // ==================== LEFT: IMAGE DROPZONE / STAGE ====================
  const colCanvas = document.createElement('section');
  colCanvas.className = 'col-canvas';
  colCanvas.setAttribute('aria-label', 'Image to decode');

  let loadedImage: IngestedImage | null = null;
  let extractedGuest: PixelBuffer | null = null;
  let busy = false;
  let manualOpen = false;
  let lastErrorCode: StegoErrorCode | null = null;

  const dropzone = createDropzone({
    id: 'decode',
    title: 'Drop a stego photo here',
    hint: 'PNG or JPEG (M7 Deepwater). Decoded locally in this tab.',
    ariaLabel: 'Upload stego image to decode',
    showAlphaNote: false,
    onFile: async (file) => {
      dropzone.showError(null);
      clearOutput();
      try {
        const ingested = await ingestImageFile(file, { downsample: false });
        loadedImage = ingested;
        dropzone.showLoaded(ingested);
        syncReady();
      } catch (err) {
        loadedImage = null;
        dropzone.showLoaded(null);
        dropzone.showError(err instanceof Error ? err.message : 'Unable to decode image');
        syncReady();
      }
    }
  });
  colCanvas.appendChild(dropzone.element);

  // ==================== RIGHT: PASSPHRASE + EXTRACT + RESULT / ERROR ====================
  const colSide = document.createElement('section');
  colSide.className = 'col-side';
  colSide.setAttribute('aria-label', 'Passphrase and result');

  const controlsPanel = document.createElement('div');
  controlsPanel.className = 'panel';

  const controlsBody = document.createElement('div');
  controlsBody.className = 'panel__body';

  const keyField = document.createElement('div');
  keyField.className = 'field';

  const keyTop = document.createElement('div');
  keyTop.className = 'field__top';
  const keyLabel = document.createElement('label');
  keyLabel.className = 'field__label';
  keyLabel.htmlFor = 'decode-key-input';
  keyLabel.textContent = 'Passphrase';
  keyTop.appendChild(keyLabel);

  const keyWrap = document.createElement('div');
  keyWrap.className = 'input-wrap';

  const keyInput = document.createElement('input');
  keyInput.type = 'password';
  keyInput.id = 'decode-key-input';
  keyInput.className = 'input';
  keyInput.dataset.testid = 'decode-key-input';
  keyInput.placeholder = 'Passphrase used to embed it';
  keyInput.autocomplete = 'off';
  keyInput.spellcheck = false;
  keyInput.value = initialKey;
  keyInput.addEventListener('input', () => onKeyChanged(keyInput.value));

  const keyActions = document.createElement('div');
  keyActions.className = 'input-wrap__actions';
  const showBtn = document.createElement('button');
  showBtn.type = 'button';
  showBtn.className = 'btn-ghost';
  showBtn.setAttribute('aria-pressed', 'false');
  showBtn.textContent = 'Show';
  showBtn.addEventListener('click', () => {
    const showing = keyInput.type === 'text';
    keyInput.type = showing ? 'password' : 'text';
    showBtn.textContent = showing ? 'Show' : 'Hide';
    showBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
  });
  keyActions.appendChild(showBtn);
  keyWrap.append(keyInput, keyActions);
  keyField.append(keyTop, keyWrap);

  const extractBtn = document.createElement('button');
  extractBtn.type = 'button';
  extractBtn.className = 'btn-primary';
  extractBtn.dataset.testid = 'decode-run-btn';
  extractBtn.disabled = true;
  extractBtn.append(document.createTextNode('Extract payload'), createArrowRightIcon());

  const decodeHint = document.createElement('p');
  decodeHint.className = 'field__help';
  decodeHint.style.marginTop = '-8px';
  decodeHint.textContent = 'Add an image to extract.';
  decodeHint.setAttribute('aria-live', 'polite');

  const rule = document.createElement('hr');
  rule.className = 'rule';

  // Manual Legacy Mode collapsible drawer (replaces <details>, keeps testid hooks!)
  const manualToggle = document.createElement('button');
  manualToggle.type = 'button';
  manualToggle.className = 'btn-ghost btn-ghost--edge';
  manualToggle.style.alignSelf = 'flex-start';
  manualToggle.setAttribute('aria-expanded', 'false');
  manualToggle.dataset.testid = 'decode-advanced-toggle';
  manualToggle.append(document.createTextNode('Manual legacy mode'), createChevronIcon());

  const manualDrawer = document.createElement('div');
  manualDrawer.className = 'drawer hidden';
  manualDrawer.dataset.testid = 'decode-advanced-details';

  const modeField = document.createElement('div');
  modeField.className = 'field';
  const modeLabel = document.createElement('label');
  modeLabel.className = 'field__label';
  modeLabel.htmlFor = 'decode-mode-select';
  modeLabel.textContent = 'Mode override';

  const modeSelect = document.createElement('select');
  modeSelect.id = 'decode-mode-select';
  modeSelect.className = 'select';
  modeSelect.dataset.testid = 'decode-mode-select';

  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = 'Auto-detect (VG v3 → VG v2 → VG v1)';
  autoOpt.selected = true;
  modeSelect.appendChild(autoOpt);

  for (const m of ATTACK_MODES) {
    const meta = MODE_CATALOG[m];
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = `${meta.code} · ${meta.name}`;
    modeSelect.appendChild(opt);
  }

  const modeHelp = document.createElement('p');
  modeHelp.className = 'field__help';
  modeHelp.textContent =
    'Auto-detect handles all encrypted formats. Use manual mode for M6 Art (Double Exposure) or malformed legacy files.';

  modeField.append(modeLabel, modeSelect, modeHelp);
  manualDrawer.appendChild(modeField);

  const setManualOpen = (open: boolean) => {
    manualOpen = open;
    manualToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    manualDrawer.classList.toggle('hidden', !open);
  };
  manualToggle.addEventListener('click', () => setManualOpen(!manualOpen));

  controlsBody.append(keyField, extractBtn, decodeHint, rule, manualToggle, manualDrawer);
  controlsPanel.appendChild(controlsBody);

  // ==================== ERROR CARD (V3 REDESIGN) ====================
  const errorCard = document.createElement('div');
  errorCard.className = 'error-card brackets hidden';
  errorCard.dataset.testid = 'decode-extract-error';
  errorCard.setAttribute('role', 'alert');

  const errorTop = document.createElement('div');
  errorTop.className = 'error-card__top';
  const errorHeading = document.createElement('h2');
  errorHeading.className = 't-h3';
  errorHeading.textContent = "Couldn't unlock this image";
  const errorCodeEl = document.createElement('span');
  errorCodeEl.className = 'error-card__code';
  errorTop.append(errorHeading, errorCodeEl);

  const errorMsgEl = document.createElement('p');
  errorMsgEl.className = 't-body-sm ink-2';

  const errorActions = document.createElement('div');
  errorActions.className = 'error-card__actions';

  const recoveryBtn = document.createElement('button');
  recoveryBtn.type = 'button';
  recoveryBtn.className = 'btn-ghost';
  recoveryBtn.dataset.testid = 'decode-recovery-help-btn';
  recoveryBtn.setAttribute('aria-expanded', 'false');
  recoveryBtn.append(document.createTextNode('Recovery help'), createChevronIcon());

  const tryManualBtn = document.createElement('button');
  tryManualBtn.type = 'button';
  tryManualBtn.className = 'btn-ghost';
  tryManualBtn.textContent = 'Try manual mode';
  tryManualBtn.addEventListener('click', () => {
    setManualOpen(true);
    modeSelect.focus();
  });

  errorActions.append(recoveryBtn, tryManualBtn);
  errorCard.append(errorTop, errorMsgEl, errorActions);

  // ==================== SUCCESS RESULT CARD ====================
  const resultCard = document.createElement('div');
  resultCard.className = 'result hidden';
  resultCard.dataset.testid = 'decode-output';

  const resultTop = document.createElement('div');
  resultTop.className = 'result__top';

  const authBadge = document.createElement('span');
  authBadge.className = 'badge badge--ok';

  const resultMeta = document.createElement('span');
  resultMeta.className = 'filebar__meta';
  resultMeta.dataset.testid = 'decode-meta';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn-ghost hidden';
  copyBtn.style.marginLeft = 'auto';
  copyBtn.dataset.testid = 'decode-copy-btn';
  copyBtn.textContent = 'Copy';

  const saveImgBtn = document.createElement('button');
  saveImgBtn.type = 'button';
  saveImgBtn.className = 'btn-ghost hidden';
  saveImgBtn.style.marginLeft = 'auto';
  saveImgBtn.dataset.testid = 'decode-save-img-btn';
  saveImgBtn.textContent = 'Save PNG';

  resultTop.append(authBadge, resultMeta, copyBtn, saveImgBtn);

  const plaintextEl = document.createElement('div');
  plaintextEl.className = 'result__text hidden';
  plaintextEl.dataset.testid = 'decode-plaintext';

  const buriedStage = document.createElement('div');
  buriedStage.className = 'result__stage hidden';
  const buriedCanvas = document.createElement('canvas');
  buriedCanvas.dataset.testid = 'decode-buried-canvas';
  buriedCanvas.setAttribute('role', 'img');
  buriedCanvas.setAttribute('aria-label', 'Recovered buried image from Double Exposure');
  buriedStage.appendChild(buriedCanvas);

  resultCard.append(resultTop, plaintextEl, buriedStage);

  colSide.append(controlsPanel, errorCard, resultCard);
  workspace.append(colCanvas, colSide);

  // ==================== FULL-WIDTH RECOVERY HELP GRID ====================
  const recoverySection = document.createElement('section');
  recoverySection.className = 'panel hidden';
  recoverySection.dataset.testid = 'decode-recovery-tree';
  recoverySection.setAttribute('aria-label', 'Recovery help');

  const recHead = document.createElement('div');
  recHead.className = 'panel__head';
  const recTitle = document.createElement('h2');
  recTitle.className = 't-body strong';
  recTitle.textContent = 'What each failure means, and what to try';
  const recClose = document.createElement('button');
  recClose.type = 'button';
  recClose.className = 'btn-ghost';
  recClose.textContent = 'Close';
  recHead.append(recTitle, recClose);

  const recBody = document.createElement('div');
  recBody.className = 'panel__body';

  const diagGrid = document.createElement('div');
  diagGrid.className = 'diag';

  const diagCards = DIAG_ITEMS.map((item) => {
    const el = document.createElement('div');
    el.className = 'diag__item';
    const codeSpan = document.createElement('span');
    codeSpan.className = 'diag__code';
    codeSpan.textContent = item.title;
    const p = document.createElement('p');
    p.textContent = item.body;
    el.append(codeSpan, p);
    diagGrid.appendChild(el);
    return { item, el, codeSpan };
  });

  recBody.appendChild(diagGrid);
  recoverySection.append(recHead, recBody);

  const setRecoveryOpen = (open: boolean) => {
    recoveryBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    recoverySection.classList.toggle('hidden', !open);
  };
  recoveryBtn.addEventListener('click', () => {
    setRecoveryOpen(recoverySection.classList.contains('hidden'));
  });
  recClose.addEventListener('click', () => setRecoveryOpen(false));

  page.append(pageHead, workspace, recoverySection);

  copyBtn.addEventListener('click', async () => {
    const text = plaintextEl.textContent ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = 'Copied';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 1500);
    } catch {
      copyBtn.textContent = 'Select text';
    }
  });

  saveImgBtn.addEventListener('click', async () => {
    if (!extractedGuest) return;
    await exportStegoPng(extractedGuest, 'mask');
  });

  function clearOutput(): void {
    errorCard.classList.add('hidden');
    setRecoveryOpen(false);
    resultCard.classList.add('hidden');
    plaintextEl.classList.add('hidden');
    plaintextEl.textContent = '';
    buriedStage.classList.add('hidden');
    copyBtn.classList.add('hidden');
    saveImgBtn.classList.add('hidden');
    extractedGuest = null;
    lastErrorCode = null;
  }

  function syncReady(): void {
    extractBtn.disabled = busy || !loadedImage;
    if (!loadedImage) {
      decodeHint.textContent = 'Add an image to extract.';
      decodeHint.classList.remove('hidden');
    } else if (busy) {
      decodeHint.textContent = 'Running Argon2id / format detection locally...';
      decodeHint.classList.remove('hidden');
    } else {
      decodeHint.textContent = '';
      decodeHint.classList.add('hidden');
    }
  }

  function renderResult(res: DecodeResult): void {
    resultCard.classList.remove('hidden', 'result--unauth', 'result--legacy');
    authBadge.textContent = '';
    const dot = document.createElement('span');

    if (res.kind === 'text') {
      if (res.authenticated) {
        authBadge.className = 'badge badge--ok';
        dot.className = 'dot';
        authBadge.append(dot, document.createTextNode('Authenticated'));
      } else {
        authBadge.className = 'badge badge--open';
        dot.className = 'dot dot--amber';
        authBadge.append(dot, document.createTextNode('Legacy v1'));
        resultCard.classList.add('result--legacy');
      }

      const protoTag = res.authenticated
        ? `VG ${res.protocolVersion} AUTHENTICATED`
        : 'VG v1 LEGACY';
      const modeName = MODE_CATALOG[res.mode].name;
      const parts = [
        `${res.byteLength.toLocaleString('en-US')} B`,
        protoTag,
        modeName
      ];
      if (res.robustProfile) parts.push(res.robustProfile);
      if (res.correctedSymbols && res.correctedSymbols > 0) {
        parts.push(`repaired ${res.correctedSymbols} sym`);
      }
      parts.push(`${res.elapsedMs.toFixed(0)} ms`);
      resultMeta.textContent = parts.join(' · ');

      plaintextEl.textContent = res.text;
      plaintextEl.classList.remove('hidden');
      copyBtn.classList.remove('hidden');
      saveImgBtn.classList.add('hidden');
      buriedStage.classList.add('hidden');
    } else {
      authBadge.className = 'badge badge--open';
      dot.className = 'dot dot--hollow';
      authBadge.append(dot, document.createTextNode('Unauthenticated'));
      resultCard.classList.add('result--unauth');

      resultMeta.textContent =
        `${res.image.width} × ${res.image.height} · M6 Art · UNAUTHENTICATED · ${res.elapsedMs.toFixed(0)} ms`;
      extractedGuest = res.image;
      drawResultToCanvas(buriedCanvas, res.image);
      buriedStage.classList.remove('hidden');
      saveImgBtn.classList.remove('hidden');
      copyBtn.classList.add('hidden');
      plaintextEl.classList.add('hidden');
    }
  }

  function showFailure(err: unknown): void {
    const code: StegoErrorCode = err instanceof StegoError ? err.code : 'MAGIC_MISMATCH';
    const msg = err instanceof Error ? err.message : 'Unable to decode payload';
    lastErrorCode = code;

    errorCodeEl.textContent = code;
    errorMsgEl.textContent =
      `${msg} Your image and passphrase are still here: adjust and extract again.`;
    errorCard.classList.remove('hidden');

    for (const d of diagCards) {
      const isMatch = d.item.codes.includes(code);
      d.el.classList.toggle('is-here', isMatch);
      d.codeSpan.textContent = isMatch ? `${d.item.title} · this one` : d.item.title;
    }
  }

  extractBtn.addEventListener('click', async () => {
    if (!loadedImage || busy) return;
    busy = true;
    clearOutput();
    extractBtn.disabled = true;
    extractBtn.classList.add('is-busy');
    extractBtn.textContent = '';
    const spin = document.createElement('span');
    spin.className = 'spinner';
    spin.setAttribute('aria-hidden', 'true');
    extractBtn.append(spin, document.createTextNode('Extracting...'));
    syncReady();

    try {
      const selected = modeSelect.value as AttackMode | 'auto';
      const result = await runDecodeAsync(loadedImage.buffer, selected, keyInput.value);
      renderResult(result);
    } catch (err) {
      showFailure(err);
    } finally {
      busy = false;
      extractBtn.classList.remove('is-busy');
      extractBtn.textContent = '';
      extractBtn.append(document.createTextNode('Extract payload'), createArrowRightIcon());
      syncReady();
    }
  });

  // Preserve unused initialMode reference cleanly without side effects
  void initialMode;
  void lastErrorCode;
  syncReady();

  return {
    element: page,
    syncPrefs(_mode: AttackMode, key: string): void {
      if (document.activeElement !== keyInput) {
        keyInput.value = key;
      }
    }
  };
}
