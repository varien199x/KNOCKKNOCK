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
  bar.className = 'toolbar hidden';
  bar.dataset.testid = 'diff-controls';

  const sliderWrap = document.createElement('div');
  sliderWrap.className = 'toolbar__group';
  sliderWrap.style.flex = '1 1 220px';
  sliderWrap.style.maxWidth = '320px';

  const label = document.createElement('label');
  label.htmlFor = 'diff-gain-slider';
  label.className = 'toolbar__label';
  label.textContent = 'Gain';

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.className = 'range';
  slider.id = 'diff-gain-slider';
  slider.min = String(DIFF_GAIN_MIN);
  slider.max = String(DIFF_GAIN_MAX);
  slider.step = '2';
  slider.value = String(DEFAULT_DIFF_GAIN);

  const gainVal = document.createElement('span');
  gainVal.className = 't-call';
  gainVal.style.minWidth = '34px';
  gainVal.dataset.testid = 'diff-gain-value';
  gainVal.textContent = `×${DEFAULT_DIFF_GAIN}`;

  sliderWrap.append(label, slider, gainVal);

  const legend = document.createElement('div');
  legend.className = 'legend';

  const makeLegendItem = (color: string | null, text: string): HTMLSpanElement => {
    const s = document.createElement('span');
    if (color) {
      const b = document.createElement('b');
      b.style.background = color;
      s.appendChild(b);
    }
    s.appendChild(document.createTextNode(text));
    return s;
  };

  legend.append(
    makeLegendItem('#ff4d5a', 'Darkened'),
    makeLegendItem('#22d3a6', 'Brightened'),
    makeLegendItem(null, 'Base luminance suppressed')
  );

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
        `Amplified diff view at ${gain}x gain (red darkened, green brightened)`
      );
    },
    clear(): void {
      cached = null;
      scratch = null;
    }
  };
}
