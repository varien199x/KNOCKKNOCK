import { describe, expect, it } from 'vitest';
import { createKeyedSlotCursor } from '../../src/core/codec/order.ts';
import { xorMask } from '../../src/core/codec/mask.ts';
import { writeWireBitsToPlane } from '../../src/core/embed/bitplane-io.ts';
import { embedStego } from '../../src/core/embed/index.ts';
import { decodeStego, decodeStegoAsync } from '../../src/core/decode/index.ts';
import { StegoError, type AttackMode, type PixelBuffer } from '../../src/core/types.ts';
import { makeNaturalCover, makeRandomCover } from '../helpers/synthetic.ts';

function expectTypedError(fn: () => unknown): StegoError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(StegoError);
    return err as StegoError;
  }
  throw new Error('Expected StegoError to be thrown');
}

describe('GATE-G: Malicious Input & Corrupted Bitstream Fuzzing (AC-08.2, AC-08.4, E4, §9)', () => {
  it('distinguishes wrong mode, magic mismatch, corrupt length, truncated payload, and invalid UTF-8 cleanly', () => {
    const cover = makeNaturalCover(64, 64, 42);
    const fringe = embedStego(cover, {
      mode: 'fringe',
      key: 'correct-key',
      message: 'Secret inside Spectral Fringe plane 2'
    });

    // 1. Wrong mode (right key, decoding plane-2 Fringe with plane-0 Ghost)
    const wrongModeErr = expectTypedError(() =>
      decodeStego(fringe.output, 'ghost', 'correct-key')
    );
    expect(wrongModeErr.code).toBe('WRONG_MODE');
    expect(wrongModeErr.details.detectedMode).toBe('fringe');
    expect(wrongModeErr.message.toLowerCase()).toContain('wrong mode');

    // 2. Wrong key (magic mismatch)
    const wrongKeyErr = expectTypedError(() =>
      decodeStego(fringe.output, 'fringe', 'wrong-key')
    );
    expect(wrongKeyErr.code).toBe('MAGIC_MISMATCH');
    expect(wrongKeyErr.message.toLowerCase()).toContain('magic mismatch');

    // 3. Corrupt length field: valid magic "VG" with L = 0 -> CORRUPT_LENGTH
    const badLenZero = makeNaturalCover(32, 32, 77);
    writeWireBitsToPlane(
      badLenZero.data,
      new Uint8Array([0x56, 0x47, 0x00, 0x00, 0x00]),
      createKeyedSlotCursor(32, 32, 'k', 40),
      0
    );
    const lenZeroErr = expectTypedError(() => decodeStego(badLenZero, 'ghost', 'k'));
    expect(lenZeroErr.code).toBe('CORRUPT_LENGTH');
    expect(lenZeroErr.message.toLowerCase()).toContain('corrupt length');

    // 4. Absurd length exceeding 5,000,000 cap (0xFFFFFF) -> CORRUPT_LENGTH
    const badLenHuge = makeNaturalCover(32, 32, 78);
    writeWireBitsToPlane(
      badLenHuge.data,
      new Uint8Array([0x56, 0x47, 0xff, 0xff, 0xff]),
      createKeyedSlotCursor(32, 32, 'k', 40),
      0
    );
    const lenHugeErr = expectTypedError(() => decodeStego(badLenHuge, 'ghost', 'k'));
    expect(lenHugeErr.code).toBe('CORRUPT_LENGTH');

    // 5. Length exceeding image capacity -> PAYLOAD_TRUNCATED with distinct truncation message (E4)
    const badLenTrunc = makeNaturalCover(16, 16, 79);
    writeWireBitsToPlane(
      badLenTrunc.data,
      new Uint8Array([0x56, 0x47, 0x00, 0x10, 0x00]),
      createKeyedSlotCursor(16, 16, 'k', 40),
      0
    );
    const truncErr = expectTypedError(() => decodeStego(badLenTrunc, 'ghost', 'k'));
    expect(truncErr.code).toBe('PAYLOAD_TRUNCATED');
    expect(truncErr.message.toLowerCase()).toContain('truncated');

    // 6. Valid header + invalid UTF-8 payload bytes -> INVALID_UTF8 (NOT CORRUPT_LENGTH, E4)
    const badUtf8Img = makeNaturalCover(32, 32, 80);
    const invalidUtf8Cipher = xorMask(new Uint8Array([0xff, 0xfe, 0x80, 0x80]), 'k');
    const wire = new Uint8Array([0x56, 0x47, 0x00, 0x00, 0x04, ...invalidUtf8Cipher]);
    writeWireBitsToPlane(badUtf8Img.data, wire, createKeyedSlotCursor(32, 32, 'k', wire.length * 8), 0);
    const utf8Err = expectTypedError(() => decodeStego(badUtf8Img, 'ghost', 'k'));
    expect(utf8Err.code).toBe('INVALID_UTF8');
    expect(utf8Err.message.toLowerCase()).toContain('utf-8');
  });

  it('rejects zeroed, tiny (< 40 bits), and malformed dimension buffers with typed errors only', async () => {
    const zeroed: PixelBuffer = {
      width: 32,
      height: 32,
      data: new Uint8ClampedArray(32 * 32 * 4)
    };
    const modes: AttackMode[] = ['ghost', 'storm', 'edge', 'fringe', 'glitch'];
    for (const mode of modes) {
      const err = expectTypedError(() => decodeStego(zeroed, mode, 'any'));
      expect(err.code).toBe('MAGIC_MISMATCH');

      await expect(
        decodeStegoAsync(zeroed, mode, 'any', { kdfIterations: 1000 })
      ).rejects.toSatisfy((e: unknown) => e instanceof StegoError && e.code === 'AUTH_FAILED');
    }

    const tiny = makeRandomCover(3, 3, 1);
    const tinyErr = expectTypedError(() => decodeStego(tiny, 'ghost', 'k'));
    expect(tinyErr.code).toBe('PAYLOAD_TRUNCATED');

    const bombErr = expectTypedError(() =>
      decodeStego({ width: 8000, height: 6000, data: new Uint8ClampedArray(0) }, 'ghost', 'k')
    );
    expect(bombErr.code).toBe('INVALID_IMAGE');
  });

  it('fuzzes 500 random corrupted bitstreams without unhandled throws', () => {
    const modes: AttackMode[] = ['ghost', 'storm', 'edge', 'fringe', 'glitch'];
    for (let i = 0; i < 500; i++) {
      const mode = modes[i % modes.length];
      const img = makeRandomCover(24, 24, 30000 + i);
      try {
        decodeStego(img, mode, `fuzz-${i}`);
      } catch (err) {
        expect(err).toBeInstanceOf(StegoError);
      }
    }
  });
});
