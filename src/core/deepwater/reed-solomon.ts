/**
 * Systematic Reed-Solomon GF(256) Encoder & Error-and-Erasure Decoder
 * (Primitive polynomial 0x11d: x^8 + x^4 + x^3 + x^2 + 1, generator alpha = 2, fcr = 0).
 *
 * Supports simultaneous error + erasure correction up to 2e + v <= nsym,
 * with strict post-correction syndrome verification so uncorrectable corruption
 * never silently yields forged data (V3-DEEPWATER §3.5).
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error('GF(256) division by zero');
  if (a === 0) return 0;
  return GF_EXP[(GF_LOG[a] + 255 - GF_LOG[b]) % 255];
}

function gfPow(a: number, power: number): number {
  if (power === 0) return 1;
  if (a === 0) return 0;
  return GF_EXP[(GF_LOG[a] * power) % 255];
}

function gfInv(a: number): number {
  if (a === 0) throw new Error('GF(256) inverse of zero');
  return GF_EXP[255 - GF_LOG[a]];
}

// Polynomials stored highest-degree-first: p[0]*x^(d) + ... + p[d]
function polyScale(p: Uint8Array, x: number): Uint8Array {
  const out = new Uint8Array(p.length);
  for (let i = 0; i < p.length; i++) out[i] = gfMul(p[i], x);
  return out;
}

function polyAdd(p: Uint8Array, q: Uint8Array): Uint8Array {
  const len = Math.max(p.length, q.length);
  const out = new Uint8Array(len);
  for (let i = 0; i < p.length; i++) out[i + len - p.length] ^= p[i];
  for (let i = 0; i < q.length; i++) out[i + len - q.length] ^= q[i];
  return out;
}

function polyMul(p: Uint8Array, q: Uint8Array): Uint8Array {
  const out = new Uint8Array(p.length + q.length - 1);
  for (let j = 0; j < q.length; j++) {
    for (let i = 0; i < p.length; i++) {
      out[i + j] ^= gfMul(p[i], q[j]);
    }
  }
  return out;
}

function polyEval(p: Uint8Array, x: number): number {
  let y = p[0];
  for (let i = 1; i < p.length; i++) {
    y = gfMul(y, x) ^ p[i];
  }
  return y;
}

const generatorCache = new Map<number, Uint8Array>();

function rsGeneratorPoly(nsym: number): Uint8Array {
  const cached = generatorCache.get(nsym);
  if (cached) return cached;
  let g: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < nsym; i++) {
    g = polyMul(g, new Uint8Array([1, gfPow(2, i)]));
  }
  generatorCache.set(nsym, g);
  return g;
}

/**
 * Encodes `data` by appending `nsym` Reed-Solomon parity bytes.
 * Requires data.length + nsym <= 255.
 */
