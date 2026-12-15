import { describe, expect, it, vi } from 'vitest';
import { chacha20Block } from '../../src/core/crypto/chacha20.ts';
import { encryptVg2 } from '../../src/core/crypto/v2.ts';
import { encodeUtf8 } from '../../src/core/codec/header.ts';
import { createChaCha20SlotCursor, createVg2SaltPlacement } from '../../src/core/codec/order.ts';
import { embedStego, embedStegoAsync } from '../../src/core/embed/index.ts';
import { decodeStegoAsync } from '../../src/core/decode/index.ts';
import { StegoError, type AttackMode } from '../../src/core/types.ts';
import {
  getDefaultPrefs,
  loadPrefs,
  savePrefs,
  STORAGE_KEY
} from '../../src/state/store.ts';
import { STRINGS } from '../../src/strings.ts';
import { runWithWorkerWatchdog, type WatchdogWorkerLike } from '../../src/workers/client.ts';
import { makeNaturalCover } from '../helpers/synthetic.ts';

describe('VG v2 Authenticated Cryptography, OPSEC & Worker Watchdog (A1–A5, E3, E4)', () => {
  it('matches the official RFC 8439 Section 2.3.2 ChaCha20 block test vector', () => {
    const key = new Uint8Array(32);
    for (let i = 0; i < 32; i++) key[i] = i;
    const nonce = new Uint8Array([
      0x00, 0x00, 0x00, 0x09, 0x00, 0x00, 0x00, 0x4a, 0x00, 0x00, 0x00, 0x00
    ]);
    const out = chacha20Block(key, 1, nonce);
    // Exact RFC 8439 §2.3.2 expected 16 words
    expect(Array.from(out)).toEqual([
      0xe4e7f110, 0x15593bd1, 0x1fdd0f50, 0xc47120a3,
      0xc7f4d1c7, 0x0368c033, 0x9aaa2204, 0x4e6cd4c3,
      0x466482d2, 0x09aa9f07, 0x05d7c214, 0xa2028bd9,
      0xd19c12b5, 0xb94e16de, 0xe883d0cb, 0x4e3c50a2
    ]);
  });

  it('A1/A2/A3: per-message random salt eliminates many-time pad, magic oracle, and length leak', async () => {
    const msg = encodeUtf8('Identical secret message sent twice.');
    const env1 = await encryptVg2(msg, 'shared-passphrase', 4096, { kdfIterations: 2000 });
    const env2 = await encryptVg2(msg, 'shared-passphrase', 4096, { kdfIterations: 2000 });

    // Fresh 128-bit salts every embed -> completely different header & payload ciphertexts & order keys
    expect(env1.salt).not.toEqual(env2.salt);
    expect(env1.encHeader).not.toEqual(env2.encHeader);
    expect(env1.encPayload).not.toEqual(env2.encPayload);
    expect(env1.orderKey).not.toEqual(env2.orderKey);

    // Zero plaintext "VG" magic at offset 0 of salt or encrypted header
    expect(env1.encHeader[0] === 0x56 && env1.encHeader[1] === 0x47).toBe(false);
    // Fixed 22-byte encrypted header regardless of plaintext length (zero plaintext length field)
    const envLong = await encryptVg2(encodeUtf8('X'.repeat(400)), 'shared-passphrase', 8192, {
      kdfIterations: 2000
    });
    expect(envLong.encHeader.length).toBe(22);
    expect(env1.encHeader.length).toBe(22);
  });

  it('VG v2 ChaCha20 sparse and dense cursors produce bit-for-bit identical sequences and skip salt pixels', () => {
    const w = 48;
    const h = 48;
    const { saltPixels } = createVg2SaltPlacement(w, h);
    const key = new Uint8Array(32).fill(0x5a);
    const nonce = new Uint8Array(12).fill(0xa5);
    const total = (w * h - saltPixels.size) * 3;

    const sparse = createChaCha20SlotCursor(w, h, key, nonce, saltPixels, 100);
    const dense = createChaCha20SlotCursor(w, h, key, nonce, saltPixels, total);

    expect(sparse.totalSlots).toBe(total);
    expect(dense.totalSlots).toBe(total);

    for (let i = 0; i < total; i++) {
      const a = sparse.nextSlot();
      const b = dense.nextSlot();
      expect(a).toBe(b);
      expect(saltPixels.has(Math.floor(a / 4))).toBe(false);
    }
  });

  it('production 600,000-iteration PBKDF2-SHA256 VG v2 round-trips across all 5 text modes', async () => {
    const cover = makeNaturalCover(64, 64, 2026);
    const msg = 'VG v2 production 600k KDF + AES-256-GCM authenticated secret 🔐';
    const key = 'correct-horse-battery-staple-2077';
    const modes: AttackMode[] = ['ghost', 'storm', 'edge', 'fringe', 'glitch'];

    for (const mode of modes) {
      const embedded = await embedStegoAsync(cover, { mode, key, message: msg });
      expect(embedded.stats.protocolVersion).toBe('v2');

      const decoded = await decodeStegoAsync(embedded.output, mode, key);
      expect(decoded.kind).toBe('text');
      if (decoded.kind === 'text') {
        expect(decoded.protocolVersion).toBe('v2');
        expect(decoded.authenticated).toBe(true);
        expect(decoded.text).toBe(msg);
      }
    }
  });

  it('A4 / E4: strictly separates PAYLOAD_TAMPERED, AUTH_FAILED, WRONG_MODE, and VG v1 auto-decode', async () => {
    const cover = makeNaturalCover(96, 96, 808);
    const msg = 'Integrity-protected payload where flipping 1 bit must trigger PAYLOAD_TAMPERED.';
    const key = 'tamper-test-key';

    // 1. VG v2 embed enforces strong passphrases unless explicitly overridden
    const embedded = await embedStegoAsync(cover, {
      mode: 'ghost',
      key: 'tamper-test-passphrase-2077',
      message: msg,
      kdfIterations: 2000
    });

    // 1. Wrong passphrase -> AUTH_FAILED
    await expect(
      decodeStegoAsync(embedded.output, 'ghost', 'wrong-passphrase-different-99', {
        kdfIterations: 2000
      })
    ).rejects.toMatchObject({ code: 'AUTH_FAILED' });

    // 2. Wrong mode with right passphrase -> WRONG_MODE
    await expect(
      decodeStegoAsync(embedded.output, 'fringe', 'tamper-test-passphrase-2077', {
        kdfIterations: 2000
      })
    ).rejects.toMatchObject({ code: 'WRONG_MODE' });

    // 3. Flip 1 bit deep inside the payload (leaving salt + encHeader untouched!) -> PAYLOAD_TAMPERED
    const tampered = {
      width: embedded.output.width,
      height: embedded.output.height,
      data: new Uint8ClampedArray(embedded.output.data)
    };
    const { saltPixels } = createVg2SaltPlacement(96, 96);
    // Re-read salt & derive exact body cursor to flip bit 0 of the 10th payload byte
    const saltBits = new Uint8Array(16);
    const { cursor: sc } = createVg2SaltPlacement(96, 96);
    for (let b = 0; b < 128; b++) {
      const s = sc.nextSlot();
      if (tampered.data[s] & 1) saltBits[b >>> 3] |= 1 << (7 - (b & 7));
    }
    const { deriveVg2Keys } = await import('../../src/core/crypto/v2.ts');
    const keys = await deriveVg2Keys('tamper-test-passphrase-2077', saltBits, 2000);
    const bodyCursor = createChaCha20SlotCursor(96, 96, keys.orderKey, keys.orderNonce, saltPixels);
    // Advance past 22-byte encHeader (176 bits) + 20 bits into payload
    let targetSlot = 0;
    for (let i = 0; i < 196; i++) {
      targetSlot = bodyCursor.nextSlot();
    }
    tampered.data[targetSlot] ^= 1;

    await expect(
      decodeStegoAsync(tampered, 'ghost', 'tamper-test-passphrase-2077', { kdfIterations: 2000 })
    ).rejects.toMatchObject({ code: 'PAYLOAD_TAMPERED' });

    // 4. Auto-detect backward compatibility with VG v1 legacy images
    const v1Embedded = embedStego(cover, { mode: 'ghost', key, message: 'Legacy v1 msg' });
    const v1Decoded = await decodeStegoAsync(v1Embedded.output, 'ghost', key, {
      kdfIterations: 2000
    });
    expect(v1Decoded.kind).toBe('text');
    if (v1Decoded.kind === 'text') {
      expect(v1Decoded.protocolVersion).toBe('v1');
      expect(v1Decoded.authenticated).toBe(false);
      expect(v1Decoded.text).toBe('Legacy v1 msg');
    }
  });

  it('A5: cover-story filename leaks no mode/timestamp and localStorage drops key unless opted in', () => {
    const coverName = STRINGS.coverStoryFilename();
    expect(coverName).toMatch(/^IMG_\d{4}\.png$/);
    expect(coverName).not.toContain('spectre');

    const memStore = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => memStore.set(k, v)
    });

    try {
      const prefs = getDefaultPrefs();
      prefs.key = 'top-secret-passphrase';
      // Default rememberKey === false -> passphrase MUST NOT be written to localStorage
      savePrefs(prefs);
      expect(memStore.get(STORAGE_KEY)).not.toContain('top-secret-passphrase');
      expect(loadPrefs().key).toBe('');

      // Explicit opt-in rememberKey === true -> passphrase persisted
      prefs.rememberKey = true;
      savePrefs(prefs);
      expect(memStore.get(STORAGE_KEY)).toContain('top-secret-passphrase');
      expect(loadPrefs().key).toBe('top-secret-passphrase');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('E3: worker watchdog terminates a wedged worker and recovers cleanly', async () => {
    let terminated = false;
    const wedgedWorker: WatchdogWorkerLike = {
      postMessage: () => {
        // Deliberately never responds
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      terminate: () => {
        terminated = true;
      }
    };

    // Case 1: without fallback -> rejects with WORKER_TIMEOUT and terminates worker
    await expect(
      runWithWorkerWatchdog({
        worker: wedgedWorker,
        timeoutMs: 35,
        send: () => wedgedWorker.postMessage({}),
        matchResponse: () => ({ done: false }),
        onTerminate: () => {}
      })
    ).rejects.toSatisfy((err: unknown) => err instanceof StegoError && err.code === 'WORKER_TIMEOUT');
    expect(terminated).toBe(true);

    // Case 2: with fallback -> terminates wedged worker and resolves via fallback
    terminated = false;
    const recovered = await runWithWorkerWatchdog<string>({
      worker: wedgedWorker,
      timeoutMs: 35,
      send: () => wedgedWorker.postMessage({}),
      matchResponse: () => ({ done: false }),
      onTerminate: () => {},
      fallback: async () => 'recovered-on-main-thread'
    });
    expect(terminated).toBe(true);
    expect(recovered).toBe('recovered-on-main-thread');
  });
});
