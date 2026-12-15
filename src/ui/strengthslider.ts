import { SLIDER_MAX, SLIDER_MIN } from '../core/constants.ts';
import { MODE_CATALOG, type AttackMode } from '../core/types.ts';

export interface StrengthSliderHandle {
  element: HTMLElement;
  input: HTMLInputElement;
  sync(mode: AttackMode, value: number): void;
}

export function createStrengthSlider(
  onChange: (value: number) => void
): StrengthSliderHandle {
  const box = document.createElement('div');
  box.className = 'field hidden';
  box.dataset.testid = 'mode-slider-box';

  const header = document.createElement('div');
  header.className = 'field__top';

  const label = document.createElement('label');
  label.className = 'field__label';
  label.htmlFor = 'mode-strength-slider';

  const valueEl = document.createElement('span');
  valueEl.className = 'field__meta';
  valueEl.dataset.testid = 'mode-slider-value';

  header.append(label, valueEl);

  const input = document.createElement('input');
  input.type = 'range';
  input.className = 'range';
  input.id = 'mode-strength-slider';
  input.min = String(SLIDER_MIN);
  input.max = String(SLIDER_MAX);
  input.step = '1';
  input.value = '1';

  let currentUnit = '';

  input.addEventListener('input', () => {
    const num = Number(input.value);
    valueEl.textContent = currentUnit ? `${num} ${currentUnit}` : String(num);
    onChange(num);
  });

  box.append(header, input);

  return {
    element: box,
    input,
    sync(mode: AttackMode, value: number): void {
      const meta = MODE_CATALOG[mode];
      if (!meta.hasSlider) {
        box.classList.add('hidden');
        return;
      }
      box.classList.remove('hidden');
      currentUnit = meta.sliderUnit ?? '';
      label.textContent = `${meta.sliderLabel ?? 'Intensity'} (${SLIDER_MIN}–${SLIDER_MAX})`;
      const clamped = Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, Math.round(value)));
      input.value = String(clamped);
      valueEl.textContent = currentUnit ? `${clamped} ${currentUnit}` : String(clamped);
    }
  };
}
