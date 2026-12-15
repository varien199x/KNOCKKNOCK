import './styles/main.css';

import { computeWireBitsForMessage } from './core/codec/header.ts';
import {
  assessPassphraseStrength,
  generateStrongPassphrase
} from './core/crypto/passphrase.ts';
import { computeDeepwaterCapacity } from './core/deepwater/codec.ts';
import { computeTextCapacityBytes } from './core/embed/index.ts';
import {
  LEGACY_SPATIAL_MODES,
  MODE_CATALOG,
  type AttackMode,
  type ProtocolVersion,
  type RobustProfile
} from './core/types.ts';
import { loadPrefs, savePrefs, type PersistedPrefs } from './state/store.ts';
import { STRINGS } from './strings.ts';
import { createDecoderPanel } from './ui/decoderpanel.ts';
import { createDeliveryRulesCard } from './ui/deliveryrules.ts';
import { createDropzone, ingestImageFile, type IngestedImage } from './ui/ingest.ts';
import { createFieldManualPanel } from './ui/manual.ts';
import { createOutputLab } from './ui/outputlab/index.ts';
import { createStrengthSlider } from './ui/strengthslider.ts';
import { applyTheme, toggleTheme } from './ui/theme.ts';
import { runEmbedAsync } from './workers/client.ts';

type TopTab = 'inject' | 'decode' | 'manual';
type UiProfile = 'robust' | 'capacity' | 'art';

function modeToProfile(mode: AttackMode): UiProfile {
  if (mode === 'deepwater') return 'robust';
  if (mode === 'mask') return 'art';
  return 'capacity';
}

function mountApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  const prefs: PersistedPrefs = loadPrefs();
  applyTheme(prefs.theme);

  let activeTopTab: TopTab = 'inject';
  let activeProfile: UiProfile = modeToProfile(prefs.mode);
  let lastSpatialMode: AttackMode =
    prefs.mode !== 'deepwater' && prefs.mode !== 'mask' ? prefs.mode : 'ghost';
  let coverImage: IngestedImage | null = null;
  let guestImage: IngestedImage | null = null;
  let embedBusy = false;
  let lastEmbedError: string | null = null;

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
        lastEmbedError = null;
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

  // 02 / Purpose-Driven Embedding Profiles (V3-DEEPWATER §2 & §6)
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

  const profileGrid = document.createElement('div');
  profileGrid.className = 'mode-grid';
  profileGrid.setAttribute('role', 'radiogroup');
  profileGrid.setAttribute('aria-label', 'Embedding profile');

  const profileDefs: Array<{
    id: UiProfile;
    code: string;
    badge: string;
    name: string;
    desc: string;
  }> = [
    {
      id: 'robust',
      code: 'M7 · DEFAULT',
      badge: 'JPEG Q80',
      name: 'Robust (Deepwater)',
      desc: 'Robust encrypted embedding — tested through JPEG quality 80, 4:2:0 chroma subsampling.'
    },
    {
      id: 'capacity',
      code: 'ADVANCED',
      badge: 'PNG ONLY',
      name: 'Capacity (Spatial VG v2)',
      desc: 'Higher capacity — PNG must remain pixel-identical. Includes spatial visual variants.'
    },
    {
      id: 'art',
      code: 'M6 · ART',
      badge: 'UNAUTHENTICATED',
      name: 'Art (Double Exposure)',
      desc: 'Quantized 2-bpp buried image layer. Unauthenticated art feature — not covert secrecy.'
    }
  ];

  const profileBtns = new Map<UiProfile, HTMLButtonElement>();
  for (const def of profileDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-card';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', def.id === activeProfile ? 'true' : 'false');
    btn.dataset.testid = `profile-card-${def.id}`;

    const head = document.createElement('div');
    head.className = 'mode-card-head';
    const code = document.createElement('span');
    code.className = 'mode-code';
    code.textContent = def.code;
    const plane = document.createElement('span');
    plane.className = 'mode-plane';
    plane.textContent = def.badge;
    head.append(code, plane);

    const name = document.createElement('div');
    name.className = 'mode-name';
    name.textContent = def.name;
    const desc = document.createElement('div');
    desc.className = 'mode-desc';
    desc.textContent = def.desc;

    btn.append(head, name, desc);
    btn.addEventListener('click', () => selectProfile(def.id));
    profileGrid.appendChild(btn);
    profileBtns.set(def.id, btn);
  }

  // Robust sub-profile selector (ROBUST_Q80 default vs ROBUST_Q85 lower impact)
  const robustOptsBox = document.createElement('div');
  robustOptsBox.className = 'slider-box';
  robustOptsBox.dataset.testid = 'robust-profile-box';
  const robustLabel = document.createElement('label');
  robustLabel.className = 'field-label';
  robustLabel.htmlFor = 'robust-profile-select';
  robustLabel.textContent = 'ROBUSTNESS TARGET (M7 DEEPWATER · ARGON2ID 64 MiB)';
  const robustSelect = document.createElement('select');
  robustSelect.id = 'robust-profile-select';
  robustSelect.className = 'select-input';
  robustSelect.dataset.testid = 'robust-profile-select';
  const rOpt80 = document.createElement('option');
  rOpt80.value = 'ROBUST_Q80';
  rOpt80.textContent = 'ROBUST_Q80 (Default — Tested through JPEG Q80 4:2:0 & 2× Q85)';
  const rOpt85 = document.createElement('option');
  rOpt85.value = 'ROBUST_Q85';
  rOpt85.textContent = 'ROBUST_Q85 (Lower visual impact — Tested through JPEG Q85 4:2:0)';
  robustSelect.append(rOpt80, rOpt85);
  robustSelect.value = prefs.robustProfile;
  robustSelect.addEventListener('change', () => {
    prefs.robustProfile = robustSelect.value as RobustProfile;
    lastEmbedError = null;
    savePrefs(prefs);
    syncInjectState();
  });
  robustOptsBox.append(robustLabel, robustSelect);

  // Advanced Capacity spatial sub-mode selector
  const capacityOptsBox = document.createElement('div');
  capacityOptsBox.className = 'slider-box hidden';
  capacityOptsBox.dataset.testid = 'capacity-options-box';

  const capWarn = document.createElement('div');
  capWarn.className = 'inline-notice';
  capWarn.textContent =
    'Capacity mode embeds in spatial bit planes — PNG must remain pixel-identical. Visual variants (Storm/Fringe/Datamosh) change appearance, not cryptographic strength.';

  const capSubLabel = document.createElement('label');
  capSubLabel.className = 'field-label';
  capSubLabel.htmlFor = 'spatial-mode-select';
  capSubLabel.textContent = 'SPATIAL VARIANT (M1–M5)';

  const spatialSelect = document.createElement('select');
  spatialSelect.id = 'spatial-mode-select';
  spatialSelect.className = 'select-input';
  spatialSelect.dataset.testid = 'spatial-mode-select';
  for (const m of LEGACY_SPATIAL_MODES) {
    const meta = MODE_CATALOG[m];
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = `${meta.code} · ${meta.name} (bit ${meta.bitPlane}) — ${meta.shortDesc}`;
    if (m === lastSpatialMode) opt.selected = true;
    spatialSelect.appendChild(opt);
  }
  spatialSelect.addEventListener('change', () => {
    lastSpatialMode = spatialSelect.value as AttackMode;
    prefs.mode = lastSpatialMode;
    savePrefs(prefs);
    if (!coverImage && (lastSpatialMode === 'storm' || lastSpatialMode === 'glitch')) {
      coverDropzone.pulse();
    }
    syncInjectState();
  });

  const strengthSlider = createStrengthSlider((val) => {
    prefs.sliders[prefs.mode] = val;
    savePrefs(prefs);
  });

  // Compatibility protocol selector inside Capacity options (VG v2 default; VG v1 legacy hidden here)
  const protoLabel = document.createElement('label');
  protoLabel.htmlFor = 'protocol-version-select';
  protoLabel.className = 'field-label';
  protoLabel.textContent = STRINGS.inject.protocolLabel;
  const protoSelect = document.createElement('select');
  protoSelect.id = 'protocol-version-select';
  protoSelect.className = 'select-input';
  protoSelect.dataset.testid = 'protocol-version-select';
  const optV2 = document.createElement('option');
  optV2.value = 'v2';
  optV2.textContent = 'VG v2 · Authenticated AES-256-GCM + PBKDF2 600k';
  const optV1 = document.createElement('option');
  optV1.value = 'v1';
  optV1.textContent = 'VG v1 · Legacy Compatibility Only (Unauthenticated Obfuscation)';
  protoSelect.append(optV2, optV1);
  protoSelect.value = prefs.protocolVersion === 'v1' ? 'v1' : 'v2';
  protoSelect.addEventListener('change', () => {
    prefs.protocolVersion = protoSelect.value as ProtocolVersion;
    savePrefs(prefs);
    syncInjectState();
  });

  capacityOptsBox.append(capWarn, capSubLabel, spatialSelect, strengthSlider.element, protoLabel, protoSelect);

  // Guest Dropzone for M6 Art Double Exposure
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

  stylePanel.append(styleHeader, profileGrid, robustOptsBox, capacityOptsBox, guestWrap);

  // 03 / Payload & Mandatory Encryption Passphrase
  const payloadPanel = document.createElement('section');
  payloadPanel.className = 'panel';
  payloadPanel.setAttribute('aria-labelledby', 'payload-heading');

  const payloadHeader = document.createElement('div');
  payloadHeader.className = 'panel-header';
  const payloadH2 = document.createElement('h2');
  payloadH2.id = 'payload-heading';
  payloadH2.className = 'panel-title';
  payloadH2.textContent = STRINGS.inject.payloadHeading;
  payloadHeader.appendChild(payloadH2);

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
  msgTextarea.addEventListener('input', () => {
    lastEmbedError = null;
    syncInjectState();
  });

  msgField.append(msgLabelRow, msgTextarea);

  const maskModeNote = document.createElement('div');
  maskModeNote.className = 'inline-notice hidden';
  maskModeNote.dataset.testid = 'mask-mode-note';
  maskModeNote.textContent = STRINGS.inject.missingGuestError;

  const keyField = document.createElement('div');
  keyField.className = 'field';
  keyField.dataset.testid = 'inject-key-field';

  const keyLabelRow = document.createElement('div');
  keyLabelRow.className = 'field-label-row';
  const keyLabel = document.createElement('label');
  keyLabel.className = 'field-label';
  keyLabel.htmlFor = 'inject-key-input';
  keyLabel.textContent = STRINGS.inject.keyLabel;
  const keyStrengthMeter = document.createElement('span');
  keyStrengthMeter.className = 'field-meter';
  keyStrengthMeter.dataset.testid = 'passphrase-strength-meter';
  keyStrengthMeter.textContent = 'REQUIRED';
  keyLabelRow.append(keyLabel, keyStrengthMeter);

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
    lastEmbedError = null;
    savePrefs(prefs);
    decoderPanel.syncPrefs(prefs.mode, prefs.key);
    syncInjectState();
  });

  const genKeyBtn = document.createElement('button');
  genKeyBtn.type = 'button';
  genKeyBtn.className = 'secondary-btn';
  genKeyBtn.dataset.testid = 'generate-passphrase-btn';
  genKeyBtn.textContent = 'GENERATE';
  genKeyBtn.addEventListener('click', () => {
    const strong = generateStrongPassphrase(5);
    keyInput.value = strong;
    keyInput.type = 'text';
    revealKeyBtn.textContent = 'HIDE';
    revealKeyBtn.setAttribute('aria-pressed', 'true');
    prefs.key = strong;
    lastEmbedError = null;
    savePrefs(prefs);
    decoderPanel.syncPrefs(prefs.mode, prefs.key);
    syncInjectState();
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

  keyRow.append(keyInput, genKeyBtn, revealKeyBtn);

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

  keyField.append(keyLabelRow, keyRow, rememberLabel, keyHint);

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

  function selectProfile(profile: UiProfile): void {
    activeProfile = profile;
    lastEmbedError = null;
    for (const [id, btn] of profileBtns.entries()) {
      btn.setAttribute('aria-checked', id === profile ? 'true' : 'false');
    }
    if (profile === 'robust') {
      prefs.mode = 'deepwater';
      prefs.protocolVersion = 'v3';
    } else if (profile === 'art') {
      prefs.mode = 'mask';
    } else {
      prefs.mode = lastSpatialMode;
      prefs.protocolVersion = protoSelect.value === 'v1' ? 'v1' : 'v2';
    }
    savePrefs(prefs);
    syncInjectState();
  }

  function syncInjectState(): void {
    const mode = prefs.mode;
    const meta = MODE_CATALOG[mode];
    const isRobust = activeProfile === 'robust';
    const isCapacity = activeProfile === 'capacity';
    const isArt = activeProfile === 'art';
    const ver: ProtocolVersion = isRobust
      ? 'v3'
      : protoSelect.value === 'v1'
        ? 'v1'
        : 'v2';

    styleMeta.textContent = meta.threatPosture;
    robustOptsBox.classList.toggle('hidden', !isRobust);
    capacityOptsBox.classList.toggle('hidden', !isCapacity);
    guestWrap.classList.toggle('hidden', !isArt);
    msgField.classList.toggle('hidden', isArt);
    keyField.classList.toggle('hidden', isArt);
    strengthSlider.sync(mode, prefs.sliders[mode]);

    injectError.textContent = '';
    injectError.classList.add('hidden');

    if (isArt) {
      if (coverImage) {
        coverMeta.textContent = `${coverImage.buffer.width}×${coverImage.buffer.height} | ART DOUBLE EXPOSURE (2 BPP UNAUTHENTICATED)`;
      }
      maskModeNote.textContent = guestImage
        ? `Guest art image ready (${guestImage.buffer.width}×${guestImage.buffer.height}) — unauthenticated 2-bpp quantized shadow.`
        : STRINGS.inject.missingGuestError;
      maskModeNote.classList.remove('hidden');
      runBtn.textContent = 'EMBED ART LAYER ▸';
      runBtn.disabled = embedBusy || !coverImage || !guestImage;
      return;
    }

    runBtn.textContent = STRINGS.inject.runCta;
    maskModeNote.classList.add('hidden');

    // Passphrase strength assessment (mandatory for v3 & v2; advisory for legacy v1)
    const enforcePassphrase = ver !== 'v1';
    const passAssessment = assessPassphraseStrength(keyInput.value);
    if (keyInput.value.length === 0) {
      keyStrengthMeter.textContent = enforcePassphrase ? 'REQUIRED (MIN 12 CHARS / 48 BITS)' : 'OPTIONAL (VG v1 LEGACY)';
      keyStrengthMeter.classList.toggle('is-over', enforcePassphrase);
    } else {
      keyStrengthMeter.textContent = `${passAssessment.label} (~${passAssessment.estimatedBits} bits)`;
      keyStrengthMeter.classList.toggle('is-over', enforcePassphrase && !passAssessment.valid);
    }

    const msg = msgTextarea.value;
    const { payloadBytes, totalBits } = computeWireBitsForMessage(msg, ver === 'v3' ? 'v2' : ver);

    let isOver = false;
    let coverUnsuitable = false;

    if (isRobust) {
      if (coverImage) {
        const cap = computeDeepwaterCapacity(
          coverImage.buffer.width,
          coverImage.buffer.height,
          prefs.robustProfile
        );
        if (!cap.suitable) {
          coverUnsuitable = true;
          coverMeta.textContent = `${coverImage.buffer.width}×${coverImage.buffer.height} | UNSUITABLE FOR ${prefs.robustProfile}`;
          injectError.textContent = cap.reason ?? 'Cover image is too small for M7 Deepwater.';
          injectError.classList.remove('hidden');
          msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B / 0 B (${prefs.robustProfile})`;
          msgMeter.classList.add('is-over');
        } else {
          coverMeta.textContent = `${coverImage.buffer.width}×${coverImage.buffer.height} | ${cap.maxPayloadBytes.toLocaleString('en-US')} B MAX (${prefs.robustProfile})`;
          isOver = payloadBytes > cap.maxPayloadBytes;
          msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} / ${cap.maxPayloadBytes.toLocaleString('en-US')} B (${prefs.robustProfile})`;
          msgMeter.classList.toggle('is-over', isOver);
          if (isOver) {
            injectError.textContent = `Payload (${payloadBytes.toLocaleString('en-US')} B) exceeds ${prefs.robustProfile} capacity (${cap.maxPayloadBytes.toLocaleString('en-US')} B). Shorten message, use a larger photo, or explicitly switch to Capacity mode.`;
            injectError.classList.remove('hidden');
          }
        }
      } else {
        msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B (${prefs.robustProfile})`;
        msgMeter.classList.remove('is-over');
      }
    } else {
      const capBytes = coverImage
        ? computeTextCapacityBytes(coverImage.buffer.width, coverImage.buffer.height, ver)
        : 0;
      const capacityBits = coverImage
        ? capBytes * 8 + (ver === 'v2' ? 54 * 8 : 5 * 8)
        : 0;
      if (coverImage) {
        coverMeta.textContent = `${coverImage.buffer.width}×${coverImage.buffer.height} | ${capBytes.toLocaleString('en-US')} B MAX (${ver.toUpperCase()} PNG ONLY)`;
        msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B (${totalBits.toLocaleString('en-US')} / ${capacityBits.toLocaleString('en-US')} bits)`;
      } else {
        msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B`;
      }
      isOver = coverImage !== null && payloadBytes > 0 && totalBits > capacityBits;
      msgMeter.classList.toggle('is-over', isOver);
      if (isOver) {
        injectError.textContent = STRINGS.inject.oversizeError(totalBits, capacityBits);
        injectError.classList.remove('hidden');
      }
    }

    if (
      !coverUnsuitable &&
      !isOver &&
      enforcePassphrase &&
      keyInput.value.length > 0 &&
      !passAssessment.valid
    ) {
      injectError.textContent = passAssessment.reason ?? 'Passphrase is too weak.';
      injectError.classList.remove('hidden');
    } else if (!coverUnsuitable && !isOver && lastEmbedError) {
      injectError.textContent = lastEmbedError;
      injectError.classList.remove('hidden');
    }

    const passOk = !enforcePassphrase || passAssessment.valid;
    runBtn.disabled =
      embedBusy || !coverImage || coverUnsuitable || payloadBytes === 0 || isOver || !passOk;
  }

  runBtn.addEventListener('click', async () => {
    if (!coverImage || embedBusy) return;
    const mode = prefs.mode;
    const isArt = activeProfile === 'art';
    const isRobust = activeProfile === 'robust';
    if (isArt && !guestImage) {
      injectError.textContent = STRINGS.inject.missingGuestError;
      injectError.classList.remove('hidden');
      return;
    }

    embedBusy = true;
    lastEmbedError = null;
    injectError.classList.add('hidden');
    outputLab.reset();
    runBtn.disabled = true;
    runBtn.textContent = '';
    const spin = document.createElement('span');
    spin.className = 'spinner';
    spin.setAttribute('aria-hidden', 'true');
    runBtn.append(
      spin,
      document.createTextNode(
        isRobust ? STRINGS.inject.runningCta : STRINGS.inject.runningSpatialCta
      )
    );
    runStatus.textContent = isRobust
      ? `Running M7 Deepwater (${prefs.robustProfile}) + closed-loop JPEG self-check...`
      : `Running ${MODE_CATALOG[mode].name}...`;

    try {
      const result = await runEmbedAsync(coverImage.buffer, {
        mode,
        key: prefs.key,
        message: isArt ? undefined : msgTextarea.value,
        slider: prefs.sliders[mode],
        robustProfile: prefs.robustProfile,
        protocolVersion: isRobust ? 'v3' : prefs.protocolVersion,
        guest: isArt ? guestImage?.buffer : undefined
      });
      outputLab.showResult({
        mode,
        original: coverImage.buffer,
        output: result.output,
        stats: result.stats
      });
      runStatus.textContent = result.stats.selfCheckPassed
        ? `Verified through JPEG Q${prefs.robustProfile === 'ROBUST_Q85' ? 85 : 80} self-check (${result.stats.elapsedMs.toFixed(0)} ms)`
        : `Done (${result.stats.protocolVersion.toUpperCase()}, ${result.stats.elapsedMs.toFixed(1)} ms)`;
    } catch (err) {
      // Preserve cover, message, and passphrase cleanly on any error (§3.6)
      lastEmbedError =
        err instanceof Error ? err.message : 'Embedding failed unexpectedly';
      injectError.textContent = lastEmbedError;
      injectError.classList.remove('hidden');
      runStatus.textContent = 'Embed rejected (inputs preserved)';
    } finally {
      embedBusy = false;
      syncInjectState();
    }
  });

  syncInjectState();
}

mountApp();
