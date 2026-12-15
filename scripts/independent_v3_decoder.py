#!/usr/bin/env python3
"""
Independent Python VG v3 / M7 Deepwater Reference Decoder (V3-DEEPWATER §9, §15, §16).

Implements BT.601 luma extraction, 8x8 orthonormal DCT-II, 4-pair STDM QIM,
GF(256) Reed-Solomon error+erasure decoding, RFC 8439 ChaCha20 block permutation,
Argon2id (64 MiB, t=3, p=1), HKDF-SHA-256, and dual AES-256-GCM independently of
the TypeScript codebase to verify protocol interoperability.

Usage:
  python scripts/independent_v3_decoder.py <image_path> <passphrase>
"""

import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from PIL import Image

STDM_PAIRS = [(1, 8), (2, 16), (9, 17), (10, 3)]
BITS_PER_BLOCK = 4
INV_SQRT_2 = 1.0 / math.sqrt(2.0)

OUTER_META_BYTES = 46
OUTER_META_PARITY = 64
OUTER_META_CW = OUTER_META_BYTES + OUTER_META_PARITY  # 110
INNER_HDR_ENC = 22
INNER_HDR_PARITY = 32
INNER_HDR_CW = INNER_HDR_ENC + INNER_HDR_PARITY  # 54

META_BLOCKS = math.ceil((OUTER_META_CW * 8) / BITS_PER_BLOCK)  # 220
HDR_BLOCKS = math.ceil((INNER_HDR_CW * 8) / BITS_PER_BLOCK)    # 108

PROFILES = {
    1: ("ROBUST_Q80", [16, 24, 40], 96, 32),
    2: ("ROBUST_Q85", [12, 18, 28], 104, 24),
}

# Precompute orthonormal 8x8 DCT-II basis matrix
C = np.zeros((8, 8), dtype=np.float64)
for k in range(8):
    scale = 0.5 * INV_SQRT_2 if k == 0 else 0.5
    for n in range(8):
        C[k, n] = scale * math.cos(((2 * n + 1) * k * math.pi) / 16.0)
CT = C.T

# GF(256) tables (primitive polynomial 0x11d)
GF_EXP = [0] * 512
GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    GF_EXP[_i] = _x
    GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    GF_EXP[_i] = GF_EXP[_i - 255]


def gf_mul(a: int, b: int) -> int:
    return 0 if (a == 0 or b == 0) else GF_EXP[GF_LOG[a] + GF_LOG[b]]


def gf_div(a: int, b: int) -> int:
    if a == 0:
        return 0
    return GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255]


def gf_pow(a: int, p: int) -> int:
    if p == 0:
        return 1
    if a == 0:
        return 0
    return GF_EXP[(GF_LOG[a] * p) % 255]


def gf_inv(a: int) -> int:
    return GF_EXP[255 - GF_LOG[a]]


def poly_scale(p, x):
    return [gf_mul(c, x) for c in p]


def poly_add(p, q):
    n = max(len(p), len(q))
    r = [0] * n
    for i, c in enumerate(p):
        r[i + n - len(p)] ^= c
    for i, c in enumerate(q):
        r[i + n - len(q)] ^= c
    return r


def poly_mul(p, q):
    r = [0] * (len(p) + len(q) - 1)
    for j, b in enumerate(q):
        for i, a in enumerate(p):
            r[i + j] ^= gf_mul(a, b)
    return r


def poly_eval(p, x):
    y = p[0]
    for c in p[1:]:
        y = gf_mul(y, x) ^ c
    return y


def rs_syndromes(msg, nsym):
    return [poly_eval(msg, gf_pow(2, i)) for i in range(nsym)]


