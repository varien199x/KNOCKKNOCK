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
import { createDecoderPanel } from './ui/decoderpanel.ts';
import {
  createArrowRightIcon,
  createChevronIcon,
  createThemeIcon
} from './ui/icons.ts';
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
  let hasResult = false;
  let advancedOpen = activeProfile === 'capacity';
  let lastEmbedError: string | null = null;

  const appWrap = document.createElement('div');
  appWrap.className = 'app app--screen';
  appWrap.dataset.type = 'chiral';

  const shell = document.createElement('div');
  shell.className = 'shell';

  // ==================== TOPBAR ====================
  const header = document.createElement('header');
  header.className = 'topbar nubbed';

  const brand = document.createElement('div');
  brand.className = 'brand';

  const wordmark = document.createElement('span');
  wordmark.className = 'wordmark';
  wordmark.append(
    document.createTextNode('Spectre'),
    (() => {
      const s = document.createElement('span');
      s.className = 'wordmark__slash';
      s.textContent = '//';
      return s;
    })(),
    document.createTextNode('Stego')
  );

  const ver = document.createElement('span');
  ver.className = 'version';
  ver.textContent = 'v3.0 · Deepwater';

  brand.append(wordmark, ver);

  const nav = document.createElement('nav');
  nav.className = 'seg';
  nav.setAttribute('aria-label', 'Workspace');

  const topTabBtns = new Map<TopTab, HTMLButtonElement>();
  const topTabDefs: Array<{ id: TopTab; label: string }> = [
    { id: 'inject', label: 'Embed' },
    { id: 'decode', label: 'Decode' },
    { id: 'manual', label: 'Manual' }
  ];

  for (const def of topTabDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg__item';
    if (def.id === activeTopTab) btn.setAttribute('aria-current', 'page');
    btn.dataset.testid = `top-tab-${def.id}`;
    btn.textContent = def.label;
    btn.addEventListener('click', () => setTopTab(def.id));
    nav.appendChild(btn);
    topTabBtns.set(def.id, btn);
  }

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'icon-btn';
  themeBtn.dataset.testid = 'theme-toggle-btn';
  themeBtn.setAttribute(
    'aria-label',
    prefs.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  );
  themeBtn.appendChild(createThemeIcon());
  themeBtn.addEventListener('click', () => {
    prefs.theme = toggleTheme(prefs.theme);
    themeBtn.setAttribute(
      'aria-label',
      prefs.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
    );
    savePrefs(prefs);
  });

  header.append(brand, nav, themeBtn);

  // ==================== MAIN WORKSPACES ====================
  const main = document.createElement('main');
  main.style.display = 'flex';
  main.style.flexDirection = 'column';
  main.style.flex = '1 0 auto';

  // --- EMBED PAGE ---
  const injectPage = document.createElement('div');
  injectPage.className = 'page';
  injectPage.dataset.testid = 'inject-workspace';

  const injectHead = document.createElement('div');
  injectHead.className = 'page__head';
  const injectH1 = document.createElement('h1');
  injectH1.className = 't-h2';
  injectH1.textContent = 'Hide a message in a photo';
  const injectSub = document.createElement('p');
  injectSub.className = 't-body-lg';
  injectSub.textContent = 'Encrypted and embedded in this tab. Nothing is uploaded.';
  injectHead.append(injectH1, injectSub);

  const workspace = document.createElement('div');
  workspace.className = 'workspace';

  // LEFT COLUMN: Cover Dropzone <-> Output Lab
  const colCanvas = document.createElement('section');
  colCanvas.className = 'col-canvas';
  colCanvas.setAttribute('aria-label', 'Cover image');

  const coverDropzone = createDropzone({
    id: 'cover',
    title: 'Drop a photo here',
    hint: 'PNG, JPEG, WebP, AVIF or HEIC, up to 30 MB. Resized on this device to 1400 px at most.',
    ariaLabel: 'Upload cover image',
    showAlphaNote: true,
    onFile: async (file) => {
      coverDropzone.showError(null);
      try {
        const ingested = await ingestImageFile(file, { downsample: true });
        coverImage = ingested;
        lastEmbedError = null;
        hasResult = false;
        outputLab.reset();
        coverDropzone.showLoaded(ingested);
        syncInjectState();
      } catch (err) {
        coverImage = null;
        hasResult = false;
        outputLab.reset();
        coverDropzone.showLoaded(null);
        coverDropzone.showError(
          err instanceof Error ? err.message : 'Unable to read image file.'
        );
        syncInjectState();
      }
    }
  });

  // RIGHT COLUMN: Composer Panel <-> Output Lab Export Side Panel
  const colSide = document.createElement('section');
  colSide.className = 'col-side';
  colSide.setAttribute('aria-label', 'Message, passphrase and export');

  const composerPanel = document.createElement('div');
  composerPanel.className = 'panel panel--grow';

  const composerBody = document.createElement('div');
  composerBody.className = 'panel__body';

  // 1. Secret message field
  const msgField = document.createElement('div');
  msgField.className = 'field';
  msgField.dataset.testid = 'message-field';

  const msgTop = document.createElement('div');
  msgTop.className = 'field__top';
  const msgLabel = document.createElement('label');
  msgLabel.className = 'field__label';
  msgLabel.htmlFor = 'payload-message-input';
  msgLabel.textContent = 'Secret message';
  const msgMeter = document.createElement('span');
  msgMeter.className = 'field__meta';
  msgMeter.dataset.testid = 'capacity-meter';
  msgMeter.textContent = '0 B';
  msgTop.append(msgLabel, msgMeter);

  const msgTextarea = document.createElement('textarea');
  msgTextarea.id = 'payload-message-input';
  msgTextarea.className = 'textarea';
  msgTextarea.dataset.testid = 'payload-message-input';
  msgTextarea.placeholder = 'Coordinates, notes, any UTF-8 text';
  msgTextarea.addEventListener('input', () => {
    lastEmbedError = null;
    syncInjectState();
  });
  msgField.append(msgTop, msgTextarea);

  // 2. Passphrase field
  const keyField = document.createElement('div');
  keyField.className = 'field';
  keyField.dataset.testid = 'inject-key-field';

  const keyTop = document.createElement('div');
  keyTop.className = 'field__top';
  const keyLabel = document.createElement('label');
  keyLabel.className = 'field__label';
  keyLabel.htmlFor = 'inject-key-input';
  keyLabel.textContent = 'Passphrase';
  const keyStrengthMeter = document.createElement('span');
  keyStrengthMeter.className = 'field__meta';
  keyStrengthMeter.dataset.testid = 'passphrase-strength-meter';
  keyStrengthMeter.textContent = 'Required';
  keyTop.append(keyLabel, keyStrengthMeter);

  const keyWrap = document.createElement('div');
  keyWrap.className = 'input-wrap';

  const keyInput = document.createElement('input');
  keyInput.type = 'password';
  keyInput.id = 'inject-key-input';
  keyInput.className = 'input';
  keyInput.dataset.testid = 'inject-key-input';
  keyInput.placeholder = '12 or more characters, or generate one';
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

  const keyActions = document.createElement('div');
  keyActions.className = 'input-wrap__actions';

  const genKeyBtn = document.createElement('button');
  genKeyBtn.type = 'button';
  genKeyBtn.className = 'btn-ghost';
  genKeyBtn.dataset.testid = 'generate-passphrase-btn';
  genKeyBtn.textContent = 'Generate';
  genKeyBtn.addEventListener('click', () => {
    const strong = generateStrongPassphrase(5);
    keyInput.value = strong;
    keyInput.type = 'text';
    revealKeyBtn.textContent = 'Hide';
    revealKeyBtn.setAttribute('aria-pressed', 'true');
    prefs.key = strong;
    lastEmbedError = null;
    savePrefs(prefs);
    decoderPanel.syncPrefs(prefs.mode, prefs.key);
    syncInjectState();
  });

  const revealKeyBtn = document.createElement('button');
  revealKeyBtn.type = 'button';
  revealKeyBtn.className = 'btn-ghost';
  revealKeyBtn.textContent = 'Show';
  revealKeyBtn.setAttribute('aria-pressed', 'false');
  revealKeyBtn.addEventListener('click', () => {
    const showing = keyInput.type === 'text';
    keyInput.type = showing ? 'password' : 'text';
    revealKeyBtn.textContent = showing ? 'Show' : 'Hide';
    revealKeyBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
  });

  keyActions.append(genKeyBtn, revealKeyBtn);
  keyWrap.append(keyInput, keyActions);

  const strengthBar = document.createElement('div');
  strengthBar.className = 'meter';
  strengthBar.dataset.level = 'none';
  strengthBar.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 4; i++) strengthBar.appendChild(document.createElement('i'));

  const rememberLabel = document.createElement('label');
  rememberLabel.className = 'check';
  const rememberCheckbox = document.createElement('input');
  rememberCheckbox.type = 'checkbox';
  rememberCheckbox.className = 'check__box';
  rememberCheckbox.id = 'remember-key-checkbox';
  rememberCheckbox.dataset.testid = 'remember-key-checkbox';
  rememberCheckbox.checked = prefs.rememberKey;
  rememberCheckbox.addEventListener('change', () => {
    prefs.rememberKey = rememberCheckbox.checked;
    savePrefs(prefs);
  });
  const rememberText = document.createElement('span');
  rememberText.className = 'check__text';
  const rememberSmall = document.createElement('small');
  rememberSmall.textContent = 'Saved to localStorage, where browser extensions can read it.';
  rememberText.append(document.createTextNode('Remember on this device'), rememberSmall);
  rememberLabel.append(rememberCheckbox, rememberText);

  keyField.append(keyTop, keyWrap, strengthBar, rememberLabel);

  // 3. Art (M6 Double Exposure) Guest Dropzone Field
  const guestWrap = document.createElement('div');
  guestWrap.className = 'field hidden';
  guestWrap.dataset.testid = 'guest-dropzone-wrap';

  const guestTop = document.createElement('div');
  guestTop.className = 'field__top';
  const guestLabel = document.createElement('span');
  guestLabel.className = 'field__label';
  guestLabel.textContent = 'Hidden image';
  const unauthBadge = document.createElement('span');
  unauthBadge.className = 'badge badge--open';
  const uDot = document.createElement('span');
  uDot.className = 'dot dot--hollow';
  unauthBadge.append(uDot, document.createTextNode('Unauthenticated'));
  guestTop.append(guestLabel, unauthBadge);

  const guestDropzone = createDropzone({
    id: 'guest',
    title: 'Drop the image to bury',
    hint: 'Quantized to 2 bits per pixel and stretched to fit on decode.',
    ariaLabel: 'Upload hidden guest image for Double Exposure',
    compact: true,
    showAlphaNote: false,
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
          err instanceof Error ? err.message : 'Unable to read hidden image.'
        );
        syncInjectState();
      }
    }
  });

  const artNote = document.createElement('div');
  artNote.className = 'note';
  const artDot = document.createElement('span');
  artDot.className = 'dot dot--hollow';
  const artNoteText = document.createElement('span');
  artNoteText.textContent =
    'Double Exposure is an art feature, not secrecy. It has no passphrase and no encryption. Anyone with this tool can read the hidden image.';
  artNote.append(artDot, artNoteText);

  guestWrap.append(guestTop, guestDropzone.element, artNote);

  // 4. Profile segmented switcher + Advanced drawer
  const composerRule = document.createElement('hr');
  composerRule.className = 'rule';

  const profileField = document.createElement('div');
  profileField.className = 'field';

  const setrow = document.createElement('div');
  setrow.className = 'setrow';

  const profileLabel = document.createElement('span');
  profileLabel.className = 'field__label';
  profileLabel.id = 'profile-label';
  profileLabel.textContent = 'Profile';

  const profileSeg = document.createElement('div');
  profileSeg.className = 'seg seg--sm';
  profileSeg.setAttribute('role', 'radiogroup');
  profileSeg.setAttribute('aria-labelledby', 'profile-label');

  const profileDefs: Array<{ id: UiProfile; label: string }> = [
    { id: 'robust', label: 'Robust' },
    { id: 'capacity', label: 'Capacity' },
    { id: 'art', label: 'Art' }
  ];

  const profileBtns = new Map<UiProfile, HTMLButtonElement>();
  for (const def of profileDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'radio');
    btn.className = 'seg__item';
    btn.setAttribute('aria-checked', def.id === activeProfile ? 'true' : 'false');
    btn.dataset.testid = `profile-card-${def.id}`;
    btn.textContent = def.label;
    btn.addEventListener('click', () => selectProfile(def.id));
    profileSeg.appendChild(btn);
    profileBtns.set(def.id, btn);
  }

  const advBtn = document.createElement('button');
  advBtn.type = 'button';
  advBtn.className = 'btn-ghost setrow__end';
  advBtn.dataset.testid = 'advanced-toggle-btn';
  advBtn.setAttribute('aria-expanded', advancedOpen ? 'true' : 'false');
  advBtn.append(document.createTextNode('Advanced'), createChevronIcon());
  advBtn.addEventListener('click', () => {
    advancedOpen = !advancedOpen;
    syncInjectState();
  });

  setrow.append(profileLabel, profileSeg, advBtn);

  const profileHelp = document.createElement('p');
  profileHelp.className = 'field__help';
  profileHelp.dataset.testid = 'active-mode-threat';

  // Advanced drawer: Robust sub-options vs Capacity sub-options
  const advDrawer = document.createElement('div');
  advDrawer.className = 'drawer hidden';
  advDrawer.dataset.testid = 'advanced-drawer';

  // Robust sub-profile segmented control
  const robustOptsBox = document.createElement('div');
  robustOptsBox.className = 'field';
  robustOptsBox.dataset.testid = 'robust-profile-box';

  const robustLabel = document.createElement('span');
  robustLabel.className = 'field__label';
  robustLabel.id = 'robust-target-label';
  robustLabel.textContent = 'Robustness target';

  const robustSeg = document.createElement('div');
  robustSeg.className = 'seg seg--sm seg--fill';
  robustSeg.setAttribute('role', 'radiogroup');
  robustSeg.setAttribute('aria-labelledby', 'robust-target-label');

  const robustBtns = new Map<RobustProfile, HTMLButtonElement>();
  for (const [val, label] of [
    ['ROBUST_Q80', 'ROBUST_Q80 · default'],
    ['ROBUST_Q85', 'ROBUST_Q85 · lighter']
  ] as Array<[RobustProfile, string]>) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.className = 'seg__item';
    b.setAttribute('aria-checked', prefs.robustProfile === val ? 'true' : 'false');
    b.textContent = label;
    b.addEventListener('click', () => {
      prefs.robustProfile = val;
      lastEmbedError = null;
      savePrefs(prefs);
      syncInjectState();
    });
    robustSeg.appendChild(b);
    robustBtns.set(val, b);
  }

  const robustHelp = document.createElement('p');
  robustHelp.className = 'field__help';
  robustHelp.textContent =
    'ROBUST_Q80 survives JPEG quality 80 and two Q85 passes. ROBUST_Q85 trades margin for lower visual delta.';
  robustOptsBox.append(robustLabel, robustSeg, robustHelp);

  // Capacity spatial sub-options
  const capacityOptsBox = document.createElement('div');
  capacityOptsBox.className = 'field hidden';
  capacityOptsBox.style.gap = '16px';
  capacityOptsBox.dataset.testid = 'capacity-options-box';

  const variantField = document.createElement('div');
  variantField.className = 'field';
  const variantLabel = document.createElement('label');
  variantLabel.className = 'field__label';
  variantLabel.htmlFor = 'spatial-mode-select';
  variantLabel.textContent = 'Spatial variant';

  const spatialSelect = document.createElement('select');
  spatialSelect.id = 'spatial-mode-select';
  spatialSelect.className = 'select';
  spatialSelect.dataset.testid = 'spatial-mode-select';
  for (const m of LEGACY_SPATIAL_MODES) {
    const meta = MODE_CATALOG[m];
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = `${meta.code} · ${meta.name} (bit ${meta.bitPlane})`;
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

  const variantHelp = document.createElement('p');
  variantHelp.className = 'field__help';
  variantHelp.textContent =
    'Variants change how the image looks, not how strongly it is encrypted.';
  variantField.append(variantLabel, spatialSelect, variantHelp);

  const strengthSlider = createStrengthSlider((val) => {
    prefs.sliders[prefs.mode] = val;
    savePrefs(prefs);
  });

  const protoField = document.createElement('div');
  protoField.className = 'field';
  const protoLabel = document.createElement('span');
  protoLabel.className = 'field__label';
  protoLabel.id = 'proto-label';
  protoLabel.textContent = 'Protocol';

  const protoSeg = document.createElement('div');
  protoSeg.className = 'seg seg--sm seg--fill';
  protoSeg.setAttribute('role', 'radiogroup');
  protoSeg.setAttribute('aria-labelledby', 'proto-label');

  const protoBtns = new Map<ProtocolVersion, HTMLButtonElement>();
  for (const [val, label] of [
    ['v2', 'VG v2 · authenticated'],
    ['v1', 'VG v1 · legacy']
  ] as Array<[ProtocolVersion, string]>) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.className = 'seg__item';
    b.setAttribute(
      'aria-checked',
      (prefs.protocolVersion === 'v1' ? 'v1' : 'v2') === val ? 'true' : 'false'
    );
    b.textContent = label;
    b.addEventListener('click', () => {
      prefs.protocolVersion = val;
      lastEmbedError = null;
      savePrefs(prefs);
      syncInjectState();
    });
    protoSeg.appendChild(b);
    protoBtns.set(val, b);
  }

  const protoHelp = document.createElement('p');
  protoHelp.className = 'field__help';
  protoHelp.textContent =
    'VG v2 is AES-256-GCM with PBKDF2 at 600k rounds. VG v1 is unauthenticated: keep it for decoding old files.';
  protoField.append(protoLabel, protoSeg, protoHelp);

  capacityOptsBox.append(variantField, strengthSlider.element, protoField);
  advDrawer.append(robustOptsBox, capacityOptsBox);

  profileField.append(setrow, profileHelp, advDrawer);

  // 5. Inline error alert + Primary CTA + contextual helper line
  const injectError = document.createElement('div');
  injectError.className = 'inline-alert hidden';
  injectError.setAttribute('role', 'alert');
  injectError.dataset.testid = 'inject-error';

  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'btn-primary';
  runBtn.dataset.testid = 'run-attack-btn';
  runBtn.disabled = true;

  const runHint = document.createElement('p');
  runHint.className = 'field__help';
  runHint.style.marginTop = '-8px';
  runHint.dataset.testid = 'run-status';
  runHint.setAttribute('aria-live', 'polite');

  composerBody.append(
    msgField,
    keyField,
    guestWrap,
    composerRule,
    profileField,
    injectError,
    runBtn,
    runHint
  );
  composerPanel.appendChild(composerBody);

  // Output Lab (replaces left cover preview & right composer when complete!)
  const outputLab = createOutputLab({
    initialOpsecFilename: prefs.opsecFilename,
    onOpsecFilenameChange: (enabled) => {
      prefs.opsecFilename = enabled;
      savePrefs(prefs);
    },
    onEdit: () => {
      hasResult = false;
      outputLab.reset();
      syncInjectState();
    },
    onStartOver: () => {
      hasResult = false;
      coverImage = null;
      guestImage = null;
      lastEmbedError = null;
      msgTextarea.value = '';
      coverDropzone.showLoaded(null);
      guestDropzone.showLoaded(null);
      outputLab.reset();
      syncInjectState();
    }
  });

  colCanvas.append(coverDropzone.element, outputLab.canvasPanel);
  colSide.append(composerPanel, outputLab.sidePanel);

  workspace.append(colCanvas, colSide);
  injectPage.append(injectHead, workspace);

  // --- DECODE PAGE ---
  const decoderPanel = createDecoderPanel(prefs.mode, prefs.key, (newKey) => {
    prefs.key = newKey;
    keyInput.value = newKey;
    savePrefs(prefs);
  });
  decoderPanel.element.classList.add('hidden');
  decoderPanel.element.dataset.testid = 'decode-workspace';

  // --- MANUAL PAGE ---
  const manualPanel = createFieldManualPanel();
  manualPanel.classList.add('hidden');
  manualPanel.dataset.testid = 'manual-workspace';

  main.append(injectPage, decoderPanel.element, manualPanel);

  // ==================== FOOTER ====================
  const footer = document.createElement('footer');
  footer.className = 'foot';

  const footFacts = document.createElement('div');
  footFacts.className = 'foot__facts';

  const localFact = document.createElement('span');
  const localDot = document.createElement('span');
  localDot.className = 'dot';
  localFact.append(localDot, document.createTextNode('Runs locally. No network requests.'));

  const cryptoFact = document.createElement('span');
  cryptoFact.textContent = 'Argon2id · AES-256-GCM';

  footFacts.append(localFact, cryptoFact);

  const footLink = document.createElement('button');
  footLink.type = 'button';
  footLink.className = 'btn-ghost btn-ghost--edge';
  footLink.style.textTransform = 'none';
  footLink.style.letterSpacing = '0';
  footLink.style.fontWeight = '400';
  footLink.style.fontSize = '13px';
  footLink.style.color = 'var(--azure)';
  footLink.style.textDecoration = 'underline';
  footLink.style.textUnderlineOffset = '3px';
  footLink.textContent = 'Threat model and limits';
  footLink.addEventListener('click', () => {
    setTopTab(activeTopTab === 'manual' ? 'inject' : 'manual');
  });

  footer.append(footFacts, footLink);

  shell.append(header, main, footer);
  appWrap.appendChild(shell);
  root.appendChild(appWrap);

  function setTopTab(tab: TopTab): void {
    activeTopTab = tab;
    for (const [id, btn] of topTabBtns.entries()) {
      if (id === tab) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
    injectPage.classList.toggle('hidden', tab !== 'inject');
    decoderPanel.element.classList.toggle('hidden', tab !== 'decode');
    manualPanel.classList.toggle('hidden', tab !== 'manual');
    footLink.textContent = tab === 'manual' ? 'Back to Embed' : 'Threat model and limits';
    window.scrollTo({ top: 0 });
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
      advancedOpen = false;
    } else {
      prefs.mode = lastSpatialMode;
      prefs.protocolVersion = prefs.protocolVersion === 'v1' ? 'v1' : 'v2';
      advancedOpen = true;
    }
    savePrefs(prefs);
    syncInjectState();
  }

  function setPrimaryCta(label: string, withArrow: boolean): void {
    runBtn.textContent = '';
    runBtn.appendChild(document.createTextNode(label));
    if (withArrow) runBtn.appendChild(createArrowRightIcon());
  }

  function syncInjectState(): void {
    const mode = prefs.mode;
    const isRobust = activeProfile === 'robust';
    const isCapacity = activeProfile === 'capacity';
    const isArt = activeProfile === 'art';
    const ver: ProtocolVersion = isRobust
      ? 'v3'
      : prefs.protocolVersion === 'v1'
        ? 'v1'
        : 'v2';

    // Swap Composer <-> Output Lab cleanly
    coverDropzone.element.classList.toggle('hidden', hasResult);
    composerPanel.classList.toggle('hidden', hasResult);
    outputLab.canvasPanel.classList.toggle('hidden', !hasResult);
    outputLab.sidePanel.classList.toggle('hidden', !hasResult);

    coverDropzone.setBadge(isCapacity && coverImage ? 'PNG only' : null);

    // Profile help text
    if (isRobust) {
      profileHelp.textContent =
        prefs.robustProfile === 'ROBUST_Q85'
          ? 'Tested through JPEG quality 85, 4:2:0 chroma subsampling.'
          : 'Tested through JPEG quality 80, 4:2:0 chroma subsampling.';
    } else if (isCapacity) {
      profileHelp.textContent =
        'More room, PNG only. The file has to stay pixel-identical: any recompression destroys the message.';
    } else {
      profileHelp.textContent =
        'Buries a second image at 2 bits per pixel. Not encrypted, not authenticated.';
    }

    // Advanced toggle & drawer visibility
    advBtn.classList.toggle('hidden', isArt);
    advBtn.setAttribute('aria-expanded', advancedOpen && !isArt ? 'true' : 'false');
    advDrawer.classList.toggle('hidden', isArt || !advancedOpen);
    robustOptsBox.classList.toggle('hidden', !isRobust);
    capacityOptsBox.classList.toggle('hidden', !isCapacity);

    for (const [val, btn] of robustBtns.entries()) {
      btn.setAttribute('aria-checked', prefs.robustProfile === val ? 'true' : 'false');
    }
    for (const [val, btn] of protoBtns.entries()) {
      btn.setAttribute('aria-checked', ver === val ? 'true' : 'false');
    }

    msgField.classList.toggle('hidden', isArt);
    keyField.classList.toggle('hidden', isArt);
    guestWrap.classList.toggle('hidden', !isArt);
    strengthSlider.sync(mode, prefs.sliders[mode]);

    injectError.textContent = '';
    injectError.classList.add('hidden');
    keyWrap.classList.remove('is-bad');

    if (isArt) {
      if (!embedBusy) setPrimaryCta('Embed art layer', false);
      runBtn.disabled = embedBusy || !coverImage || !guestImage;
      if (!coverImage) {
        runHint.textContent = 'Add a photo to start.';
        runHint.classList.remove('hidden');
      } else if (!guestImage) {
        runHint.textContent = 'Pick a hidden image first.';
        runHint.classList.remove('hidden');
      } else {
        runHint.textContent = '';
        runHint.classList.add('hidden');
      }
      if (lastEmbedError) {
        injectError.textContent = lastEmbedError;
        injectError.classList.remove('hidden');
      }
      return;
    }

    if (!embedBusy) setPrimaryCta('Embed encrypted payload', true);

    // Passphrase strength meter & bar
    const enforcePassphrase = ver !== 'v1';
    const passAssessment = assessPassphraseStrength(keyInput.value);
    keyStrengthMeter.classList.remove('field__meta--ok', 'field__meta--bad');

    if (keyInput.value.length === 0) {
      keyStrengthMeter.textContent = enforcePassphrase ? 'Required' : 'Optional (VG v1)';
      strengthBar.dataset.level = 'none';
    } else if (!passAssessment.valid && enforcePassphrase) {
      keyStrengthMeter.textContent = `Weak · ~${passAssessment.estimatedBits} bits`;
      keyStrengthMeter.classList.add('field__meta--bad');
      strengthBar.dataset.level = 'weak';
      keyWrap.classList.add('is-bad');
    } else {
      const lbl =
        passAssessment.score >= 4
          ? 'Strong'
          : passAssessment.score === 3
            ? 'Good'
            : 'Acceptable';
      keyStrengthMeter.textContent = `${lbl} · ~${passAssessment.estimatedBits} bits`;
      keyStrengthMeter.classList.add('field__meta--ok');
      strengthBar.dataset.level =
        passAssessment.score >= 4 ? 'strong' : passAssessment.score === 3 ? 'good' : 'ok';
    }

    const msg = msgTextarea.value;
    const { payloadBytes, totalBits } = computeWireBitsForMessage(msg, ver === 'v3' ? 'v2' : ver);

    let isOver = false;
    let coverUnsuitable = false;
    msgMeter.classList.remove('field__meta--bad');

    if (isRobust) {
      if (coverImage) {
        const cap = computeDeepwaterCapacity(
          coverImage.buffer.width,
          coverImage.buffer.height,
          prefs.robustProfile
        );
        if (!cap.suitable) {
          coverUnsuitable = true;
          msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} / 0 B`;
          msgMeter.classList.add('field__meta--bad');
          injectError.textContent = cap.reason ?? 'Cover image is too small for ROBUST_Q80.';
          injectError.classList.remove('hidden');
        } else {
          isOver = payloadBytes > cap.maxPayloadBytes;
          msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} / ${cap.maxPayloadBytes.toLocaleString('en-US')} B`;
          msgMeter.classList.toggle('field__meta--bad', isOver);
          if (isOver) {
            injectError.textContent = `Payload (${payloadBytes.toLocaleString('en-US')} B) exceeds ${prefs.robustProfile} capacity (${cap.maxPayloadBytes.toLocaleString('en-US')} B). Shorten the message, use a larger photo, or switch to Capacity mode.`;
            injectError.classList.remove('hidden');
          }
        }
      } else {
        msgMeter.textContent = `${payloadBytes.toLocaleString('en-US')} B`;
      }
    } else {
      const capBytes = coverImage
        ? computeTextCapacityBytes(coverImage.buffer.width, coverImage.buffer.height, ver)
        : 0;
      const capacityBits = coverImage ? capBytes * 8 + (ver === 'v2' ? 54 * 8 : 5 * 8) : 0;
      msgMeter.textContent = coverImage
        ? `${payloadBytes.toLocaleString('en-US')} / ${capBytes.toLocaleString('en-US')} B`
        : `${payloadBytes.toLocaleString('en-US')} B`;
      isOver = coverImage !== null && payloadBytes > 0 && totalBits > capacityBits;
      msgMeter.classList.toggle('field__meta--bad', isOver);
      if (isOver) {
        injectError.textContent = `Payload (${totalBits.toLocaleString('en-US')} bits) exceeds capacity (${capacityBits.toLocaleString('en-US')} bits) — shorten the message or use a larger image.`;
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

    if (embedBusy) {
      runHint.textContent = isRobust
        ? 'Running Argon2id (64 MiB) + closed-loop JPEG self-check...'
        : `Embedding with ${MODE_CATALOG[mode].name}...`;
      runHint.classList.remove('hidden');
    } else if (!coverImage) {
      runHint.textContent = 'Add a photo to start.';
      runHint.classList.remove('hidden');
    } else if (payloadBytes === 0) {
      runHint.textContent = 'Enter a message to embed.';
      runHint.classList.remove('hidden');
    } else if (!passOk && keyInput.value.length === 0) {
      runHint.textContent = 'Enter a passphrase or click Generate.';
      runHint.classList.remove('hidden');
    } else {
      runHint.textContent = '';
      runHint.classList.add('hidden');
    }
  }

  runBtn.addEventListener('click', async () => {
    if (!coverImage || embedBusy) return;
    const mode = prefs.mode;
    const isArt = activeProfile === 'art';
    const isRobust = activeProfile === 'robust';
    if (isArt && !guestImage) return;

    embedBusy = true;
    lastEmbedError = null;
    runBtn.disabled = true;
    runBtn.classList.add('is-busy');
    runBtn.textContent = '';
    const spin = document.createElement('span');
    spin.className = 'spinner';
    spin.setAttribute('aria-hidden', 'true');
    runBtn.append(
      spin,
      document.createTextNode(isRobust ? 'Embedding & verifying Q80...' : 'Embedding...')
    );
    syncInjectState();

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
      const passLabel = isArt
        ? 'none'
        : assessPassphraseStrength(prefs.key).label;
      const profileName = isRobust ? 'Robust' : isArt ? 'Art' : 'Capacity';

      hasResult = true;
      outputLab.showResult({
        mode,
        original: coverImage.buffer,
        output: result.output,
        stats: result.stats,
        passphraseLabel: passLabel,
        profileName
      });
    } catch (err) {
      lastEmbedError =
        err instanceof Error ? err.message : 'Embedding failed unexpectedly.';
    } finally {
      embedBusy = false;
      runBtn.classList.remove('is-busy');
      syncInjectState();
    }
  });

  syncInjectState();
}

mountApp();
