import { WORKER_TIMEOUT_MS } from '../core/constants.ts';
import { decodeStegoAsync } from '../core/decode/index.ts';
import { embedStegoAsync } from '../core/embed/index.ts';
import {
  StegoError,
  type AttackMode,
  type DecodeOptions,
  type DecodeResult,
  type EmbedOptions,
  type EmbedResult,
  type PixelBuffer
} from '../core/types.ts';
import { STRINGS } from '../strings.ts';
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

export interface WatchdogWorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: string, listener: (ev: unknown) => void): void;
  removeEventListener(type: string, listener: (ev: unknown) => void): void;
  terminate(): void;
}

/**
 * Reusable worker RPC with a 30-second watchdog (E3).
 * If the worker hangs past timeoutMs, it is terminated cleanly and falls back or rejects
 * with StegoError('WORKER_TIMEOUT'), guaranteeing the UI never locks indefinitely.
 */
export function runWithWorkerWatchdog<T>(params: {
  worker: WatchdogWorkerLike;
  send: () => void;
  matchResponse: (data: unknown) => { done: true; value?: T; error?: StegoError } | { done: false };
  onTerminate: () => void;
  fallback?: () => Promise<T>;
  timeoutMs?: number;
}): Promise<T> {
  const timeoutMs = params.timeoutMs ?? WORKER_TIMEOUT_MS;

  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const cleanup = (): void => {
      clearTimeout(timer);
      params.worker.removeEventListener('message', onMessage);
      params.worker.removeEventListener('error', onError);
    };

    const failAndRecover = (reason: 'error' | 'timeout'): void => {
      if (settled) return;
      settled = true;
      cleanup();
      params.worker.terminate();
      params.onTerminate();
      if (params.fallback) {
        nextFrameYield().then(params.fallback).then(resolve, reject);
      } else {
        reject(
          new StegoError(
            reason === 'timeout' ? 'WORKER_TIMEOUT' : 'INVALID_IMAGE',
            reason === 'timeout' ? STRINGS.decode.errWorkerTimeout : 'Worker crashed'
          )
        );
      }
    };

    const onMessage = (ev: unknown): void => {
      const msgEvent = ev as MessageEvent;
      const res = params.matchResponse(msgEvent.data);
      if (!res.done) return;
      if (settled) return;
      settled = true;
      cleanup();
      if (res.error) {
        reject(res.error);
      } else {
        resolve(res.value as T);
      }
    };

    const onError = (): void => failAndRecover('error');
    const timer = setTimeout(() => failAndRecover('timeout'), timeoutMs);

    params.worker.addEventListener('message', onMessage);
    params.worker.addEventListener('error', onError);
    params.send();
  });
}

/**
 * Runs embed in a Web Worker using transferable ArrayBuffers + 30 s watchdog (E3),
 * with automatic graceful main-thread fallback if Workers are unavailable or stall.
 */
export async function runEmbedAsync(
  cover: PixelBuffer,
  options: EmbedOptions,
  timeoutMs: number = WORKER_TIMEOUT_MS
): Promise<EmbedResult> {
  const worker = getEmbedWorker();
  if (!worker) {
    await nextFrameYield();
    return embedStegoAsync(cover, options);
  }

  const id = nextReqId++;
  const coverCopy = new Uint8ClampedArray(cover.data);
  const transferList: Transferable[] = [coverCopy.buffer];

  let guestCopy: Uint8ClampedArray<ArrayBuffer> | undefined;
  if (options.guest) {
    guestCopy = new Uint8ClampedArray(options.guest.data);
    transferList.push(guestCopy.buffer);
  }

  return runWithWorkerWatchdog<EmbedResult>({
    worker,
    timeoutMs,
    onTerminate: () => {
      workersDisabled = true;
      embedWorker = null;
    },
    fallback: () => embedStegoAsync(cover, options),
    send: () => {
      const payload: EmbedWorkerRequest = {
        id,
        width: cover.width,
        height: cover.height,
        coverBuffer: coverCopy.buffer,
        mode: options.mode,
        key: options.key,
        message: options.message,
        slider: options.slider,
        protocolVersion: options.protocolVersion,
        guestWidth: options.guest?.width,
        guestHeight: options.guest?.height,
        guestBuffer: guestCopy?.buffer
      };
      worker.postMessage(payload, transferList);
    },
    matchResponse: (raw) => {
      const data = raw as EmbedWorkerResponse;
      if (data.id !== id) return { done: false };
      if (data.ok) {
        return {
          done: true,
          value: {
            output: {
              width: data.width,
              height: data.height,
              data: new Uint8ClampedArray(data.outputBuffer)
            },
            stats: data.stats
          }
        };
      }
      return {
        done: true,
        error: new StegoError(data.code, data.message, data.details)
      };
    }
  });
}

/**
 * Runs decode in a Web Worker using transferable ArrayBuffers + 30 s watchdog (E3),
 * with automatic main-thread fallback.
 */
export async function runDecodeAsync(
  stego: PixelBuffer,
  mode: AttackMode,
  key: string,
  options: DecodeOptions = {},
  timeoutMs: number = WORKER_TIMEOUT_MS
): Promise<DecodeResult> {
  const worker = getDecodeWorker();
  if (!worker) {
    await nextFrameYield();
    return decodeStegoAsync(stego, mode, key, options);
  }

  const id = nextReqId++;
  const stegoCopy = new Uint8ClampedArray(stego.data);

  return runWithWorkerWatchdog<DecodeResult>({
    worker,
    timeoutMs,
    onTerminate: () => {
      workersDisabled = true;
      decodeWorker = null;
    },
    fallback: () => decodeStegoAsync(stego, mode, key, options),
    send: () => {
      const payload: DecodeWorkerRequest = {
        id,
        width: stego.width,
        height: stego.height,
        stegoBuffer: stegoCopy.buffer,
        mode,
        key,
        protocolVersion: options.protocolVersion
      };
      worker.postMessage(payload, [stegoCopy.buffer]);
    },
    matchResponse: (raw) => {
      const data = raw as DecodeWorkerResponse;
      if (data.id !== id) return { done: false };
      if (!data.ok) {
        return {
          done: true,
          error: new StegoError(data.code, data.message, data.details)
        };
      }
      if (data.kind === 'image') {
        return {
          done: true,
          value: {
            kind: 'image',
            mode: 'mask',
            protocolVersion: data.protocolVersion,
            authenticated: false,
            image: {
              width: data.width,
              height: data.height,
              data: new Uint8ClampedArray(data.imageBuffer)
            },
            elapsedMs: data.elapsedMs
          }
        };
      }
      return {
        done: true,
        value: {
          kind: 'text',
          mode: data.mode,
          protocolVersion: data.protocolVersion,
          authenticated: data.authenticated,
          text: data.text,
          byteLength: data.byteLength,
          elapsedMs: data.elapsedMs
        }
      };
    }
  });
}
