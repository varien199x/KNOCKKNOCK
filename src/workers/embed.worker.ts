import { embedStegoAsync } from '../core/embed/index.ts';
import {
  StegoError,
  type AttackMode,
  type EmbedStats,
  type ProtocolVersion,
  type RobustProfile,
  type StegoErrorCode,
  type StegoErrorDetails
} from '../core/types.ts';

export interface EmbedWorkerRequest {
  id: number;
  width: number;
  height: number;
  coverBuffer: ArrayBuffer;
  mode: AttackMode;
  key: string;
  message?: string;
  slider?: number;
  robustProfile?: RobustProfile;
  protocolVersion?: ProtocolVersion;
  guestWidth?: number;
  guestHeight?: number;
  guestBuffer?: ArrayBuffer;
}

export interface EmbedWorkerSuccessResponse {
  id: number;
  ok: true;
  width: number;
  height: number;
  outputBuffer: ArrayBuffer;
  stats: EmbedStats;
}

export interface EmbedWorkerErrorResponse {
  id: number;
  ok: false;
  code: StegoErrorCode;
  message: string;
  details: StegoErrorDetails;
}

export type EmbedWorkerResponse = EmbedWorkerSuccessResponse | EmbedWorkerErrorResponse;

self.onmessage = async (event: MessageEvent<EmbedWorkerRequest>): Promise<void> => {
  const req = event.data;
  try {
    const cover = {
      width: req.width,
      height: req.height,
      data: new Uint8ClampedArray(req.coverBuffer)
    };
    const guest =
      req.guestBuffer && req.guestWidth && req.guestHeight
        ? {
            width: req.guestWidth,
            height: req.guestHeight,
            data: new Uint8ClampedArray(req.guestBuffer)
          }
        : undefined;

    const result = await embedStegoAsync(cover, {
      mode: req.mode,
      key: req.key,
      message: req.message,
      slider: req.slider,
      robustProfile: req.robustProfile,
      protocolVersion: req.protocolVersion,
      guest
    });

    const outBuf = result.output.data.buffer as ArrayBuffer;
    const msg: EmbedWorkerSuccessResponse = {
      id: req.id,
      ok: true,
      width: result.output.width,
      height: result.output.height,
      outputBuffer: outBuf,
      stats: result.stats
    };
    self.postMessage(msg, { transfer: [outBuf] });
  } catch (err) {
    const stegoErr =
      err instanceof StegoError
        ? err
        : new StegoError('INVALID_IMAGE', err instanceof Error ? err.message : 'Embed failed');
    const msg: EmbedWorkerErrorResponse = {
      id: req.id,
      ok: false,
      code: stegoErr.code,
      message: stegoErr.message,
      details: stegoErr.details
    };
    self.postMessage(msg);
  }
};