export function rsEncode(data: Uint8Array, nsym: number): Uint8Array {
  if (data.length + nsym > 255) {
    throw new Error(`RS codeword length ${data.length + nsym} exceeds GF(256) limit 255`);
  }
  const gen = rsGeneratorPoly(nsym);
  const out = new Uint8Array(data.length + nsym);
  out.set(data, 0);

  for (let i = 0; i < data.length; i++) {
    const coef = out[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        out[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }

  // Restore systematic data prefix; out[data.length..] holds parity remainder
  out.set(data, 0);
  return out;
}

function calcSyndromes(msg: Uint8Array, nsym: number): Uint8Array {
  const synd = new Uint8Array(nsym);
  for (let i = 0; i < nsym; i++) {
    synd[i] = polyEval(msg, gfPow(2, i));
  }
  return synd;
}

function syndromesAllZero(synd: Uint8Array): boolean {
  for (let i = 0; i < synd.length; i++) {
    if (synd[i] !== 0) return false;
  }
  return true;
}

function findErasureLocator(ePos: number[]): Uint8Array {
  let eLoc: Uint8Array = new Uint8Array([1]);
  for (const pos of ePos) {
    eLoc = polyMul(eLoc, polyAdd(new Uint8Array([1]), new Uint8Array([gfPow(2, pos), 0])));
  }
  return eLoc;
}

function findErrorEvaluator(synd: Uint8Array, errLoc: Uint8Array, nsym: number): Uint8Array {
  // synd is [S0, S1, ..., S_{nsym-1}]; reverse so highest degree is first
  const revSynd = new Uint8Array(nsym + 1);
  for (let i = 0; i < nsym; i++) revSynd[nsym - 1 - i] = synd[i];
  const prod = polyMul(revSynd, errLoc);
  // Remainder mod x^(nsym + 1) -> take last (nsym + 1) coefficients
  const start = Math.max(0, prod.length - (nsym + 1));
  return prod.slice(start);
}

function findForneySyndromes(synd: Uint8Array, erasePosFromRight: number[]): Uint8Array {
  const fsynd = new Uint8Array(synd);
  for (const pos of erasePosFromRight) {
    const x = gfPow(2, pos);
    for (let j = 0; j < fsynd.length - 1; j++) {
      fsynd[j] = gfMul(fsynd[j], x) ^ fsynd[j + 1];
    }
  }
  return fsynd.slice(0, synd.length - erasePosFromRight.length);
}

function findErrorLocatorBM(fsynd: Uint8Array, nsym: number, eraseCount: number): Uint8Array | null {
  let errLoc: Uint8Array = new Uint8Array([1]);
  let oldLoc: Uint8Array = new Uint8Array([1]);

  const syndShift = 0;
  for (let i = 0; i < nsym - eraseCount; i++) {
    const K = i + syndShift;
    let delta = fsynd[K];
    for (let j = 1; j < errLoc.length; j++) {
      delta ^= gfMul(errLoc[errLoc.length - 1 - j], fsynd[K - j]);
    }

    // Shift oldLoc left (multiply by x)
    const shiftedOld = new Uint8Array(oldLoc.length + 1);
    shiftedOld.set(oldLoc, 0);
    oldLoc = shiftedOld;

    if (delta !== 0) {
      if (oldLoc.length > errLoc.length) {
        const newLoc = polyScale(oldLoc, delta);
        oldLoc = polyScale(errLoc, gfInv(delta));
        errLoc = newLoc;
      }
      errLoc = polyAdd(errLoc, polyScale(oldLoc, delta));
    }
  }

  // Strip leading zeros
  let lead = 0;
  while (lead < errLoc.length - 1 && errLoc[lead] === 0) lead++;
  errLoc = errLoc.slice(lead);

  const errs = errLoc.length - 1;
  if (errs * 2 + eraseCount > nsym) {
    return null;
  }
  return errLoc;
}

function findErrorsChien(errLoc: Uint8Array, msgLen: number): number[] | null {
  const errs = errLoc.length - 1;
  const errPos: number[] = [];
  for (let i = 0; i < msgLen; i++) {
    if (polyEval(errLoc, gfPow(2, i)) === 0) {
      errPos.push(msgLen - 1 - i);
    }
  }
  if (errPos.length !== errs) {
    return null;
  }
  return errPos;
}

function correctErrataForney(
  msgIn: Uint8Array,
  synd: Uint8Array,
  errPos: number[]
): Uint8Array | null {
  const msg = new Uint8Array(msgIn);
  const coefPos = errPos.map((p) => msg.length - 1 - p);
  const errLoc = findErasureLocator(coefPos);
  const errEval = findErrorEvaluator(synd, errLoc, synd.length);

  // Strip leading zeros from errEval
  let lead = 0;
  while (lead < errEval.length - 1 && errEval[lead] === 0) lead++;
  const evalPoly = errEval.slice(lead);

  // X_i = alpha^(coefPos[i])
  const X = coefPos.map((p) => gfPow(2, p));

  for (let i = 0; i < X.length; i++) {
    const Xi = X[i];
    const XiInv = gfInv(Xi);

    // Formal derivative of errLoc evaluated at XiInv:
    // prod_{j != i} (1 - X_j * XiInv)
    let errLocPrime = 1;
    for (let j = 0; j < X.length; j++) {
      if (j !== i) {
        errLocPrime = gfMul(errLocPrime, 1 ^ gfMul(XiInv, X[j]));
      }
    }
    if (errLocPrime === 0) return null;

    // Forney magnitude (with fcr = 0): y = X_i * errEval(XiInv) / errLocPrime
    const y = gfMul(Xi, polyEval(evalPoly, XiInv));
    const magnitude = gfDiv(y, errLocPrime);
    msg[errPos[i]] ^= magnitude;
  }

  return msg;
}

export interface RsDecodeResult {
  data: Uint8Array;
  correctedErrors: number;
}

/**
 * Decodes a systematic RS codeword of length `codeword.length` with `nsym` parity bytes.
 * Optionally accepts known `erasurePositions` (0-indexed from left, max `nsym`).
 * Returns null if the codeword exceeds error/erasure correction capacity.
 */
export function rsDecode(
  codeword: Uint8Array,
  nsym: number,
  erasurePositions: number[] = []
): RsDecodeResult | null {
  const msgLen = codeword.length;
  if (msgLen > 255 || msgLen <= nsym) return null;

  const synd = calcSyndromes(codeword, nsym);
  if (syndromesAllZero(synd)) {
    return { data: codeword.slice(0, msgLen - nsym), correctedErrors: 0 };
  }

  // Deduplicate & validate erasure positions
  const uniqueErasures = Array.from(
    new Set(erasurePositions.filter((p) => p >= 0 && p < msgLen))
  );
  if (uniqueErasures.length > nsym) return null;

  const erasePosFromRight = uniqueErasures.map((p) => msgLen - 1 - p);
  const fsynd = findForneySyndromes(synd, erasePosFromRight);
  const errLoc = findErrorLocatorBM(fsynd, nsym, uniqueErasures.length);
  if (!errLoc) return null;

  // Reverse errLoc for Chien search (our Chien evaluates at alpha^i where roots are alpha^(-pos))
  const revErrLoc = new Uint8Array(errLoc.length);
  for (let i = 0; i < errLoc.length; i++) {
    revErrLoc[i] = errLoc[errLoc.length - 1 - i];
  }
  const foundErrPos = findErrorsChien(revErrLoc, msgLen);
  if (!foundErrPos) return null;

  const allPos = Array.from(new Set([...uniqueErasures, ...foundErrPos]));
  const corrected = correctErrataForney(codeword, synd, allPos);
  if (!corrected) return null;

  // Strict post-correction verification: all syndromes MUST be zero!
  const verifySynd = calcSyndromes(corrected, nsym);
  if (!syndromesAllZero(verifySynd)) {
    return null;
  }

  let changed = 0;
  for (let i = 0; i < msgLen; i++) {
    if (corrected[i] !== codeword[i]) changed++;
  }

  return {
    data: corrected.slice(0, msgLen - nsym),
    correctedErrors: changed
  };
}

/**
 * Confidence-assisted RS decode:
 *  1. Attempts pure error-only decode (handles up to nsym/2 arbitrary byte errors).
 *  2. If that fails and per-byte confidences are available, progressively marks
 *     the lowest-confidence byte positions as erasures (up to nsym - 2) and runs
 *     error-and-erasure decoding!
 */
export function rsDecodeWithConfidence(
  codeword: Uint8Array,
  nsym: number,
  byteConfidences?: Float64Array
): RsDecodeResult | null {
  const direct = rsDecode(codeword, nsym);
  if (direct) return direct;
  if (!byteConfidences || byteConfidences.length !== codeword.length) return null;

  // Rank positions by ascending confidence (least confident bytes first)
  const indices = Array.from({ length: codeword.length }, (_, i) => i).sort(
    (a, b) => byteConfidences[a] - byteConfidences[b]
  );

  // Cap guessed erasures at 75% of nsym so >= 25% parity (>= 8 bytes on RS(128,96))
  // remains for error correction & syndrome verification before AES-256-GCM checks the tag
  const maxGuessedErasures = Math.max(2, Math.floor(nsym * 0.75));
  const lowConfCount = Math.min(
    maxGuessedErasures,
    indices.filter((i) => byteConfidences[i] < 0.35).length
  );
  const candidateCounts = Array.from(
    new Set(
      [
        lowConfCount,
        Math.min(maxGuessedErasures, Math.max(4, Math.floor(nsym * 0.25))),
        Math.min(maxGuessedErasures, Math.floor(nsym * 0.5)),
        Math.min(maxGuessedErasures, Math.floor(nsym * 0.65)),
        maxGuessedErasures
      ].filter((c) => c > 0 && c <= maxGuessedErasures)
    )
  );

  for (const count of candidateCounts) {
    const erasures = indices.slice(0, count);
    const res = rsDecode(codeword, nsym, erasures);
    if (res) return res;
  }

  return null;
}
