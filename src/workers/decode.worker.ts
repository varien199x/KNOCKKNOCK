import { decodeStego } from '../core/decode/index.ts';
import { StegoError, type AttackMode, type StegoErrorCode, type StegoErrorDetails } from '../core/types.ts';

export interface DecodeWorkerRequest {
  id: number;
  width: number;
  height: number;
  stegoBuffer: ArrayBuffer;
  mode: AttackMode;
  key: string;
}

export interface DecodeWorkerTextSuccess {
  id: number;
  ok: true;
  kind: 'text';
  mode: AttackMode;
  text: string;
  byteLength: number;
  elapsedMs: number;
}

export interface DecodeWorkerImageSuccess {
  id: number;
  ok: true;
  kind: 'image';
  mode: 'mask';
  width: number;
  height: number;
  imageBuffer: ArrayBuffer;
  elapsedMs: number;
}

export interface DecodeWorkerError {
  id: number;
  ok: false;
  code: StegoErrorCode;
  message: string;
  details: StegoErrorDetails;
}

export type DecodeWorkerResponse =
  | DecodeWorkerTextSuccess
  | DecodeWorkerImageSuccess
  | DecodeWorkerError;

self.onmessage = (event: MessageEvent<DecodeWorkerRequest>): void => {
  const req = event.data;
  try {
    const stego = {
      width: req.width,
      height: req.height,
      data: new Uint8ClampedArray(req.stegoBuffer)
    };
    const result = decodeStego(stego, req.mode, req.key);

    if (result.kind === 'image') {
      const imgBuf = result.image.data.buffer as ArrayBuffer;
      const msg: DecodeWorkerImageSuccess = {
        id: req.id,
        ok: true,
        kind: 'image',
        mode: 'mask',
        width: result.image.width,
        height: result.image.height,
        imageBuffer: imgBuf,
        elapsedMs: result.elapsedMs
      };
      self.postMessage(msg, { transfer: [imgBuf] });
      return;
    }

    const msg: DecodeWorkerTextSuccess = {
      id: req.id,
      ok: true,
      kind: 'text',
      mode: result.mode,
      text: result.text,
      byteLength: result.byteLength,
      elapsedMs: result.elapsedMs
    };
    self.postMessage(msg);
  } catch (err) {
    const stegoErr =
      err instanceof StegoError
        ? err
        : new StegoError('CORRUPT_LENGTH', err instanceof Error ? err.message : 'Decode failed');
    const msg: DecodeWorkerError = {
      id: req.id,
      ok: false,
      code: stegoErr.code,
      message: stegoErr.message,
      details: stegoErr.details
    };
    self.postMessage(msg);
  }
};
