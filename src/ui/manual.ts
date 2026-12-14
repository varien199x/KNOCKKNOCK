import { ATTACK_MODES, MODE_CATALOG } from '../core/types.ts';
import { STRINGS } from '../strings.ts';

export function createFieldManualPanel(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'manual-grid';

  const opsPanel = document.createElement('section');
  opsPanel.className = 'panel';
  opsPanel.setAttribute('aria-labelledby', 'manual-ops-heading');

  const h1 = document.createElement('h2');
  h1.id = 'manual-ops-heading';
  h1.className = 'panel-title';
  h1.textContent = 'OPERATOR FIELD MANUAL — QUICKSTART & SURVIVABILITY';

  const p1 = document.createElement('p');
  p1.className = 'field-hint';
  p1.style.fontSize = '0.82rem';
  p1.style.margin = '0';
  p1.textContent =
    '1. Load any browser-decodable cover image (PNG, JPEG, WebP, AVIF up to 30 MB). 2. Choose an attack style (M1–M6) and set your shared masking key. 3. Run the attack, verify invisibility or artifacts in the Output Lab (Result / Forensic Diff / Bit Plane), and export as lossless PNG. 4. Share over a lossless channel — never JPEG-recompressed platforms.';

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
  opsPanel.append(h1, p1, tableWrap);

  const protoPanel = document.createElement('section');
  protoPanel.className = 'panel';
  protoPanel.setAttribute('aria-labelledby', 'manual-proto-heading');

  const h2 = document.createElement('h2');
  h2.id = 'manual-proto-heading';
  h2.className = 'panel-title';
  h2.textContent = 'VG v1 WIRE FORMAT & HONEST THREAT MODEL';

  const pre = document.createElement('pre');
  pre.className = 'code-block';
  pre.textContent = [
    'Offset  Size  Field',
    '0       2     Magic bytes: 0x56 0x47 ("VG")',
    '2       3     uint24 big-endian payload byte-length L (0 < L <= 5,000,000)',
    '5       L     XOR-masked UTF-8 ciphertext: cipher[i] = utf8[i] ^ ks[i]',
    '',
    'PRNG:   FNV-1a-32 -> mulberry32',
    'Seeds:  "ord:" + key (channel permutation) | "xor:" + key (mask keystream)',
    '        "storm:" + key (M2 noise)         | "glitch:" + key (M5 bands)'
  ].join('\n');

  const notice = document.createElement('div');
  notice.className = 'inline-notice';
  notice.textContent = `${STRINGS.threatModel.privacyLine} ${STRINGS.threatModel.securityLine}`;

  protoPanel.append(h2, pre, notice);
  wrap.append(opsPanel, protoPanel);
  return wrap;
}
