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
  h1.textContent = 'OPERATOR FIELD MANUAL — PROFILES & FOUR-PROPERTY MODEL';

  const deliveryCard = createDeliveryRulesCard('manual-delivery-rules');

  const tableWrap = document.createElement('div');
  tableWrap.className = 'manual-table-wrap';
  const table = document.createElement('table');
  table.className = 'manual-table';

  const thead = document.createElement('thead');
  const hRow = document.createElement('tr');
  for (const col of ['MODE', 'DOMAIN', 'DESCRIPTION', 'TRANSPORT / SECURITY POSTURE']) {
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
  h2.textContent = 'VG v3 (M7 DEEPWATER) ARCHITECTURE & HONEST LIMITATIONS';

  const pre = document.createElement('pre');
  pre.className = 'code-block';
  pre.textContent = [
    'VG v3 / M7 DEEPWATER (Default Robust Profile):',
    '  1. Color/DCT : Opaque sRGB -> BT.601 luma-only -> aligned 8x8 orthonormal DCT-II (DC untouched)',
    '  2. Modulation: 4 disjoint mid-frequency AC pairs ([1,8],[2,16],[9,17],[10,3]) via STDM QIM',
    '  3. KDF       : Argon2id(passphrase, 16 B salt, 64 MiB, t=3, p=1) -> HKDF-SHA-256 (108 B subkeys)',
    '  4. AEAD      : Dual AES-256-GCM (encrypted inner header + payload) with AAD = outerMeta || W || H',
    '  5. ECC       : RS(110,46) outer metadata + RS(54,22) header + interleaved RS(128,96) payload',
    '  6. Self-Check: Closed-loop pixel + simulated JPEG transport verification before export (zero LSB fallback)',
    '',
    'FOUR SEPARATE SECURITY PROPERTIES (NEVER CONFLATED):',
    '  1. Confidentiality : Mandatory strong passphrase + Argon2id (64 MiB) + AES-256-GCM.',
    '  2. Integrity       : Dual AES-256-GCM tags reject tampering or unrecovered bit damage.',
    '  3. Robustness      : M7 Deepwater tested through independent MozJPEG/libjpeg Q80 4:2:0 & 2x Q85.',
    '  4. Stealth         : Visually subtle; statistical detectability depends on content & occupancy.',
    '',
    'LEGACY PROTOCOLS:',
    '  - VG v2 (Capacity): AES-256-GCM + PBKDF2 600k in spatial bit planes (PNG must stay pixel-identical).',
    '  - VG v1 (Legacy)  : Unauthenticated obfuscated format only (retained for decode compatibility).',
    '  - M6 (Art)        : Unauthenticated 2-bpp quantized buried image (never displays authenticated badge).'
  ].join('\n');

  const notice = document.createElement('div');
  notice.className = 'inline-notice';
  notice.textContent = `${STRINGS.threatModel.privacyLine} ${STRINGS.threatModel.securityLine}`;

  protoPanel.append(h2, pre, notice);
  wrap.append(opsPanel, protoPanel);
  return wrap;
}
