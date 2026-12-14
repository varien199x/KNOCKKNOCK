import { MAX_DECODE_PIXELS, MAX_FILE_BYTES, MAX_WORKING_DIM } from '../core/constants.ts';
import { computeWorkingDimensions, flattenOpaqueRgba } from '../core/imageops/normalize.ts';
import { StegoError, type PixelBuffer } from '../core/types.ts';
import { STRINGS } from '../strings.ts';

const ALLOWED_MIME_PREFIXES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif'
]);

const ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp|avif)$/i;

export interface IngestedImage {
  fileName: string;
  fileSize: number;
  originalWidth: number;
  originalHeight: number;
  wasDownsampled: boolean;
  buffer: PixelBuffer;
  previewUrl: string;
}

function hasValidImageMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true;
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  // AVIF / HEIF: ....ftyp(avif|avis|mif1)
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return true;
    }
  }
  return false;
}

export async function validateImageFile(file: File): Promise<void> {
  if (file.size > MAX_FILE_BYTES) {
    throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooLarge);
  }
  const hasAllowedMime = file.type ? ALLOWED_MIME_PREFIXES.has(file.type.toLowerCase()) : false;
  const hasAllowedExt = ALLOWED_EXTENSIONS.test(file.name);
  if (hasAllowedMime || hasAllowedExt) {
    return;
  }
  // Sniff magic bytes to support valid extensionless image files (e.g., mobile shares, temp downloads)
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!hasValidImageMagic(head)) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errUnsupportedType);
  }
}

async function decodeToBitmapOrImage(
  file: File
): Promise<{
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        colorSpaceConversion: 'default',
        premultiplyAlpha: 'none'
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close()
      };
    } catch {
      // Fall through to HTMLImageElement fallback
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url)
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }
}

/**
 * Loads, validates, sRGB-normalizes, and optionally downsamples a user image file.
 * - Cover mode: downsamples longest side to <= MAX_WORKING_DIM (1400 px) and flattens alpha.
 * - Decode mode: preserves exact native dimensions (never downsamples!) so LSBs stay intact.
 */
export async function ingestImageFile(
  file: File,
  options: { downsample: boolean; maxDim?: number }
): Promise<IngestedImage> {
  await validateImageFile(file);

  const decoded = await decodeToBitmapOrImage(file);
  try {
    const originalWidth = decoded.width;
    const originalHeight = decoded.height;

    if (originalWidth <= 0 || originalHeight <= 0) {
      throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
    }
    if (originalWidth * originalHeight > MAX_DECODE_PIXELS) {
      throw new StegoError('IMAGE_TOO_LARGE', STRINGS.ingest.errTooManyPixels);
    }

    let targetW = originalWidth;
    let targetH = originalHeight;
    let wasDownsampled = false;

    if (options.downsample) {
      const dims = computeWorkingDimensions(
        originalWidth,
        originalHeight,
        options.maxDim ?? MAX_WORKING_DIM
      );
      targetW = dims.width;
      targetH = dims.height;
      wasDownsampled = dims.wasDownsampled;
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', {
      colorSpace: 'srgb',
      willReadFrequently: true
    });
    if (!ctx) {
      throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
    }

    // Fill opaque black under cover images before draw so transparent regions flatten cleanly
    if (options.downsample) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);
    const imgData = ctx.getImageData(0, 0, targetW, targetH, { colorSpace: 'srgb' });

    const buffer: PixelBuffer = options.downsample
      ? flattenOpaqueRgba({ width: targetW, height: targetH, data: imgData.data })
      : { width: targetW, height: targetH, data: new Uint8ClampedArray(imgData.data) };

    const previewUrl = URL.createObjectURL(file);

    return {
      fileName: file.name,
      fileSize: file.size,
      originalWidth,
      originalHeight,
      wasDownsampled,
      buffer,
      previewUrl
    };
  } finally {
    decoded.cleanup();
  }
}

export interface DropzoneHandle {
  element: HTMLElement;
  input: HTMLInputElement;
  pulse(): void;
  showLoaded(info: IngestedImage | null): void;
  showError(message: string | null): void;
}

