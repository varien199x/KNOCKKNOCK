import sharp from 'sharp';
import type { PixelBuffer } from '../../src/core/types.ts';

export type IndependentJpegCodec = 'mozjpeg' | 'libjpeg';

/**
 * Transcodes an RGBA PixelBuffer through an independent native JPEG codec (sharp -> libvips/MozJPEG
 * or libjpeg-turbo) with explicit 4:2:0 chroma subsampling (V3-DEEPWATER §8).
 * Never uses our own encoder or browser Canvas JPEG!
 */
export async function transcodeJpegIndependent(
  input: PixelBuffer,
  quality: number,
  codec: IndependentJpegCodec = 'mozjpeg'
): Promise<PixelBuffer> {
  const rawRgb = Buffer.allocUnsafe(input.width * input.height * 3);
  const src = input.data;
  for (let p = 0, s = 0, d = 0; p < input.width * input.height; p++, s += 4, d += 3) {
    rawRgb[d] = src[s];
    rawRgb[d + 1] = src[s + 1];
    rawRgb[d + 2] = src[s + 2];
  }

  const jpegBytes = await sharp(rawRgb, {
    raw: { width: input.width, height: input.height, channels: 3 }
  })
    .jpeg({
      quality,
      chromaSubsampling: '4:2:0',
      mozjpeg: codec === 'mozjpeg',
      force: true
    })
    .toBuffer();

  const { data, info } = await sharp(jpegBytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)
  };
}
