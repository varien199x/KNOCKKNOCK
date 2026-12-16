import { MAX_DECODE_PIXELS, MAX_FILE_BYTES, MAX_WORKING_DIM } from '../core/constants.ts';
import { computeWorkingDimensions, flattenOpaqueRgba } from '../core/imageops/normalize.ts';
import { StegoError, type PixelBuffer } from '../core/types.ts';
import { STRINGS } from '../strings.ts';
import { decodeHeicBytes, HEIC_MIME_TYPES, isHeifMagic, isLikelyHeicFile } from './heic.ts';
import { createUploadIcon } from './icons.ts';

const ALLOWED_MIME_PREFIXES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  ...HEIC_MIME_TYPES
]);

const ALLOWED_EXTENSIONS = /\.(png|jpe?g|webp|avif|heic|heif)$/i;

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
  // AVIF / HEIC / HEIF: ....ftyp(avif|avis|heic|heix|hevc|hevx|mif1|msf1|...)
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis' || isHeifMagic(bytes)) {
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
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (!hasValidImageMagic(head)) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errUnsupportedType);
  }
}

async function canvasToPreviewUrl(canvas: HTMLCanvasElement, fallbackFile: File): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png');
  });
  return URL.createObjectURL(blob ?? fallbackFile);
}

async function decodeToCanvasSource(
  file: File
): Promise<{
  source: ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  width: number;
  height: number;
  needsCanvasPreview: boolean;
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
        needsCanvasPreview: false,
        cleanup: () => bitmap.close()
      };
    } catch {
      // Fall through to HTMLImageElement / HEIC WASM fallback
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
      needsCanvasPreview: false,
      cleanup: () => URL.revokeObjectURL(url)
    };
  } catch {
    URL.revokeObjectURL(url);
  }

  // Lazy-loaded local libheif WASM fallback for HEIC / HEIF in Chrome, Firefox, and Edge
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  if (!isLikelyHeicFile(file, head)) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const decoded = await decodeHeicBytes(rawBytes, MAX_DECODE_PIXELS);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = decoded.width;
  srcCanvas.height = decoded.height;
  const srcCtx = srcCanvas.getContext('2d', { colorSpace: 'srgb' });
  if (!srcCtx) {
    throw new StegoError('INVALID_IMAGE', STRINGS.ingest.errDecodeFailed);
  }
  srcCtx.putImageData(
    new ImageData(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height, {
      colorSpace: 'srgb'
    }),
    0,
    0
  );

  return {
    source: srcCanvas,
    width: decoded.width,
    height: decoded.height,
    needsCanvasPreview: true,
    cleanup: () => {
      srcCanvas.width = 0;
      srcCanvas.height = 0;
    }
  };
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

  const decoded = await decodeToCanvasSource(file);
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

    const previewUrl = decoded.needsCanvasPreview
      ? await canvasToPreviewUrl(canvas, file)
      : URL.createObjectURL(file);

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
  setBadge(text: string | null): void;
}

