import { describe, expect, it } from 'vitest';
import { createKeyedSlotCursor } from '../../src/core/codec/order.ts';
import { writeWireBitsToPlane } from '../../src/core/embed/bitplane-io.ts';
import { embedStego } from '../../src/core/embed/index.ts';
import { decodeStego } from '../../src/core/decode/index.ts';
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

describe('GATE-G: Malicious Input & Corrupted Bitstream Fuzzing (AC-08.2, AC-08.4, §9)', () => {
  it('distinguishes wrong mode, wrong key (magic mismatch), and corrupt length field', () => {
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

    // 3. Corrupt length field: valid magic "VG" with L = 0
    const badLenZero = makeNaturalCover(32, 32, 77);
    const headerZero = new Uint8Array([0x56, 0x47, 0x00, 0x00, 0x00]);
    writeWireBitsToPlane(
      badLenZero.data,
      headerZero,
      createKeyedSlotCursor(32, 32, 'k', 40),
      0
    );
    const lenZeroErr = expectTypedError(() => decodeStego(badLenZero, 'ghost', 'k'));
    expect(lenZeroErr.code).toBe('CORRUPT_LENGTH');

    // 4. Absurd length exceeding 5,000,000 cap (0xFFFFFF)
    const badLenHuge = makeNaturalCover(32, 32, 78);
    const headerHuge = new Uint8Array([0x56, 0x47, 0xff, 0xff, 0xff]);
    writeWireBitsToPlane(
      badLenHuge.data,
      headerHuge,
      createKeyedSlotCursor(32, 32, 'k', 40),
      0
    );
    const lenHugeErr = expectTypedError(() => decodeStego(badLenHuge, 'ghost', 'k'));
    expect(lenHugeErr.code).toBe('CORRUPT_LENGTH');

    // 5. Length within 5,000,000 but exceeding image capacity (truncated payload)
    const badLenTrunc = makeNaturalCover(16, 16, 79);
    const headerTrunc = new Uint8Array([0x56, 0x47, 0x00, 0x10, 0x00]); // 4096 bytes > 16*16*3/8
    writeWireBitsToPlane(
      badLenTrunc.data,
      headerTrunc,
      createKeyedSlotCursor(16, 16, 'k', 40),
      0
    );
    const truncErr = expectTypedError(() => decodeStego(badLenTrunc, 'ghost', 'k'));
    expect(truncErr.code).toBe('PAYLOAD_TRUNCATED');
  });

  it('rejects zeroed, tiny (< 40 bits), and malformed dimension buffers with typed errors only', () => {
    const zeroed: PixelBuffer = {
      width: 32,
      height: 32,
      data: new Uint8ClampedArray(32 * 32 * 4)
    };
    const modes: AttackMode[] = ['ghost', 'storm', 'edge', 'fringe', 'glitch'];
    for (const mode of modes) {
      const err = expectTypedError(() => decodeStego(zeroed, mode, 'any'));
      expect(err.code).toBe('MAGIC_MISMATCH');
    }

    // Tiny 3x3 image = 27 slots < 40 header bits
    const tiny = makeRandomCover(3, 3, 1);
    const tinyErr = expectTypedError(() => decodeStego(tiny, 'ghost', 'k'));
    expect(tinyErr.code).toBe('PAYLOAD_TRUNCATED');

    // Allocation guard: claimed > 40 MP rejected immediately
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