export function createDropzone(config: {
  id: string;
  title: string;
  hint: string;
  ariaLabel: string;
  onFile: (file: File) => void;
}): DropzoneHandle {
  const wrapper = document.createElement('div');
  wrapper.className = 'dropzone-wrap';

  const zone = document.createElement('div');
  zone.className = 'dropzone';
  zone.setAttribute('role', 'button');
  zone.setAttribute('tabindex', '0');
  zone.dataset.testid = `${config.id}-dropzone`;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('dropzone-icon');
  const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path1.setAttribute('d', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4');
  const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  path2.setAttribute('points', '17 8 12 3 7 8');
  const path3 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  path3.setAttribute('x1', '12');
  path3.setAttribute('y1', '3');
  path3.setAttribute('x2', '12');
  path3.setAttribute('y2', '15');
  svg.append(path1, path2, path3);

  const titleEl = document.createElement('div');
  titleEl.className = 'dropzone-title';
  titleEl.textContent = config.title;

  const hintEl = document.createElement('div');
  hintEl.className = 'dropzone-hint';
  hintEl.textContent = config.hint;

  const input = document.createElement('input');
  input.type = 'file';
  input.id = `${config.id}-file-input`;
  input.className = 'dropzone-input';
  input.tabIndex = -1;
  input.accept = 'image/png,image/jpeg,image/webp,image/avif';
  input.setAttribute('aria-label', config.ariaLabel);

  zone.append(svg, titleEl, hintEl);

  const loadedBar = document.createElement('div');
  loadedBar.className = 'loaded-file-bar hidden';
  loadedBar.dataset.testid = `${config.id}-loaded-info`;

  const errorBox = document.createElement('div');
  errorBox.className = 'inline-error hidden';
  errorBox.setAttribute('role', 'alert');
  errorBox.dataset.testid = `${config.id}-error`;

  wrapper.append(zone, input, loadedBar, errorBox);

  const triggerFile = (file: File | undefined): void => {
    if (!file) return;
    config.onFile(file);
  };

  zone.addEventListener('click', (e) => {
    if (e.target !== input) {
      input.click();
    }
  });

  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    triggerFile(file);
  });

  zone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.add('is-dragover');
  });

  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.add('is-dragover');
  });

  zone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('is-dragover');
  });

  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    triggerFile(file);
  });

  let activePreviewUrl: string | null = null;

  return {
    element: wrapper,
    input,
    pulse(): void {
      zone.classList.remove('pulse-attention');
      void zone.offsetWidth;
      zone.classList.add('pulse-attention');
    },
    showLoaded(info: IngestedImage | null): void {
      if (activePreviewUrl && activePreviewUrl !== info?.previewUrl) {
        URL.revokeObjectURL(activePreviewUrl);
      }
      loadedBar.textContent = '';
      if (!info) {
        activePreviewUrl = null;
        loadedBar.classList.add('hidden');
        return;
      }
      activePreviewUrl = info.previewUrl;
      loadedBar.classList.remove('hidden');

      const thumb = document.createElement('img');
      thumb.className = 'loaded-thumb';
      thumb.src = info.previewUrl;
      thumb.alt = `Preview of ${info.fileName}`;

      const meta = document.createElement('div');
      meta.className = 'loaded-meta';

      const nameEl = document.createElement('div');
      nameEl.className = 'loaded-name';
      nameEl.textContent = info.fileName;

      const dimsEl = document.createElement('div');
      dimsEl.className = 'loaded-dims';
      const origText = `Original: ${info.originalWidth}×${info.originalHeight}`;
      const workText = `Working: ${info.buffer.width}×${info.buffer.height}`;
      const sizeKb = (info.fileSize / 1024).toFixed(1);
      dimsEl.textContent = info.wasDownsampled
        ? `${origText} → ${workText} (downsampled) | ${sizeKb} KB`
        : `${origText} | ${workText} | ${sizeKb} KB`;

      const alphaNote = document.createElement('div');
      alphaNote.className = 'loaded-dims';
      alphaNote.dataset.testid = `${config.id}-alpha-note`;
      alphaNote.textContent = info.wasDownsampled
        ? `Working copy capped at <= 1400 px. ${STRINGS.ingest.alphaFlattenedNote}`
        : STRINGS.ingest.alphaFlattenedNote;

      const replaceBtn = document.createElement('button');
      replaceBtn.type = 'button';
      replaceBtn.className = 'secondary-btn';
      replaceBtn.textContent = 'REPLACE';
      replaceBtn.addEventListener('click', () => input.click());

      meta.append(nameEl, dimsEl, alphaNote);
      loadedBar.append(thumb, meta, replaceBtn);
    },
    showError(message: string | null): void {
      if (!message) {
        errorBox.textContent = '';
        errorBox.classList.add('hidden');
      } else {
        errorBox.textContent = message;
        errorBox.classList.remove('hidden');
      }
    }
  };
}