export function createDropzone(config: {
  id: string;
  title: string;
  hint: string;
  ariaLabel: string;
  compact?: boolean;
  showAlphaNote?: boolean;
  onFile: (file: File) => void;
}): DropzoneHandle {
  const wrapper = document.createElement('div');
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.flex = config.compact ? 'none' : '1 1 auto';
  wrapper.style.gap = '10px';
  wrapper.style.minWidth = '0';

  const zone = document.createElement('button');
  zone.type = 'button';
  zone.className = config.compact
    ? 'drop drop--sm'
    : 'drop brackets brackets--inside brackets--quiet';
  zone.dataset.testid = `${config.id}-dropzone`;

  if (config.compact) {
    const titleEl = document.createElement('span');
    titleEl.className = 'drop__title';
    titleEl.append(
      document.createTextNode(`${config.title}, or `),
      (() => {
        const b = document.createElement('span');
        b.className = 'drop__browse';
        b.textContent = 'browse';
        return b;
      })()
    );
    const hintEl = document.createElement('span');
    hintEl.className = 'drop__hint';
    hintEl.textContent = config.hint;
    zone.append(titleEl, hintEl);
  } else {
    const icon = createUploadIcon();
    const titleEl = document.createElement('span');
    titleEl.className = 'drop__title';
    titleEl.textContent = config.title;

    const sub = document.createElement('span');
    sub.className = 't-body';
    const browse = document.createElement('span');
    browse.className = 'drop__browse';
    browse.textContent = 'browse your files';
    sub.append(document.createTextNode('or '), browse);

    const hintEl = document.createElement('span');
    hintEl.className = 'drop__hint';
    hintEl.textContent = config.hint;

    zone.append(icon, titleEl, sub, hintEl);
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.id = `${config.id}-file-input`;
  input.className = 'sr-only';
  input.tabIndex = -1;
  input.accept = 'image/png,image/jpeg,image/webp,image/avif,image/heic,image/heif,.heic,.heif';
  input.setAttribute('aria-label', config.ariaLabel);

  // Loaded preview card (replaces dropzone cleanly while image is loaded)
  const loadedPanel = document.createElement('div');
  loadedPanel.className = config.compact ? 'panel hidden' : 'panel panel--grow hidden';

  const stage = document.createElement('div');
  stage.className = 'stage';
  if (config.compact) {
    stage.style.minHeight = '140px';
    stage.style.padding = '16px';
  }
  const shot = document.createElement('div');
  shot.className = config.compact ? 'shot shot--sm brackets' : 'shot brackets';
  const previewImg = document.createElement('img');
  previewImg.alt = config.ariaLabel;
  shot.appendChild(previewImg);
  stage.appendChild(shot);

  const filebar = document.createElement('div');
  filebar.className = 'filebar';
  filebar.dataset.testid = `${config.id}-loaded-info`;

  const nameEl = document.createElement('span');
  nameEl.className = 'filebar__name';
  const dimsEl = document.createElement('span');
  dimsEl.className = 'filebar__meta';

  const barEnd = document.createElement('div');
  barEnd.className = 'filebar__end';

  const badgeEl = document.createElement('span');
  badgeEl.className = 'badge hidden';

  const replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'btn-ghost';
  replaceBtn.textContent = 'Replace';
  replaceBtn.addEventListener('click', () => input.click());

  barEnd.append(badgeEl, replaceBtn);
  filebar.append(nameEl, dimsEl, barEnd);

  const alphaNote = document.createElement('p');
  alphaNote.className = 'fineprint';
  alphaNote.dataset.testid = `${config.id}-alpha-note`;
  alphaNote.textContent =
    'Transparency is flattened to opaque sRGB when the image loads. Alpha channel flattened; it never carries payload.';

  if (config.showAlphaNote !== false) {
    loadedPanel.append(stage, filebar, alphaNote);
  } else {
    loadedPanel.append(stage, filebar);
  }

  const errorBox = document.createElement('div');
  errorBox.className = 'inline-alert hidden';
  errorBox.setAttribute('role', 'alert');
  errorBox.dataset.testid = `${config.id}-error`;

  wrapper.append(zone, loadedPanel, input, errorBox);

  const triggerFile = (file: File | undefined): void => {
    if (!file) return;
    config.onFile(file);
  };

  zone.addEventListener('click', () => input.click());

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    triggerFile(file);
  });

  const bindDrag = (target: HTMLElement) => {
    target.addEventListener('dragenter', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add('is-dragover');
    });
    target.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add('is-dragover');
    });
    target.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('is-dragover');
    });
    target.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      triggerFile(file);
    });
  };

  bindDrag(zone);
  bindDrag(loadedPanel);

  let activePreviewUrl: string | null = null;

  return {
    element: wrapper,
    input,
    pulse(): void {
      zone.classList.remove('is-pulse');
      void zone.offsetWidth;
      zone.classList.add('is-pulse');
      setTimeout(() => zone.classList.remove('is-pulse'), 600);
    },
    showLoaded(info: IngestedImage | null): void {
      if (activePreviewUrl && activePreviewUrl !== info?.previewUrl) {
        URL.revokeObjectURL(activePreviewUrl);
      }
      if (!info) {
        activePreviewUrl = null;
        loadedPanel.classList.add('hidden');
        zone.classList.remove('hidden');
        return;
      }
      activePreviewUrl = info.previewUrl;
      previewImg.src = info.previewUrl;
      previewImg.alt = `Loaded image: ${info.fileName}`;
      nameEl.textContent = info.fileName;

      const sizeKb = (info.fileSize / 1024).toFixed(1);
      dimsEl.textContent = info.wasDownsampled
        ? `${info.originalWidth} × ${info.originalHeight} → ${info.buffer.width} × ${info.buffer.height} · ${sizeKb} KB`
        : `${info.buffer.width} × ${info.buffer.height} · ${sizeKb} KB`;

      alphaNote.textContent = info.wasDownsampled
        ? 'Resized locally to ≤ 1400 px. Alpha channel flattened to opaque sRGB; transparency never carries payload.'
        : 'Alpha channel flattened to opaque sRGB on ingest. Transparency never carries payload.';

      zone.classList.add('hidden');
      loadedPanel.classList.remove('hidden');
    },
    showError(message: string | null): void {
      if (!message) {
        errorBox.textContent = '';
        errorBox.classList.add('hidden');
      } else {
        errorBox.textContent = message;
        errorBox.classList.remove('hidden');
      }
    },
    setBadge(text: string | null): void {
      if (!text) {
        badgeEl.textContent = '';
        badgeEl.classList.add('hidden');
      } else {
        badgeEl.textContent = text;
        badgeEl.classList.remove('hidden');
      }
    }
  };
}
