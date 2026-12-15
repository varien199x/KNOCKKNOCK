import { MODE_CATALOG, type AttackMode, type EmbedStats, type PixelBuffer } from '../../core/types.ts';
import { exportStegoPng } from '../exporter.ts';
import { createChevronIcon, createDownloadIcon } from '../icons.ts';
import { createStatsPanel } from '../stats.ts';
import { createBitPlaneView } from './bitplaneview.ts';
import { createDiffView } from './diffview.ts';
import { drawResultToCanvas } from './resultview.ts';

export type LabTab = 'result' | 'diff' | 'bitplane';

export interface OutputLabHandle {
  canvasPanel: HTMLElement;
  sidePanel: HTMLElement;
  showResult(params: {
    mode: AttackMode;
    original: PixelBuffer;
    output: PixelBuffer;
    stats: EmbedStats;
    passphraseLabel: string;
    profileName: string;
  }): void;
  setActiveTab(tab: LabTab): void;
  reset(): void;
}

export function createOutputLab(config: {
  initialOpsecFilename: boolean;
  onOpsecFilenameChange: (enabled: boolean) => void;
  onEdit: () => void;
  onStartOver: () => void;
}): OutputLabHandle {
  // ==================== LEFT COLUMN: OUTPUT LAB PANEL ====================
  const canvasPanel = document.createElement('div');
  canvasPanel.className = 'panel panel--grow hidden';
  canvasPanel.dataset.testid = 'output-lab';

  const head = document.createElement('div');
  head.className = 'panel__head';

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'seg seg--sm';
  tabsWrap.setAttribute('role', 'tablist');
  tabsWrap.setAttribute('aria-label', 'Output Lab view');

  const tabDefs: Array<{ id: LabTab; label: string }> = [
    { id: 'result', label: 'Result' },
    { id: 'diff', label: 'Diff' },
    { id: 'bitplane', label: 'Bit plane' }
  ];

  const tabButtons = new Map<LabTab, HTMLButtonElement>();
  for (const def of tabDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg__item';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', def.id === 'result' ? 'true' : 'false');
    btn.dataset.testid = `lab-tab-${def.id}`;
    btn.textContent = def.label;
    btn.addEventListener('click', () => switchTab(def.id));
    tabsWrap.appendChild(btn);
    tabButtons.set(def.id, btn);
  }

  const dimsMeta = document.createElement('span');
  dimsMeta.className = 'filebar__meta';
  dimsMeta.textContent = 'lossless PNG';

  head.append(tabsWrap, dimsMeta);

  const stage = document.createElement('div');
  stage.className = 'stage';

  const shot = document.createElement('div');
  shot.className = 'shot shot--sm brackets';

  const canvas = document.createElement('canvas');
  canvas.dataset.testid = 'output-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Embedded output preview canvas');

  const scanlines = document.createElement('div');
  scanlines.className = 'scanline-overlay';
  scanlines.setAttribute('aria-hidden', 'true');
  scanlines.dataset.testid = 'scanline-overlay';

  shot.append(canvas, scanlines);
  stage.appendChild(shot);

  let activeTab: LabTab = 'result';
  let currentMode: AttackMode = 'deepwater';
  let currentOutput: PixelBuffer | null = null;
  let opsecFilename = config.initialOpsecFilename;

  const diffView = createDiffView(() => {
    if (activeTab === 'diff') diffView.render(canvas);
  });

  const bitPlaneView = createBitPlaneView(() => {
    if (activeTab === 'bitplane') bitPlaneView.render(canvas);
  });

  const statsPanel = createStatsPanel();

  const liveStatus = document.createElement('div');
  liveStatus.className = 'sr-only';
  liveStatus.setAttribute('aria-live', 'polite');

  canvasPanel.append(
    head,
    stage,
    diffView.controlsElement,
    bitPlaneView.controlsElement,
    statsPanel.element,
    liveStatus
  );

  // ==================== RIGHT COLUMN: SUMMARY + EXPORT + DELIVERY ====================
  const sidePanel = document.createElement('div');
  sidePanel.className = 'hidden';
  sidePanel.style.display = 'flex';
  sidePanel.style.flexDirection = 'column';
  sidePanel.style.gap = 'var(--space-5)';
  sidePanel.style.flex = '1 1 auto';

  const summary = document.createElement('div');
  summary.className = 'summary';

  const summaryFacts = document.createElement('div');
  summaryFacts.className = 'summary__facts';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'btn-ghost';
  editBtn.dataset.testid = 'output-edit-btn';
  editBtn.textContent = 'Edit';
  editBtn.addEventListener('click', () => config.onEdit());

  const startOverBtn = document.createElement('button');
  startOverBtn.type = 'button';
  startOverBtn.className = 'btn-ghost';
  startOverBtn.dataset.testid = 'output-start-over-btn';
  startOverBtn.textContent = 'Start over';
  startOverBtn.addEventListener('click', () => config.onStartOver());

  summary.append(summaryFacts, editBtn, startOverBtn);

  const exportCard = document.createElement('div');
  exportCard.className = 'panel panel--grow';

  const body = document.createElement('div');
  body.className = 'panel__body';

  const statusHead = document.createElement('div');
  statusHead.className = 'status-head';

  const statusTitle = document.createElement('h2');
  statusTitle.className = 't-h3';

  const statusDesc = document.createElement('p');
  statusDesc.className = 't-body-sm ink-2';

  statusHead.append(statusTitle, statusDesc);

  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.className = 'btn-primary';
  exportBtn.dataset.testid = 'export-png-btn';
  exportBtn.append(createDownloadIcon(), document.createTextNode('Export lossless PNG'));

  const opsecLabel = document.createElement('label');
  opsecLabel.className = 'check';

  const opsecCheckbox = document.createElement('input');
  opsecCheckbox.type = 'checkbox';
  opsecCheckbox.className = 'check__box';
  opsecCheckbox.id = 'opsec-filename-checkbox';
  opsecCheckbox.dataset.testid = 'opsec-filename-checkbox';
  opsecCheckbox.checked = opsecFilename;

  const opsecText = document.createElement('span');
  opsecText.className = 'check__text';
  const opsecSmall = document.createElement('small');
  const syncOpsecHint = () => {
    opsecSmall.textContent = '';
    if (opsecFilename) {
      opsecSmall.append(
        document.createTextNode('Saves as '),
        (() => {
          const s = document.createElement('span');
          s.className = 'mono';
          s.textContent = 'IMG_xxxx.png';
          return s;
        })(),
        document.createTextNode(', with no mode or timestamp in the name.')
      );
    } else {
      opsecSmall.append(
        document.createTextNode('Saves as '),
        (() => {
          const s = document.createElement('span');
          s.className = 'mono';
          s.textContent = `spectre_${currentMode}_yyyymmdd_hhmmss.png`;
          return s;
        })(),
        document.createTextNode(' (reveals mode & timestamp).')
      );
    }
  };
  syncOpsecHint();
  opsecText.append(document.createTextNode('Cover-story filename'), opsecSmall);
  opsecLabel.append(opsecCheckbox, opsecText);

  opsecCheckbox.addEventListener('change', () => {
    opsecFilename = opsecCheckbox.checked;
    syncOpsecHint();
    config.onOpsecFilenameChange(opsecFilename);
  });

  const exportStatus = document.createElement('p');
  exportStatus.className = 'field__meta field__meta--ok hidden';
  exportStatus.dataset.testid = 'export-status';
  exportStatus.setAttribute('aria-live', 'polite');

  exportBtn.addEventListener('click', async () => {
    if (!currentOutput) return;
    exportBtn.disabled = true;
    try {
      const fileName = await exportStegoPng(currentOutput, currentMode, { opsecFilename });
      exportStatus.textContent = `Saved ${fileName}`;
      exportStatus.classList.remove('hidden');
    } catch (err) {
      exportStatus.textContent =
        err instanceof Error ? `Export failed: ${err.message}` : 'Export failed';
      exportStatus.classList.remove('hidden');
    } finally {
      exportBtn.disabled = false;
    }
  });

  const rule = document.createElement('hr');
  rule.className = 'rule';

  // Single concise Delivery Note beside Export (V3 redesign — never duplicated!)
  const deliveryBlock = document.createElement('div');
  deliveryBlock.className = 'delivery-block';
  deliveryBlock.dataset.testid = 'output-delivery-rules';

  const deliveryHeading = document.createElement('p');
  deliveryHeading.className = 'strong';
  deliveryHeading.textContent = 'Send it as a file, and embed last.';

  const kv = document.createElement('dl');
  kv.className = 'kv';

  const dt1 = document.createElement('dt');
  dt1.textContent = 'Tested through';
  const dd1 = document.createElement('dd');
  dd1.dataset.testid = 'delivery-tested-dd';
  dd1.textContent = 'JPEG quality 80, 4:2:0 chroma subsampling.';

  const dt2 = document.createElement('dt');
  dt2.textContent = 'Breaks on';
  const dd2 = document.createElement('dd');
  dd2.dataset.testid = 'delivery-breaks-dd';
  dd2.textContent = 'Cropping, resizing, screenshots, or recompression below quality 80.';

  const dt3 = document.createElement('dt');
  dt3.textContent = 'Safest route';
  const dd3 = document.createElement('dd');
  dd3.textContent =
    'The original file as an attachment: email, Drive, AirDrop, a Discord file upload.';

  kv.append(dt1, dd1, dt2, dd2, dt3, dd3);

  const detailsBtn = document.createElement('button');
  detailsBtn.type = 'button';
  detailsBtn.className = 'btn-ghost btn-ghost--edge';
  detailsBtn.style.alignSelf = 'flex-start';
  detailsBtn.setAttribute('aria-expanded', 'false');
  detailsBtn.append(document.createTextNode('Delivery details'), createChevronIcon());

  const detailsExtra = document.createElement('div');
  detailsExtra.className = 'delivery-extra hidden';

  const pipeList = document.createElement('ol');
  pipeList.className = 'pipeline';
  pipeList.setAttribute('aria-label', 'Order of operations');
  const steps = ['edit', 'grade', 'grain', 'crop', 'resize', 'final frame', 'embed', 'export PNG', 'send file'];
  for (const st of steps) {
    const li = document.createElement('li');
    if (st === 'embed') li.className = 'is-here';
    const sp = document.createElement('span');
    sp.textContent = st;
    li.appendChild(sp);
    pipeList.appendChild(li);
  }
  const pipeNote = document.createElement('p');
  pipeNote.className = 'field__help';
  pipeNote.textContent =
    'The last-pixel rule: apply grain, crop, and resize before embedding. Exported PNG is the final artifact.';
  detailsExtra.append(pipeList, pipeNote);

  detailsBtn.addEventListener('click', () => {
    const open = detailsBtn.getAttribute('aria-expanded') === 'true';
    detailsBtn.setAttribute('aria-expanded', open ? 'false' : 'true');
    detailsExtra.classList.toggle('hidden', open);
  });

  deliveryBlock.append(deliveryHeading, kv, detailsBtn, detailsExtra);

  body.append(statusHead, exportBtn, opsecLabel, exportStatus, rule, deliveryBlock);
  exportCard.appendChild(body);
  sidePanel.append(summary, exportCard);

  function renderCurrentTab(): void {
    if (!currentOutput) return;
    const isResult = activeTab === 'result';
    scanlines.classList.toggle('hidden', !isResult);
    shot.classList.toggle('brackets', isResult);
    diffView.controlsElement.classList.toggle('hidden', activeTab !== 'diff');
    bitPlaneView.controlsElement.classList.toggle('hidden', activeTab !== 'bitplane');

    if (isResult) {
      drawResultToCanvas(canvas, currentOutput);
    } else if (activeTab === 'diff') {
      diffView.render(canvas);
    } else {
      bitPlaneView.render(canvas);
    }
  }

  function switchTab(tab: LabTab): void {
    activeTab = tab;
    for (const [id, btn] of tabButtons.entries()) {
      btn.setAttribute('aria-selected', id === tab ? 'true' : 'false');
    }
    renderCurrentTab();
  }

  return {
    canvasPanel,
    sidePanel,
    showResult({ mode, original, output, stats, passphraseLabel, profileName }): void {
      currentMode = mode;
      currentOutput = output;
      diffView.setBuffers(original, output);
      bitPlaneView.setSource(output);
      statsPanel.update(stats);
      syncOpsecHint();

      dimsMeta.textContent = `${output.width} × ${output.height} · lossless PNG`;

      // Summary bar
      summaryFacts.textContent = '';
      const addFact = (label: string, val: string, mono = false) => {
        const s = document.createElement('span');
        const v = document.createElement('span');
        v.className = mono ? 'mono ink' : 'ink';
        v.textContent = val;
        s.append(document.createTextNode(`${label} `), v);
        summaryFacts.appendChild(s);
      };
      if (mode === 'mask') {
        addFact('Layer', `${stats.guestWidth ?? output.width}×${stats.guestHeight ?? output.height}`, true);
        addFact('Auth', 'unauthenticated');
      } else {
        addFact('Message', `${stats.payloadBytes} B`, true);
        addFact('Passphrase', passphraseLabel.toLowerCase());
      }
      addFact('Profile', profileName);

      // Status heading & contextual delivery copy
      statusTitle.textContent = '';
      const dot = document.createElement('span');
      if (mode === 'mask') {
        dot.className = 'dot dot--hollow';
        statusTitle.append(dot, document.createTextNode('Art layer embedded'));
        statusDesc.textContent =
          `Unauthenticated 2-bpp shadow layer embedded in ${stats.elapsedMs.toFixed(0)} ms. Not encrypted.`;
        dd1.textContent = 'Lossless pixel-identical PNG only (unauthenticated art feature).';
        dd2.textContent = 'Any JPEG recompression, resizing, or cropping.';
      } else if (stats.selfCheckPassed) {
        const q = stats.robustProfile === 'ROBUST_Q85' ? 85 : 80;
        dot.className = 'dot';
        statusTitle.append(dot, document.createTextNode('Self-check passed'));
        statusDesc.textContent = '';
        statusDesc.append(
          document.createTextNode(
            `The result went through a JPEG quality ${q}, 4:2:0 round trip and the message came back intact. `
          ),
          (() => {
            const ms = document.createElement('span');
            ms.className = 'mono';
            ms.textContent = `${stats.elapsedMs.toFixed(0)} ms`;
            return ms;
          })()
        );
        dd1.textContent = `JPEG quality ${q}, 4:2:0 chroma subsampling.`;
        dd2.textContent = `Cropping, resizing, screenshots, or recompression below quality ${q}.`;
      } else {
        dot.className = 'dot';
        statusTitle.append(dot, document.createTextNode('Ready to export'));
        statusDesc.textContent = '';
        statusDesc.append(
          document.createTextNode(
            `Embedded with ${MODE_CATALOG[mode].name} (${stats.protocolVersion.toUpperCase()}). `
          ),
          (() => {
            const ms = document.createElement('span');
            ms.className = 'mono';
            ms.textContent = `${stats.elapsedMs.toFixed(0)} ms`;
            return ms;
          })()
        );
        dd1.textContent = 'Lossless pixel-identical PNG only (spatial Capacity profile).';
        dd2.textContent = 'Any JPEG recompression, chat preview transcoding, cropping, or resizing.';
      }

      exportStatus.textContent = '';
      exportStatus.classList.add('hidden');
      detailsBtn.setAttribute('aria-expanded', 'false');
      detailsExtra.classList.add('hidden');

      canvasPanel.classList.remove('hidden');
      sidePanel.classList.remove('hidden');
      switchTab('result');

      const psnrText = Number.isFinite(stats.psnr) ? `${stats.psnr.toFixed(1)} dB` : 'infinite dB';
      liveStatus.textContent = `Embed complete (${stats.protocolVersion.toUpperCase()}) in ${stats.elapsedMs.toFixed(0)} milliseconds. PSNR ${psnrText}.`;
    },
    setActiveTab: switchTab,
    reset(): void {
      currentOutput = null;
      diffView.clear();
      bitPlaneView.clear();
      statsPanel.update(null);
      canvasPanel.classList.add('hidden');
      sidePanel.classList.add('hidden');
    }
  };
}