def rs_decode(codeword: bytes, nsym: int, erasures=None):
    msg = list(codeword)
    n = len(msg)
    synd = rs_syndromes(msg, nsym)
    if max(synd) == 0:
        return bytes(msg[:-nsym]), 0

    erasures = sorted(set(e for e in (erasures or []) if 0 <= e < n))
    if len(erasures) > nsym:
        return None
    e_from_right = [n - 1 - e for e in erasures]

    # Forney syndromes
    fsynd = list(synd)
    for pos in e_from_right:
        x = gf_pow(2, pos)
        for j in range(len(fsynd) - 1):
            fsynd[j] = gf_mul(fsynd[j], x) ^ fsynd[j + 1]
    fsynd = fsynd[: nsym - len(erasures)]

    # Berlekamp-Massey
    err_loc = [1]
    old_loc = [1]
    for i in range(nsym - len(erasures)):
        delta = fsynd[i]
        for j in range(1, len(err_loc)):
            delta ^= gf_mul(err_loc[len(err_loc) - 1 - j], fsynd[i - j])
        old_loc.append(0)
        if delta != 0:
            if len(old_loc) > len(err_loc):
                new_loc = poly_scale(old_loc, delta)
                old_loc = poly_scale(err_loc, gf_inv(delta))
                err_loc = new_loc
            err_loc = poly_add(err_loc, poly_scale(old_loc, delta))
    while len(err_loc) > 1 and err_loc[0] == 0:
        err_loc.pop(0)
    errs = len(err_loc) - 1
    if errs * 2 + len(erasures) > nsym:
        return None

    # Chien search on reversed err_loc
    rev_loc = list(reversed(err_loc))
    err_pos = [n - 1 - i for i in range(n) if poly_eval(rev_loc, gf_pow(2, i)) == 0]
    if len(err_pos) != errs:
        return None

    all_pos = sorted(set(erasures + err_pos))
    coef_pos = [n - 1 - p for p in all_pos]
    e_loc = [1]
    for p in coef_pos:
        e_loc = poly_mul(e_loc, poly_add([1], [gf_pow(2, p), 0]))

    rev_synd = list(reversed(synd)) + [0]
    prod = poly_mul(rev_synd, e_loc)
    err_eval = prod[max(0, len(prod) - (nsym + 1)) :]
    while len(err_eval) > 1 and err_eval[0] == 0:
        err_eval.pop(0)

    X = [gf_pow(2, p) for p in coef_pos]
    for i, Xi in enumerate(X):
        Xi_inv = gf_inv(Xi)
        denom = 1
        for j, Xj in enumerate(X):
            if j != i:
                denom = gf_mul(denom, 1 ^ gf_mul(Xi_inv, Xj))
        if denom == 0:
            return None
        mag = gf_div(gf_mul(Xi, poly_eval(err_eval, Xi_inv)), denom)
        msg[all_pos[i]] ^= mag

    if max(rs_syndromes(msg, nsym)) != 0:
        return None
    changed = sum(1 for a, b in zip(msg, codeword) if a != b)
    return bytes(msg[:-nsym]), changed


