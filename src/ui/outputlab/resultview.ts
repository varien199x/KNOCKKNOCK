import type { PixelBuffer } from '../../core/types.ts';

/**
 * Renders the exact embedded output pixels onto the display canvas.
 * Cosmetic scanline overlay is handled strictly via DOM CSS — never drawn onto pixels (§6.2).
 */
export function drawResultToCanvas(
  canvas: HTMLCanvasElement,
  output: PixelBuffer
): void {
  canvas.width = output.width;
  canvas.height = output.height;
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
  if (!ctx) return;
  const imgData = new ImageData(
    new Uint8ClampedArray(output.data),
    output.width,
    output.height,
    { colorSpace: 'srgb' }
  );
  ctx.putImageData(imgData, 0, 0);
  canvas.setAttribute(
    'aria-label',
    `Stego output image (${output.width} by ${output.height} pixels)`
  );
}
