import type { AttackMode, EmbedStats, PixelBuffer } from '../../core/types.ts';
import { STRINGS } from '../../strings.ts';
import { createDeliveryRulesCard } from '../deliveryrules.ts';
import { exportStegoPng } from '../exporter.ts';
import { createStatsPanel } from '../stats.ts';
import { createBitPlaneView } from './bitplaneview.ts';
import { createDiffView } from './diffview.ts';
import { drawResultToCanvas } from './resultview.ts';

export type LabTab = 'result' | 'diff' | 'bitplane';

export interface OutputLabHandle {
  element: HTMLElement;
  showResult(params: {
    mode: AttackMode;
    original: PixelBuffer;
    output: PixelBuffer;
    stats: EmbedStats;
  }): void;
  setActiveTab(tab: LabTab): void;
  reset(): void;
}

export function createOutputLab(config: {
  initialOpsecFilename: boolean;
  onOpsecFilenameChange: (enabled: boolean) => void;
}): OutputLabHandle {
  const section = document.createElement('section');
  section.className = 'panel hidden';
  section.setAttribute('aria-labelledby', 'output-lab-heading');
  section.dataset.testid = 'output-lab';

  const header = document.createElement('div');
  header.className = 'panel-header';

  const title = document.createElement('h2');
  title.id = 'output-lab-heading';
  title.className = 'panel-title';
  title.textContent = STRINGS.output.heading;

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'lab-tabs';
  tabsWrap.setAttribute('role', 'tablist');
  tabsWrap.setAttribute('aria-label', 'Output inspection views');

  const tabDefs: Array<{ id: LabTab; label: string }> = [
    { id: 'result', label: STRINGS.output.tabs.result },
    { id: 'diff', label: STRINGS.output.tabs.diff },
    { id: 'bitplane', label: STRINGS.output.tabs.bitplane }
  ];

  const tabButtons = new Map<LabTab, HTMLButtonElement>();
  for (const def of tabDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lab-tab';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', def.id === 'result' ? 'true' : 'false');
    btn.dataset.testid = `lab-tab-${def.id}`;
    btn.textContent = def.label;
    btn.addEventListener('click', () => switchTab(def.id));
    tabsWrap.appendChild(btn);
    tabButtons.set(def.id, btn);
  }

  header.append(title, tabsWrap);

  const stage = document.createElement('div');
  stage.className = 'lab-stage';

  const canvas = document.createElement('canvas');
  canvas.className = 'lab-canvas';
  canvas.dataset.testid = 'output-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Output Lab preview canvas');

  const scanlines = document.createElement('div');
  scanlines.className = 'scanline-overlay';
  scanlines.setAttribute('aria-hidden', 'true');
  scanlines.dataset.testid = 'scanline-overlay';

  stage.append(canvas, scanlines);

  const liveStatus = document.createElement('div');
  liveStatus.className = 'sr-only';
  liveStatus.setAttribute('aria-live', 'polite');

  let activeTab: LabTab = 'result';
  let currentMode: AttackMode = 'ghost';
  let currentOutput: PixelBuffer | null = null;
  let opsecFilename = config.initialOpsecFilename;

  const diffView = createDiffView(() => {
    if (activeTab === 'diff') {
      diffView.render(canvas);
    }
  });

  const bitPlaneView = createBitPlaneView(() => {
    if (activeTab === 'bitplane') {
      bitPlaneView.render(canvas);
    }
  });

  const statsPanel = createStatsPanel();

  const exportBar = document.createElement('div');
  exportBar.className = 'action-bar';

  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.className = 'primary-btn';
  exportBtn.dataset.testid = 'export-png-btn';
  exportBtn.textContent = STRINGS.output.exportCta;

  const opsecLabel = document.createElement('label');
  opsecLabel.className = 'checkbox-row';
  const opsecCheckbox = document.createElement('input');
  opsecCheckbox.type = 'checkbox';
  opsecCheckbox.id = 'opsec-filename-checkbox';
  opsecCheckbox.dataset.testid = 'opsec-filename-checkbox';
  opsecCheckbox.checked = opsecFilename;
  opsecCheckbox.addEventListener('change', () => {
    opsecFilename = opsecCheckbox.checked;
    config.onOpsecFilenameChange(opsecFilename);
  });
  opsecLabel.append(opsecCheckbox, document.createTextNode(STRINGS.output.opsecFilenameLabel));

  const exportStatus = document.createElement('span');
  exportStatus.className = 'panel-meta';
  exportStatus.dataset.testid = 'export-status';
  exportStatus.setAttribute('aria-live', 'polite');

  exportBtn.addEventListener('click', async () => {
    if (!currentOutput) return;
    exportBtn.disabled = true;
    try {
      const fileName = await exportStegoPng(currentOutput, currentMode, { opsecFilename });
      exportStatus.textContent = `EXPORTED: ${fileName}`;
    } catch (err) {
      exportStatus.textContent =
        err instanceof Error ? `Export failed: ${err.message}` : 'Export failed';
    } finally {
      exportBtn.disabled = false;
    }
  });

  exportBar.append(exportBtn, opsecLabel, exportStatus);

  const jpegWarning = document.createElement('div');
  jpegWarning.className = 'inline-notice';
  jpegWarning.dataset.testid = 'jpeg-warning';
  jpegWarning.textContent = STRINGS.output.jpegWarning;

  const deliveryCard = createDeliveryRulesCard('output-delivery-rules');

  section.append(
    header,
    stage,
    diffView.controlsElement,
    bitPlaneView.controlsElement,
    statsPanel.element,
    exportBar,
    jpegWarning,
    deliveryCard,
    liveStatus
  );

  function renderCurrentTab(): void {
    if (!currentOutput) return;
    scanlines.classList.toggle('hidden', activeTab !== 'result');
    diffView.controlsElement.classList.toggle('hidden', activeTab !== 'diff');
    bitPlaneView.controlsElement.classList.toggle('hidden', activeTab !== 'bitplane');

    if (activeTab === 'result') {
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
    element: section,
    showResult({ mode, original, output, stats }): void {
      currentMode = mode;
      currentOutput = output;
      diffView.setBuffers(original, output);
      bitPlaneView.setSource(output);
      statsPanel.update(stats);
      exportStatus.textContent = '';
      section.classList.remove('hidden');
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
      section.classList.add('hidden');
    }
  };
}
