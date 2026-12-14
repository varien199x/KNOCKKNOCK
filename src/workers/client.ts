import { decodeStego } from '../core/decode/index.ts';
import { embedStego } from '../core/embed/index.ts';
import {
  StegoError,
  type AttackMode,
  type DecodeResult,
  type EmbedOptions,
  type EmbedResult,
  type PixelBuffer
} from '../core/types.ts';
import type { EmbedWorkerRequest, EmbedWorkerResponse } from './embed.worker.ts';
import type { DecodeWorkerRequest, DecodeWorkerResponse } from './decode.worker.ts';

let nextReqId = 1;
let embedWorker: Worker | null = null;
let decodeWorker: Worker | null = null;
let workersDisabled = false;

function nextFrameYield(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function getEmbedWorker(): Worker | null {
  if (workersDisabled || typeof Worker === 'undefined') return null;
  if (!embedWorker) {
    try {
      embedWorker = new Worker(new URL('./embed.worker.ts', import.meta.url), {
        type: 'module'
      });
    } catch {
      workersDisabled = true;
      return null;
    }
  }
  return embedWorker;
}

function getDecodeWorker(): Worker | null {
  if (workersDisabled || typeof Worker === 'undefined') return null;
  if (!decodeWorker) {
    try {
      decodeWorker = new Worker(new URL('./decode.worker.ts', import.meta.url), {
        type: 'module'
      });
    } catch {
      workersDisabled = true;
      return null;
    }
  }
  return decodeWorker;
}

/**
 * Runs embed in a Web Worker using transferable ArrayBuffers (keeps UI responsive < 1 frame),
 * with automatic graceful main-thread fallback if Workers are unavailable (§8, §10).
 */
export async function runEmbedAsync(
  cover: PixelBuffer,
  options: EmbedOptions
): Promise<EmbedResult> {
  const worker = getEmbedWorker();
  if (!worker) {
    await nextFrameYield();
    return embedStego(cover, options);
  }

  const id = nextReqId++;
  // Copy once before transfer so caller retains pristine cover for Forensic Diff & re-embeds
  const coverCopy = new Uint8ClampedArray(cover.data);
  const transferList: Transferable[] = [coverCopy.buffer];

  let guestCopy: Uint8ClampedArray<ArrayBuffer> | undefined;
  if (options.guest) {
    guestCopy = new Uint8ClampedArray(options.guest.data);
    transferList.push(guestCopy.buffer);
  }

  return new Promise<EmbedResult>((resolve, reject) => {
    const onMessage = (ev: MessageEvent<EmbedWorkerResponse>): void => {
      if (ev.data.id !== id) return;
      cleanup();
      if (ev.data.ok) {
        resolve({
          output: {
            width: ev.data.width,
            height: ev.data.height,
            data: new Uint8ClampedArray(ev.data.outputBuffer)
          },
          stats: ev.data.stats
        });
      } else {
        reject(new StegoError(ev.data.code, ev.data.message, ev.data.details));
      }
    };

    const onError = (): void => {
      cleanup();
      workersDisabled = true;
      embedWorker?.terminate();
      embedWorker = null;
      // Seamless fallback to main thread
      nextFrameYield()
        .then(() => resolve(embedStego(cover, options)))
        .catch(reject);
    };

    const cleanup = (): void => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    const payload: EmbedWorkerRequest = {
      id,
      width: cover.width,
      height: cover.height,
      coverBuffer: coverCopy.buffer,
      mode: options.mode,
      key: options.key,
      message: options.message,
      slider: options.slider,
      guestWidth: options.guest?.width,
      guestHeight: options.guest?.height,
      guestBuffer: guestCopy?.buffer
    };

    worker.postMessage(payload, transferList);
  });
}

/**
 * Runs decode in a Web Worker using transferable ArrayBuffers, with main-thread fallback.
 */
export async function runDecodeAsync(
  stego: PixelBuffer,
  mode: AttackMode,
  key: string
): Promise<DecodeResult> {
  const worker = getDecodeWorker();
  if (!worker) {
    await nextFrameYield();
    return decodeStego(stego, mode, key);
  }

  const id = nextReqId++;
  const stegoCopy = new Uint8ClampedArray(stego.data);

  return new Promise<DecodeResult>((resolve, reject) => {
    const onMessage = (ev: MessageEvent<DecodeWorkerResponse>): void => {
      if (ev.data.id !== id) return;
      cleanup();
      if (!ev.data.ok) {
        reject(new StegoError(ev.data.code, ev.data.message, ev.data.details));
        return;
      }
      if (ev.data.kind === 'image') {
        resolve({
          kind: 'image',
          mode: 'mask',
          image: {
            width: ev.data.width,
            height: ev.data.height,
            data: new Uint8ClampedArray(ev.data.imageBuffer)
          },
          elapsedMs: ev.data.elapsedMs
        });
      } else {
        resolve({
          kind: 'text',
          mode: ev.data.mode,
          text: ev.data.text,
          byteLength: ev.data.byteLength,
          elapsedMs: ev.data.elapsedMs
        });
      }
    };

    const onError = (): void => {
      cleanup();
      workersDisabled = true;
      decodeWorker?.terminate();
      decodeWorker = null;
      nextFrameYield()
        .then(() => resolve(decodeStego(stego, mode, key)))
        .catch(reject);
    };

    const cleanup = (): void => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);

    const payload: DecodeWorkerRequest = {
      id,
      width: stego.width,
      height: stego.height,
      stegoBuffer: stegoCopy.buffer,
      mode,
      key
    };

    worker.postMessage(payload, [stegoCopy.buffer]);
  });
}