def rs_decode_conf(cw: bytes, nsym: int, confs):
    direct = rs_decode(cw, nsym)
    if direct is not None:
        return direct
    order = sorted(range(len(cw)), key=lambda i: confs[i])
    max_erasures = max(2, (nsym * 3) // 4)
    low = min(max_erasures, sum(1 for i in order if confs[i] < 0.35))
    for count in sorted(
        set(c for c in [low, max(4, nsym // 4), nsym // 2, (nsym * 65) // 100, max_erasures] if 0 < c <= max_erasures)
    ):
        res = rs_decode(cw, nsym, order[:count])
        if res is not None:
            return res
    return None


def fnv1a32(s: str) -> int:
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


def mulberry32(seed: int):
    state = seed & 0xFFFFFFFF
    while True:
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((state ^ (state >> 15)) * (1 | state)) & 0xFFFFFFFF
        t = ((t + ((t ^ (t >> 7)) * (61 | t))) ^ t) & 0xFFFFFFFF
        yield ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0


def rotl32(v: int, n: int) -> int:
    return ((v << n) | (v >> (32 - n))) & 0xFFFFFFFF


def chacha20_float_stream(key32: bytes, nonce12: bytes, counter: int = 1):
    k = struct.unpack("<8I", key32)
    nc = struct.unpack("<3I", nonce12)
    ctr = counter & 0xFFFFFFFF
    while True:
        s = [0x61707865, 0x3320646E, 0x79622D32, 0x6B206574, *k, ctr, *nc]
        x = list(s)
        for _ in range(10):
            for a, b, c, d in (
                (0, 4, 8, 12),
                (1, 5, 9, 13),
                (2, 6, 10, 14),
                (3, 7, 11, 15),
                (0, 5, 10, 15),
                (1, 6, 11, 12),
                (2, 7, 8, 13),
                (3, 4, 9, 14),
            ):
                x[a] = (x[a] + x[b]) & 0xFFFFFFFF; x[d] = rotl32(x[d] ^ x[a], 16)
                x[c] = (x[c] + x[d]) & 0xFFFFFFFF; x[b] = rotl32(x[b] ^ x[c], 12)
                x[a] = (x[a] + x[b]) & 0xFFFFFFFF; x[d] = rotl32(x[d] ^ x[a], 8)
                x[c] = (x[c] + x[d]) & 0xFFFFFFFF; x[b] = rotl32(x[b] ^ x[c], 7)
        for i in range(16):
            yield ((x[i] + s[i]) & 0xFFFFFFFF) / 4294967296.0
        ctr = (ctr + 1) & 0xFFFFFFFF


def forward_fisher_yates(n: int, rng, take: int, exclude=None):
    swaps = {}
    out = []
    exclude = exclude or set()
    for i in range(n):
        if len(out) >= take:
            break
        j = i + int(math.floor(next(rng) * (n - i)))
        val_j = swaps.get(j, j)
        val_i = swaps.get(i, i)
        if j != i:
            swaps[j] = val_i
        swaps.pop(i, None)
        if val_j not in exclude:
            out.append(val_j)
    return out


def read_dct_bytes(y_plane: np.ndarray, block_ids, byte_count: int, delta: float):
    bx_count = y_plane.shape[1] // 8
    total_bits = byte_count * 8
    needed_blocks = math.ceil(total_bits / BITS_PER_BLOCK)
    out = bytearray(byte_count)
    confs = [1.0] * byte_count

    bit_idx = 0
    for bi in range(needed_blocks):
        bid = block_ids[bi]
        bx, by = bid % bx_count, bid // bx_count
        block = y_plane[by * 8 : by * 8 + 8, bx * 8 : bx * 8 + 8] - 128.0
        coeffs = (C @ block @ CT).reshape(-1)
        for p in range(BITS_PER_BLOCK):
            if bit_idx >= total_bits:
                break
            ia, ib = STDM_PAIRS[p]
            proj = (coeffs[ia] - coeffs[ib]) * INV_SQRT_2
            scaled = proj / delta
            k = int(math.floor(scaled + 0.5))
            bit = abs(k) & 1
            conf = max(0.0, 1.0 - 2.0 * abs(scaled - k))
            b_idx = bit_idx >> 3
            if bit:
                out[b_idx] |= 1 << (7 - (bit_idx & 7))
            if conf < confs[b_idx]:
                confs[b_idx] = conf
            bit_idx += 1
    return bytes(out), confs


def decode_v3_image(image_path: str, passphrase: str) -> dict:
    img = Image.open(image_path).convert("RGB")
    arr = np.asarray(img, dtype=np.float64)
    h, w, _ = arr.shape
    y_plane = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    bx, by = w // 8, h // 8
    total_blocks = bx * by
    meta_blocks = forward_fisher_yates(total_blocks, mulberry32(fnv1a32("vg3:meta")), META_BLOCKS)
    meta_set = set(meta_blocks)

    found = None
    for delta in (16, 24, 40, 12, 18, 28):
        cw, confs = read_dct_bytes(y_plane, meta_blocks, OUTER_META_CW, delta)
        res = rs_decode_conf(cw, OUTER_META_PARITY, confs)
        if res is None:
            continue
        raw_meta, meta_corr = res
        if raw_meta[0:4] != b"VG\x03\x00":
            continue
        pid = raw_meta[4]
        if pid not in PROFILES:
            continue
        kdf_id = (raw_meta[5] >> 4) & 0x0F
        tier = raw_meta[5] & 0x0F
        prof_name, tiers, chunk_data, chunk_parity = PROFILES[pid]
        if kdf_id == 1 and tier < len(tiers) and tiers[tier] == delta:
            found = (raw_meta, prof_name, delta, chunk_data, chunk_parity, meta_corr)
            break

    if found is None:
        raise ValueError("No valid VG v3 outer metadata found")

    raw_meta, prof_name, delta, chunk_data, chunk_parity, meta_corr = found
    salt = raw_meta[6:22]
    hdr_nonce = raw_meta[22:34]
    msg_nonce = raw_meta[34:46]

    master = Argon2id(
        salt=salt,
        length=32,
        iterations=3,
        lanes=1,
        memory_cost=65536,
    ).derive(passphrase.encode("utf-8"))

    okm = HKDF(
        algorithm=hashes.SHA256(),
        length=108,
        salt=salt,
        info=b"spectre-stego-vg3-keys-v1",
    ).derive(master)

    order_key, hdr_key, msg_key, order_nonce = okm[0:32], okm[32:64], okm[64:96], okm[96:108]

    body_blocks = forward_fisher_yates(
        total_blocks,
        chacha20_float_stream(order_key, order_nonce, 1),
        total_blocks - len(meta_set),
        exclude=meta_set,
    )

    hdr_cw, hdr_confs = read_dct_bytes(y_plane, body_blocks[:HDR_BLOCKS], INNER_HDR_CW, delta)
    hdr_rs = rs_decode_conf(hdr_cw, INNER_HDR_PARITY, hdr_confs)
    if hdr_rs is None:
        raise ValueError("Header RS decode failed")
    enc_hdr, hdr_corr = hdr_rs

    dim_bytes = struct.pack(">HH", w, h)
    inner_hdr = AESGCM(hdr_key).decrypt(hdr_nonce, enc_hdr, raw_meta + dim_bytes)
    if inner_hdr[0:3] != b"VG\x03":
        raise ValueError("Invalid VG v3 inner header magic")
    payload_len = (inner_hdr[3] << 16) | (inner_hdr[4] << 8) | inner_hdr[5]

    enc_payload_len = payload_len + 16
    chunk_count = math.ceil(enc_payload_len / chunk_data)
    interleaved_len = enc_payload_len + chunk_count * chunk_parity
    payload_blocks_needed = math.ceil((interleaved_len * 8) / BITS_PER_BLOCK)

    inter_raw, inter_confs = read_dct_bytes(
        y_plane,
        body_blocks[HDR_BLOCKS : HDR_BLOCKS + payload_blocks_needed],
        interleaved_len,
        delta,
    )

    # De-interleave & RS decode each chunk
    chunk_lens = [
        min(chunk_data, enc_payload_len - ci * chunk_data) + chunk_parity
        for ci in range(chunk_count)
    ]
    max_clen = max(chunk_lens)
    chunks = [bytearray(l) for l in chunk_lens]
    cconfs = [[1.0] * l for l in chunk_lens]
    pos = 0
    for col in range(max_clen):
        for ci in range(chunk_count):
            if col < chunk_lens[ci]:
                chunks[ci][col] = inter_raw[pos]
                cconfs[ci][col] = inter_confs[pos]
                pos += 1

    enc_payload = bytearray()
    payload_corr = 0
    for ci in range(chunk_count):
        dec = rs_decode_conf(bytes(chunks[ci]), chunk_parity, cconfs[ci])
        if dec is None:
            raise ValueError(f"Payload chunk {ci} RS decode failed")
        enc_payload.extend(dec[0])
        payload_corr += dec[1]

    plaintext = AESGCM(msg_key).decrypt(
        msg_nonce, bytes(enc_payload), raw_meta + dim_bytes + inner_hdr
    )
    return {
        "protocolVersion": "v3",
        "profile": prof_name,
        "text": plaintext.decode("utf-8"),
        "byteLength": len(plaintext),
        "correctedSymbols": meta_corr + hdr_corr + payload_corr,
    }


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: independent_v3_decoder.py <image_path> <passphrase>", file=sys.stderr)
        sys.exit(2)
    result = decode_v3_image(sys.argv[1], sys.argv[2])
    print(json.dumps(result, ensure_ascii=False))
