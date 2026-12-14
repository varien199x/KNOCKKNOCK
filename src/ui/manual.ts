import { ATTACK_MODES, MODE_CATALOG } from '../core/types.ts';
import { STRINGS } from '../strings.ts';
import { createDeliveryRulesCard } from './deliveryrules.ts';

export function createFieldManualPanel(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'manual-grid';

  const opsPanel = document.createElement('section');
  opsPanel.className = 'panel';
  opsPanel.setAttribute('aria-labelledby', 'manual-ops-heading');

  const h1 = document.createElement('h2');
  h1.id = 'manual-ops-heading';
  h1.className = 'panel-title';
  h1.textContent = 'OPERATOR FIELD MANUAL — THE LAST-PIXEL RULE & SURVIVABILITY';

  const deliveryCard = createDeliveryRulesCard('manual-delivery-rules');

  const tableWrap = document.createElement('div');
  tableWrap.className = 'manual-table-wrap';
  const table = document.createElement('table');
  table.className = 'manual-table';

  const thead = document.createElement('thead');
  const hRow = document.createElement('tr');
  for (const col of ['MODE', 'BIT PLANE', 'TRANSFORM', 'THREAT POSTURE']) {
    const th = document.createElement('th');
    th.textContent = col;
    hRow.appendChild(th);
  }
  thead.appendChild(hRow);

  const tbody = document.createElement('tbody');
  for (const modeId of ATTACK_MODES) {
    const meta = MODE_CATALOG[modeId];
    const tr = document.createElement('tr');

    const c1 = document.createElement('td');
    c1.textContent = `${meta.code} · ${meta.name}`;
    const c2 = document.createElement('td');
    c2.textContent = typeof meta.bitPlane === 'number' ? `Plane ${meta.bitPlane}` : meta.bitPlane;
    const c3 = document.createElement('td');
    c3.textContent = meta.shortDesc;
    const c4 = document.createElement('td');
    c4.textContent = meta.threatPosture;

    tr.append(c1, c2, c3, c4);
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  tableWrap.appendChild(table);
  opsPanel.append(h1, deliveryCard, tableWrap);

  const protoPanel = document.createElement('section');
  protoPanel.className = 'panel';
  protoPanel.setAttribute('aria-labelledby', 'manual-proto-heading');

  const h2 = document.createElement('h2');
  h2.id = 'manual-proto-heading';
  h2.className = 'panel-title';
  h2.textContent = 'VG v2 AUTHENTICATED PROTOCOL, ACCEPTED LIMITATIONS & DECISION TREE';

  const pre = document.createElement('pre');
  pre.className = 'code-block';
  pre.textContent = [
    'VG v2 (Default — Authenticated Confidentiality + Integrity, 54 B overhead):',
    '  1. salt       (16 B CSPRNG) -> scattered across 43 fixed pixels ("vg2:salt") or Edge top slots',
    '  2. KDF        MK = PBKDF2-HMAC-SHA256(UTF8(passphrase), salt, 600,000 iters, 256-bit)',
    '  3. Subkeys    HKDF-SHA-256(MK, salt, "spectre-stego-vg2-keys-v1") -> 132 bytes:',
    '                  orderKey(32B)+orderNonce(12B)    -> RFC 8439 ChaCha20 forward Fisher-Yates',
    '                  headerKey(32B)+headerNonce(12B)  -> AES-256-GCM(innerHeader, AAD=salt)',
    '                  payloadKey(32B)+payloadNonce(12B)-> AES-256-GCM(utf8, AAD=salt||innerHeader)',
    '  4. encHeader  (22 B) = AES-256-GCM([0x56, 0x47, 0x02, uint24_BE(L)]) — zero plaintext magic/length',
    '  5. encPayload (L+16 B) = AES-256-GCM(UTF-8 plaintext) — separates AUTH_FAILED vs PAYLOAD_TAMPERED',
    '',
    'VG v1 (Legacy Decode-Compatible — Obfuscated Only, NOT Encrypted):',
    '  [0x56, 0x47, uint24_BE(L), xorMask(utf8, mulberry32(fnv1a32("xor:"+key)))]',
    '  Warning: VG v1 payload length L is readable without a key and uses a 32-bit FNV-1a seed.',
    '',
    'ACCEPTED LIMITATIONS (DISCLOSED SCOPE):',
    '  - Bit-0 modes (M1/M2/M3/M5) are statistically detectable by RS/chi-square at high occupancy.',
    '  - M6 Double Exposure is 2-bpp quantized, NOT invisible (art/watermarks, not covert secrecy).',
    '  - Alpha transparency is flattened to opaque sRGB on ingest (never carries payload bits).',
    '  - Cover working copies are capped at <= 1400 px / 30 MB / 40 MP.',
    '  - Post-embed film grain, crop, resize, or JPEG transcode destroys spatial LSB payloads.'
  ].join('\n');

  const notice = document.createElement('div');
  notice.className = 'inline-notice';
  notice.textContent = `${STRINGS.threatModel.privacyLine} ${STRINGS.threatModel.securityLine}`;

  protoPanel.append(h2, pre, notice);
  wrap.append(opsPanel, protoPanel);
  return wrap;
}
