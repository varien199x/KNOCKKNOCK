import { decodeAutoAsync, decodeStegoAsync } from '../core/decode/index.ts';
import {
  StegoError,
  type AttackMode,
  type ProtocolVersion,
  type RobustProfile,
  type StegoErrorCode,
  type StegoErrorDetails
} from '../core/types.ts';

export interface DecodeWorkerRequest {
  id: number;
  width: number;
  height: number;
  stegoBuffer: ArrayBuffer;
  /** 'auto' triggers unified VG v3 -> v2 -> v1 auto-detection (V3-DEEPWATER §5.1) */
  mode: AttackMode | 'auto';
  key: string;
  protocolVersion?: ProtocolVersion | 'auto';
}

export interface DecodeWorkerTextSuccess {
  id: number;
  ok: true;
  kind: 'text';
  mode: AttackMode;
  protocolVersion: ProtocolVersion;
  robustProfile?: RobustProfile;
  correctedSymbols?: number;
  authenticated: boolean;
  text: string;
  byteLength: number;
  elapsedMs: number;
}

export interface DecodeWorkerImageSuccess {
  id: number;
  ok: true;
  kind: 'image';
  mode: 'mask';
  protocolVersion: ProtocolVersion;
  authenticated: false;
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

self.onmessage = async (event: MessageEvent<DecodeWorkerRequest>): Promise<void> => {
  const req = event.data;
  try {
    const stego = {
      width: req.width,
      height: req.height,
      data: new Uint8ClampedArray(req.stegoBuffer)
    };
    const result =
      req.mode === 'auto'
        ? await decodeAutoAsync(stego, req.key, { protocolVersion: req.protocolVersion })
        : await decodeStegoAsync(stego, req.mode, req.key, {
            protocolVersion: req.protocolVersion
          });

    if (result.kind === 'image') {
      const imgBuf = result.image.data.buffer as ArrayBuffer;
      const msg: DecodeWorkerImageSuccess = {
        id: req.id,
        ok: true,
        kind: 'image',
        mode: 'mask',
        protocolVersion: result.protocolVersion,
        authenticated: false,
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
      protocolVersion: result.protocolVersion,
      robustProfile: result.robustProfile,
      correctedSymbols: result.correctedSymbols,
      authenticated: result.authenticated,
      text: result.text,
      byteLength: result.byteLength,
      elapsedMs: result.elapsedMs
    };
    self.postMessage(msg);
  } catch (err) {
    const stegoErr =
      err instanceof StegoError
        ? err
        : new StegoError('INVALID_IMAGE', err instanceof Error ? err.message : 'Decode failed');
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
