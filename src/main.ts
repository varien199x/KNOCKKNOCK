import './styles/main.css';

import { computeWireBitsForMessage } from './core/codec/header.ts';
import { computeTextCapacityBytes } from './core/embed/index.ts';
import { MODE_CATALOG, type AttackMode, type ProtocolVersion } from './core/types.ts';
import { loadPrefs, savePrefs, type PersistedPrefs } from './state/store.ts';
import { STRINGS } from './strings.ts';
import { createDecoderPanel } from './ui/decoderpanel.ts';
import { createDeliveryRulesCard } from './ui/deliveryrules.ts';
import { createDropzone, ingestImageFile, type IngestedImage } from './ui/ingest.ts';
import { createFieldManualPanel } from './ui/manual.ts';
import { createModeSelector } from './ui/modeselector.ts';
import { createOutputLab } from './ui/outputlab/index.ts';
import { createStrengthSlider } from './ui/strengthslider.ts';
import { applyTheme, toggleTheme } from './ui/theme.ts';
import { runEmbedAsync } from './workers/client.ts';

type TopTab = 'inject' | 'decode' | 'manual';

function mountApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  // Prevent browser navigating away on accidental file drop outside dropzones (AC-01.5)
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  const prefs: PersistedPrefs = loadPrefs();
  applyTheme(prefs.theme);

  let activeTopTab: TopTab = 'inject';
  let coverImage: IngestedImage | null = null;
  let guestImage: IngestedImage | null = null;
  let embedBusy = false;

  const shell = document.createElement('div');
  shell.className = 'shell';

  // ==================== HEADER ====================
  const header = document.createElement('header');
  header.className = 'topbar';

  const brandGroup = document.createElement('div');
  brandGroup.className = 'brand-group';

  const brandRow = document.createElement('div');
  brandRow.className = 'brand-row';

  const h1 = document.createElement('h1');
  h1.className = 'brand-title';
  h1.append(
    document.createTextNode('SPECTRE'),
    (() => {
      const s = document.createElement('span');
      s.className = 'brand-slash';
      s.textContent = '//';
      return s;
    })(),
    document.createTextNode('STEGO')
  );

  const verChip = document.createElement('span');
  verChip.className = 'version-chip';
  verChip.textContent = STRINGS.app.version;

  brandRow.append(h1, verChip);

  const tagline = document.createElement('p');
  tagline.className = 'brand-tagline';
  tagline.textContent = STRINGS.app.tagline;

  brandGroup.append(brandRow, tagline);

  const topControls = document.createElement('div');
  topControls.className = 'topbar-controls';

  const navTabs = document.createElement('nav');
  navTabs.className = 'nav-tabs';
  navTabs.setAttribute('role', 'tablist');
  navTabs.setAttribute('aria-label', 'Primary workspaces');

  const topTabBtns = new Map<TopTab, HTMLButtonElement>();
  const topTabDefs: Array<{ id: TopTab; label: string }> = [
    { id: 'inject', label: STRINGS.app.tabs.inject },
    { id: 'decode', label: STRINGS.app.tabs.decode },
    { id: 'manual', label: STRINGS.app.tabs.manual }
  ];

  for (const def of topTabDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-tab';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', def.id === activeTopTab ? 'true' : 'false');
    btn.dataset.testid = `top-tab-${def.id}`;
    btn.textContent = def.label;
    btn.addEventListener('click', () => setTopTab(def.id));
    navTabs.appendChild(btn);
    topTabBtns.set(def.id, btn);
  }

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'icon-btn';
  themeBtn.dataset.testid = 'theme-toggle-btn';
  themeBtn.textContent = prefs.theme === 'dark' ? 'LIGHT MODE' : 'DARK MODE';
  themeBtn.addEventListener('click', () => {
    prefs.theme = toggleTheme(prefs.theme);
    themeBtn.textContent = prefs.theme === 'dark' ? 'LIGHT MODE' : 'DARK MODE';
    savePrefs(prefs);
  });

  topControls.append(navTabs, themeBtn);
  header.append(brandGroup, topControls);

  // ==================== MAIN ====================
  const main = document.createElement('main');

  // --- INJECT WORKSPACE ---
  const injectView = document.createElement('div');
  injectView.className = 'workspace-stack';
  injectView.dataset.testid = 'inject-workspace';

  // 01 / Cover Carrier
  const coverPanel = document.createElement('section');
  coverPanel.className = 'panel';
  coverPanel.setAttribute('aria-labelledby', 'cover-heading');

  const coverHeader = document.createElement('div');
  coverHeader.className = 'panel-header';
  const coverH2 = document.createElement('h2');
  coverH2.id = 'cover-heading';
  coverH2.className = 'panel-title';
  coverH2.textContent = STRINGS.ingest.coverHeading;
  const coverMeta = document.createElement('span');
  coverMeta.className = 'panel-meta';
  coverMeta.dataset.testid = 'cover-capacity-meta';
  coverMeta.textContent = 'NO COVER LOADED';
  coverHeader.append(coverH2, coverMeta);

  const coverDropzone = createDropzone({
    id: 'cover',
    title: STRINGS.ingest.coverDropTitle,
    hint: STRINGS.ingest.coverDropHint,
    ariaLabel: 'Upload cover image',
    onFile: async (file) => {
      coverDropzone.showError(null);
      try {
        const ingested = await ingestImageFile(file, { downsample: true });
        coverImage = ingested;
        coverDropzone.showLoaded(ingested);
        outputLab.reset();
        syncInjectState();
      } catch (err) {
        coverImage = null;
        coverDropzone.showLoaded(null);
        coverMeta.textContent = 'NO COVER LOADED';
        coverDropzone.showError(
          err instanceof Error ? err.message : STRINGS.ingest.errDecodeFailed
        );
        syncInjectState();
      }
    }
  });

  const firstRunDeliveryCard = createDeliveryRulesCard('first-run-delivery-rules');
  coverPanel.append(coverHeader, coverDropzone.element, firstRunDeliveryCard);

  // 02 / Attack Style
  const stylePanel = document.createElement('section');
  stylePanel.className = 'panel';
  stylePanel.setAttribute('aria-labelledby', 'style-heading');

  const styleHeader = document.createElement('div');
  styleHeader.className = 'panel-header';
  const styleH2 = document.createElement('h2');
  styleH2.id = 'style-heading';
  styleH2.className = 'panel-title';
  styleH2.textContent = STRINGS.inject.styleHeading;
  const styleMeta = document.createElement('span');
  styleMeta.className = 'panel-meta';
  styleMeta.dataset.testid = 'active-mode-threat';
  styleHeader.append(styleH2, styleMeta);

  const modeSelector = createModeSelector(prefs.mode, (nextMode: AttackMode) => {
    prefs.mode = nextMode;
    savePrefs(prefs);
    modeSelector.setActive(nextMode);
    decoderPanel.syncPrefs(prefs.mode, prefs.key);
    if (!coverImage && (nextMode === 'storm' || nextMode === 'glitch')) {
      coverDropzone.pulse();
    }
    syncInjectState();
  });

  const modeExtras = document.createElement('div');
  modeExtras.className = 'mode-extras';

  const strengthSlider = createStrengthSlider((val) => {
    prefs.sliders[prefs.mode] = val;
    savePrefs(prefs);
  });

  // Guest Dropzone for M6 Double Exposure
  const guestWrap = document.createElement('div');
  guestWrap.className = 'field hidden';
  guestWrap.dataset.testid = 'guest-dropzone-wrap';

  const guestTitle = document.createElement('span');
  guestTitle.className = 'field-label';
  guestTitle.textContent = STRINGS.ingest.guestHeading;

  const guestDropzone = createDropzone({
    id: 'guest',
    title: STRINGS.ingest.guestDropTitle,
    hint: STRINGS.ingest.guestDropHint,
    ariaLabel: 'Upload hidden guest image for Double Exposure',
    onFile: async (file) => {
      guestDropzone.showError(null);
      try {
        const ingested = await ingestImageFile(file, { downsample: true });
        guestImage = ingested;
        guestDropzone.showLoaded(ingested);
        syncInjectState();
      } catch (err) {
        guestImage = null;
        guestDropzone.showLoaded(null);
        guestDropzone.showError(
          err instanceof Error ? err.message : STRINGS.ingest.errDecodeFailed
        );
        syncInjectState();
      }
    }
  });
  guestWrap.append(guestTitle, guestDropzone.element);

  modeExtras.append(strengthSlider.element, guestWrap);
  stylePanel.append(styleHeader, modeSelector.element, modeExtras);

  // 03 / Payload & Key
  const payloadPanel = document.createElement('section');
  payloadPanel.className = 'panel';
  payloadPanel.setAttribute('aria-labelledby', 'payload-heading');

  const payloadHeader = document.createElement('div');
  payloadHeader.className = 'panel-header';
  const payloadH2 = document.createElement('h2');
  payloadH2.id = 'payload-heading';
  payloadH2.className = 'panel-title';
  payloadH2.textContent = STRINGS.inject.payloadHeading;

  const protoSelectWrap = document.createElement('div');
  protoSelectWrap.style.display = 'inline-flex';
  protoSelectWrap.style.alignItems = 'center';
  protoSelectWrap.style.gap = '0.45rem';
  const protoLabel = document.createElement('label');
  protoLabel.htmlFor = 'protocol-version-select';
  protoLabel.className = 'panel-meta';
  protoLabel.textContent = STRINGS.inject.protocolLabel;
  const protoSelect = document.createElement('select');
  protoSelect.id = 'protocol-version-select';
  protoSelect.className = 'select-input';
  protoSelect.style.width = 'auto';
  protoSelect.style.padding = '0.28rem 0.5rem';
  protoSelect.style.fontSize = '0.74rem';
  protoSelect.dataset.testid = 'protocol-version-select';

  const optV2 = document.createElement('option');
  optV2.value = 'v2';
  optV2.textContent = 'VG v2 · AES-256-GCM + PBKDF2 600k';
  const optV1 = document.createElement('option');
  optV1.value = 'v1';
  optV1.textContent = 'VG v1 · Legacy (Unauthenticated)';
  protoSelect.append(optV2, optV1);
  protoSelect.value = prefs.protocolVersion;
  protoSelect.addEventListener('change', () => {
    prefs.protocolVersion = protoSelect.value as ProtocolVersion;
    savePrefs(prefs);
    syncInjectState();
  });
  protoSelectWrap.append(protoLabel, protoSelect);
  payloadHeader.append(payloadH2, protoSelectWrap);

  const msgField = document.createElement('div');
  msgField.className = 'field';
  msgField.dataset.testid = 'message-field';

  const msgLabelRow = document.createElement('div');
  msgLabelRow.className = 'field-label-row';
  const msgLabel = document.createElement('label');
  msgLabel.className = 'field-label';
  msgLabel.htmlFor = 'payload-message-input';
  msgLabel.textContent = STRINGS.inject.messageLabel;
  const msgMeter = document.createElement('span');
  msgMeter.className = 'field-meter';
  msgMeter.dataset.testid = 'capacity-meter';
  msgMeter.textContent = '0 B';
  msgLabelRow.append(msgLabel, msgMeter);

  const msgTextarea = document.createElement('textarea');
  msgTextarea.id = 'payload-message-input';
  msgTextarea.className = 'textarea';
  msgTextarea.dataset.testid = 'payload-message-input';
  msgTextarea.placeholder = STRINGS.inject.messagePlaceholder;
  msgTextarea.addEventListener('input', () => syncInjectState());

  msgField.append(msgLabelRow, msgTextarea);

  const maskModeNote = document.createElement('div');
  maskModeNote.className = 'inline-notice hidden';
  maskModeNote.dataset.testid = 'mask-mode-note';
  maskModeNote.textContent = STRINGS.inject.missingGuestError;

  const keyField = document.createElement('div');
  keyField.className = 'field';
  keyField.dataset.testid = 'inject-key-field';

  const keyLabel = document.createElement('label');
  keyLabel.className = 'field-label';
  keyLabel.htmlFor = 'inject-key-input';
  keyLabel.textContent = STRINGS.inject.keyLabel;

  const keyRow = document.createElement('div');
  keyRow.className = 'key-row';

  const keyInput = document.createElement('input');
  keyInput.type = 'password';
  keyInput.id = 'inject-key-input';
  keyInput.className = 'text-input';
  keyInput.dataset.testid = 'inject-key-input';
  keyInput.placeholder = STRINGS.inject.keyPlaceholder;
  keyInput.autocomplete = 'off';
  keyInput.spellcheck = false;
  keyInput.value = prefs.key;
  keyInput.addEventListener('input', () => {
    prefs.key = keyInput.value;
    savePrefs(prefs);
    decoderPanel.syncPrefs(prefs.mode, prefs.key);
  });

  const revealKeyBtn = document.createElement('button');
  revealKeyBtn.type = 'button';
  revealKeyBtn.className = 'secondary-btn';
  revealKeyBtn.textContent = 'SHOW';
  revealKeyBtn.setAttribute('aria-pressed', 'false');
  revealKeyBtn.addEventListener('click', () => {
    const showing = keyInput.type === 'text';
    keyInput.type = showing ? 'password' : 'text';
    revealKeyBtn.textContent = showing ? 'SHOW' : 'HIDE';
    revealKeyBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
  });

  keyRow.append(keyInput, revealKeyBtn);

  // Opt-in passphrase persistence checkbox (default unchecked — A5 OPSEC)
  const rememberLabel = document.createElement('label');
  rememberLabel.className = 'checkbox-row';
  const rememberCheckbox = document.createElement('input');
  rememberCheckbox.type = 'checkbox';
  rememberCheckbox.id = 'remember-key-checkbox';
  rememberCheckbox.dataset.testid = 'remember-key-checkbox';
  rememberCheckbox.checked = prefs.rememberKey;
  rememberCheckbox.addEventListener('change', () => {
    prefs.rememberKey = rememberCheckbox.checked;
    savePrefs(prefs);
  });
  rememberLabel.append(
    rememberCheckbox,
    document.createTextNode(STRINGS.inject.rememberKeyLabel)
  );

  const keyHint = document.createElement('span');
  keyHint.className = 'field-hint';
  keyHint.textContent = STRINGS.inject.keyHint;

  keyField.append(keyLabel, keyRow, rememberLabel, keyHint);

  const injectError = document.createElement('div');
  injectError.className = 'inline-error hidden';
  injectError.setAttribute('role', 'alert');
  injectError.dataset.testid = 'inject-error';

  const runBar = document.createElement('div');
  runBar.className = 'action-bar';

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'primary-btn';
  runBtn.dataset.testid = 'run-attack-btn';
  runBtn.disabled = true;
  runBtn.textContent = STRINGS.inject.runCta;

  const runStatus = document.createElement('span');
  runStatus.className = 'panel-meta';
  runStatus.dataset.testid = 'run-status';
  runStatus.setAttribute('aria-live', 'polite');

  runBar.append(runBtn, runStatus);

  payloadPanel.append(
    payloadHeader,
    msgField,
    maskModeNote,
    keyField,
    injectError,
    runBar
  );

  // 04 / Output Lab
  const outputLab = createOutputLab({
    initialOpsecFilename: prefs.opsecFilename,
    onOpsecFilenameChange: (enabled) => {
      prefs.opsecFilename = enabled;
      savePrefs(prefs);
    }
  });

  injectView.append(coverPanel, stylePanel, payloadPanel, outputLab.element);

  // --- DECODE WORKSPACE ---
  const decoderPanel = createDecoderPanel(prefs.mode, prefs.key, (newKey) => {
    prefs.key = newKey;
    keyInput.value = newKey;
    savePrefs(prefs);
  });
  decoderPanel.element.classList.add('hidden');
  decoderPanel.element.dataset.testid = 'decode-workspace';

  // --- FIELD MANUAL WORKSPACE ---
  const manualPanel = createFieldManualPanel();
  manualPanel.classList.add('hidden');
  manualPanel.dataset.testid = 'manual-workspace';

  main.append(injectView, decoderPanel.element, manualPanel);

  // ==================== FOOTER DISCLOSURE ====================
  const footer = document.createElement('footer');
  footer.className = 'footer-disclosure';

  const footerTitle = document.createElement('div');
  footerTitle.className = 'footer-title';
  footerTitle.textContent = STRINGS.threatModel.title;

  const footerPrivacy = document.createElement('div');
  footerPrivacy.textContent = STRINGS.threatModel.privacyLine;

  const footerSecurity = document.createElement('div');
  footerSecurity.textContent = STRINGS.threatModel.securityLine;

  footer.append(footerTitle, footerPrivacy, footerSecurity);

  shell.append(header, main, footer);
  root.appendChild(shell);

  function setTopTab(tab: TopTab): void {
    activeTopTab = tab;
    for (const [id, btn] of topTabBtns.entries()) {
      btn.setAttribute('aria-selected', id === tab ? 'true' : 'false');
    }
    injectView.classList.toggle('hidden', tab !== 'inject');
    decoderPanel.element.classList.toggle('hidden', tab !== 'decode');
    manualPanel.classList.toggle('hidden', tab !== 'manual');
  }

  function syncInjectState(): void {
    const mode = prefs.mode;
    const meta = MODE_CATALOG[mode];
    const ver = prefs.protocolVersion;

    styleMeta.textContent = meta.threatPosture;
    strengthSlider.sync(mode, prefs.sliders[mode]);

    if (coverImage) {
      const capBytes = computeTextCapacityBytes(
        coverImage.buffer.width,
        coverImage.buffer.height,
        ver
      );
      coverMeta.textContent = `${coverImage.buffer.width}×${coverImage.buffer.height} | ${capBytes.toLocaleString('en-US')} B MAX TEXT (${ver.toUpperCase()})`;
    }

    const isMask = meta.requiresGuest;
    guestWrap.classList.toggle('hidden', !isMask);
    msgField.classList.toggle('hidden', isMask);
    keyField.classList.toggle('hidden', isMask);
    protoSelectWrap.classList.toggle('hidden', isMask);

    injectError.textContent = '';
    injectError.classList.add('hidden');

    if (isMask) {
      if (!guestImage) {
        maskModeNote.textContent = STRINGS.inject.missingGuestError;
        maskModeNote.classList.remove('hidden');
      } else {
        maskModeNote.textContent = `Hidden guest ready (${guestImage.buffer.width}×${guestImage.buffer.height}) — will be buried at 2 bpp inside cover RGB bits 1–0.`;
        maskModeNote.classList.remove('hidden');
      }
      runBtn.disabled = embedBusy || !coverImage || !guestImage;
      return;
    }

    maskModeNote.classList.add('hidden');

    const msg = msgTextarea.value;
    const { payloadBytes, totalBits } = computeWireBitsForMessage(msg, ver);
    const capacityBits = coverImage
      ? computeTextCapacityBytes(coverImage.buffer.width, coverImage.buffer.height, ver) * 8 +
        (ver === 'v2' ? 54 * 8 : 5 * 8)
      : 0;
    const isOver = coverImage !== null && payloadBytes > 0 && totalBits > capacityBits;

    if (coverImage) {
      msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B (${totalBits.toLocaleString('en-US')} / ${capacityBits.toLocaleString('en-US')} bits)`;
    } else {
      msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B (${totalBits.toLocaleString('en-US')} bits w/ ${ver.toUpperCase()} overhead)`;
    }
    msgMeter.classList.toggle('is-over', isOver);

    if (isOver) {
      injectError.textContent = STRINGS.inject.oversizeError(totalBits, capacityBits);
      injectError.classList.remove('hidden');
    }

    runBtn.disabled = embedBusy || !coverImage || payloadBytes === 0 || isOver;
  }

  runBtn.addEventListener('click', async () => {
    if (!coverImage || embedBusy) return;
    const mode = prefs.mode;
    const isMask = MODE_CATALOG[mode].requiresGuest;
    if (isMask && !guestImage) {
      injectError.textContent = STRINGS.inject.missingGuestError;
      injectError.classList.remove('hidden');
      return;
    }

    embedBusy = true;
    injectError.classList.add('hidden');
    runBtn.disabled = true;
    runBtn.textContent = '';
    const spin = document.createElement('span');
    spin.className = 'spinner';
    spin.setAttribute('aria-hidden', 'true');
    runBtn.append(spin, document.createTextNode(STRINGS.inject.runningCta));
    runStatus.textContent = `Running ${MODE_CATALOG[mode].name} (${prefs.protocolVersion.toUpperCase()})...`;

    try {
      const result = await runEmbedAsync(coverImage.buffer, {
        mode,
        key: prefs.key,
        message: isMask ? undefined : msgTextarea.value,
        slider: prefs.sliders[mode],
        protocolVersion: prefs.protocolVersion,
        guest: isMask ? guestImage?.buffer : undefined
      });
      outputLab.showResult({
        mode,
        original: coverImage.buffer,
        output: result.output,
        stats: result.stats
      });
      runStatus.textContent = `Done (${result.stats.protocolVersion.toUpperCase()}, ${result.stats.elapsedMs.toFixed(1)} ms)`;
    } catch (err) {
      injectError.textContent =
        err instanceof Error ? err.message : 'Embedding failed unexpectedly';
      injectError.classList.remove('hidden');
      runStatus.textContent = 'Embed failed';
    } finally {
      embedBusy = false;
      runBtn.textContent = STRINGS.inject.runCta;
      syncInjectState();
    }
  });

  syncInjectState();
}

mountApp();
