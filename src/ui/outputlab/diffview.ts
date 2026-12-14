import {
  DEFAULT_DIFF_GAIN,
  DIFF_DEBOUNCE_MS,
  DIFF_GAIN_MAX,
  DIFF_GAIN_MIN
} from '../../core/constants.ts';
import {
  computeBaseDiff,
  renderAmplifiedDiff,
  type CachedBaseDiff
} from '../../core/forensics/diff.ts';
import type { PixelBuffer } from '../../core/types.ts';
import { STRINGS } from '../../strings.ts';

export interface DiffViewHandle {
  controlsElement: HTMLElement;
  setBuffers(original: PixelBuffer, stego: PixelBuffer): void;
  render(canvas: HTMLCanvasElement): void;
  clear(): void;
}

export function createDiffView(
  onRenderRequested: () => void
): DiffViewHandle {
  const bar = document.createElement('div');
  bar.className = 'lab-subcontrols hidden';
  bar.dataset.testid = 'diff-controls';

  const sliderWrap = document.createElement('div');
  sliderWrap.style.display = 'flex';
  sliderWrap.style.alignItems = 'center';
  sliderWrap.style.gap = '0.75rem';
  sliderWrap.style.flex = '1';
  sliderWrap.style.minWidth = '200px';

  const label = document.createElement('label');
  label.htmlFor = 'diff-gain-slider';
  label.className = 'field-label';
  label.textContent = STRINGS.output.diffGainLabel;

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.id = 'diff-gain-slider';
  slider.min = String(DIFF_GAIN_MIN);
  slider.max = String(DIFF_GAIN_MAX);
  slider.step = '2';
  slider.value = String(DEFAULT_DIFF_GAIN);
  slider.style.maxWidth = '200px';

  const gainVal = document.createElement('span');
  gainVal.className = 'slider-value';
  gainVal.dataset.testid = 'diff-gain-value';
  gainVal.textContent = `×${DEFAULT_DIFF_GAIN}`;

  sliderWrap.append(label, slider, gainVal);

  const legend = document.createElement('div');
  legend.className = 'legend-line';
  legend.textContent = STRINGS.output.diffLegend;

  bar.append(sliderWrap, legend);

  let gain = DEFAULT_DIFF_GAIN;
  let cached: CachedBaseDiff | null = null;
  let scratch: Uint8ClampedArray | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  slider.addEventListener('input', () => {
    gain = Number(slider.value);
    gainVal.textContent = `×${gain}`;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      onRenderRequested();
    }, DIFF_DEBOUNCE_MS);
  });

  return {
    controlsElement: bar,
    setBuffers(original: PixelBuffer, stego: PixelBuffer): void {
      cached = computeBaseDiff(original, stego);
      scratch = null;
    },
    render(canvas: HTMLCanvasElement): void {
      if (!cached) return;
      const neededLen = cached.width * cached.height * 4;
      if (!scratch || scratch.length !== neededLen) {
        scratch = new Uint8ClampedArray(neededLen);
      }
      const rgba = renderAmplifiedDiff(cached, gain, scratch);
      canvas.width = cached.width;
      canvas.height = cached.height;
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
      if (!ctx) return;
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(rgba), cached.width, cached.height, {
          colorSpace: 'srgb'
        }),
        0,
        0
      );
      canvas.setAttribute(
        'aria-label',
        `Forensic amplified diff view at ${gain}x gain (red darkened, green brightened)`
      );
    },
    clear(): void {
      cached = null;
      scratch = null;
    }
  };
}
