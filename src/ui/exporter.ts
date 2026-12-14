import { EXPORT_REVOKE_DELAY_MS } from '../core/constants.ts';
import type { AttackMode, PixelBuffer } from '../core/types.ts';
import { STRINGS } from '../strings.ts';

/**
 * Encodes a PixelBuffer to a lossless PNG Blob using an offscreen sRGB 2D canvas
 * with zero visual overlays or scaling (§7.8, AC-07.2).
 */
export async function pixelBufferToPngBlob(buffer: PixelBuffer): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for PNG export');
  }
  const imageData = new ImageData(
    new Uint8ClampedArray(buffer.data),
    buffer.width,
    buffer.height,
    { colorSpace: 'srgb' }
  );
  ctx.putImageData(imageData, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('PNG serialization returned null blob'));
      } else {
        resolve(blob);
      }
    }, 'image/png');
  });
}

/**
 * Downloads the embedded PixelBuffer as a lossless PNG.
 *  - opsecFilename = true (default, A5): camera-style IMG_xxxx.png (zero mode/timestamp leak)
 *  - opsecFilename = false (lab mode): spectre_{mode}_{yyyymmdd_hhmmss}.png
 * Revokes object URL after 2 s (§7.8).
 */
export async function exportStegoPng(
  buffer: PixelBuffer,
  mode: AttackMode,
  options?: { opsecFilename?: boolean; customFilename?: string }
): Promise<string> {
  const blob = await pixelBufferToPngBlob(buffer);
  const useCoverStory = options?.opsecFilename ?? true;
  const filename =
    options?.customFilename ??
    (useCoverStory ? STRINGS.coverStoryFilename() : STRINGS.exportFilename(mode));
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.position = 'fixed';
  link.style.left = '-9999px';
  document.body.appendChild(link);
  link.click();

  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, EXPORT_REVOKE_DELAY_MS);
  return filename;
}
