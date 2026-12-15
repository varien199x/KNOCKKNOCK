import { extractBitPlane, type RgbChannel } from '../../core/forensics/bitplane.ts';
import { runPlane0ChiSquareTest } from '../../core/forensics/chisquare.ts';
import type { PixelBuffer } from '../../core/types.ts';

export interface BitPlaneViewHandle {
  controlsElement: HTMLElement;
  setSource(stego: PixelBuffer): void;
  render(canvas: HTMLCanvasElement): void;
  clear(): void;
}

const CHANNEL_NAMES = ['R', 'G', 'B'] as const;

export function createBitPlaneView(
  onRenderRequested: () => void
): BitPlaneViewHandle {
  const bar = document.createElement('div');
  bar.className = 'toolbar hidden';
  bar.dataset.testid = 'bitplane-controls';

  let channel: RgbChannel = 0;
  let bit = 0;
  let source: PixelBuffer | null = null;
  let scratch: Uint8ClampedArray | null = null;

  const chGroupWrap = document.createElement('div');
  chGroupWrap.className = 'toolbar__group';

  const chLabel = document.createElement('span');
  chLabel.className = 'toolbar__label';
  chLabel.id = 'bp-ch-label';
  chLabel.textContent = 'Channel';

  const chGroup = document.createElement('div');
  chGroup.className = 'seg seg--sm seg--pills';
  chGroup.setAttribute('role', 'group');
  chGroup.setAttribute('aria-labelledby', 'bp-ch-label');

  const chButtons: HTMLButtonElement[] = [];
  CHANNEL_NAMES.forEach((name, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg__item';
    btn.textContent = name;
    btn.dataset.testid = `bp-channel-${name}`;
    btn.setAttribute('aria-pressed', idx === channel ? 'true' : 'false');
    btn.addEventListener('click', () => {
      channel = idx as RgbChannel;
      chButtons.forEach((b, i) => b.setAttribute('aria-pressed', i === idx ? 'true' : 'false'));
      onRenderRequested();
    });
    chButtons.push(btn);
    chGroup.appendChild(btn);
  });
  chGroupWrap.append(chLabel, chGroup);

  const bitGroupWrap = document.createElement('div');
  bitGroupWrap.className = 'toolbar__group';

  const bitLabel = document.createElement('span');
  bitLabel.className = 'toolbar__label';
  bitLabel.id = 'bp-bit-label';
  bitLabel.textContent = 'Bit';

  const bitGroup = document.createElement('div');
  bitGroup.className = 'seg seg--sm seg--pills';
  bitGroup.setAttribute('role', 'group');
  bitGroup.setAttribute('aria-labelledby', 'bp-bit-label');

  const bitButtons: HTMLButtonElement[] = [];
  for (let b = 0; b <= 3; b++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg__item';
    btn.textContent = String(b);
    btn.dataset.testid = `bp-bit-${b}`;
    btn.setAttribute('aria-pressed', b === bit ? 'true' : 'false');
    btn.addEventListener('click', () => {
      bit = b;
      bitButtons.forEach((el, i) => el.setAttribute('aria-pressed', i === b ? 'true' : 'false'));
      onRenderRequested();
    });
    bitButtons.push(btn);
    bitGroup.appendChild(btn);
  }
  bitGroupWrap.append(bitLabel, bitGroup);

  const chiBadge = document.createElement('div');
  chiBadge.className = 'legend';
  const chiSpan = document.createElement('span');
  chiSpan.dataset.testid = 'bitplane-chisquare';
  chiBadge.appendChild(chiSpan);

  bar.append(chGroupWrap, bitGroupWrap, chiBadge);

  return {
    controlsElement: bar,
    setSource(stego: PixelBuffer): void {
      source = stego;
      scratch = null;
      channel = 0;
      bit = 0;
      chButtons.forEach((el, i) => el.setAttribute('aria-pressed', i === 0 ? 'true' : 'false'));
      bitButtons.forEach((el, i) => el.setAttribute('aria-pressed', i === 0 ? 'true' : 'false'));

      const scan = runPlane0ChiSquareTest(stego);
      chiSpan.textContent = `Plane 0 χ²: ${scan.classification} · p = ${scan.pValue.toFixed(3)}`;
    },
    render(canvas: HTMLCanvasElement): void {
      if (!source) return;
      const neededLen = source.data.length;
      if (!scratch || scratch.length !== neededLen) {
        scratch = new Uint8ClampedArray(neededLen);
      }
      const rgba = extractBitPlane(source, channel, bit, scratch);
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
      if (!ctx) return;
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(rgba), source.width, source.height, {
          colorSpace: 'srgb'
        }),
        0,
        0
      );
      canvas.setAttribute(
        'aria-label',
        `Bit plane inspector showing channel ${CHANNEL_NAMES[channel]} bit ${bit} as bilevel mask`
      );
    },
    clear(): void {
      source = null;
      scratch = null;
      chiSpan.textContent = '';
    }
  };
}
