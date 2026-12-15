export function createFieldManualPanel(): HTMLElement {
  const page = document.createElement('div');
  page.className = 'page';
  page.style.paddingTop = '40px';
  page.style.gap = '40px';

  const head = document.createElement('div');
  head.className = 'page__head';
  head.style.gap = '8px';
  const h1 = document.createElement('h1');
  h1.className = 't-title';
  h1.textContent = 'Field manual';
  const sub = document.createElement('p');
  sub.className = 't-body-lg';
  sub.style.maxWidth = '60ch';
  sub.textContent =
    'What each profile does, what it has been tested through, and what it does not promise.';
  head.append(h1, sub);

  const doc = document.createElement('div');
  doc.className = 'doc';

  // Sidebar TOC
  const nav = document.createElement('nav');
  nav.className = 'doc__nav';
  nav.setAttribute('aria-label', 'On this page');
  const tocItems: Array<[string, string]> = [
    ['#delivery', 'Delivery'],
    ['#profiles', 'Profiles and modes'],
    ['#deepwater', 'How Deepwater works'],
    ['#properties', 'Four properties'],
    ['#legacy', 'Legacy protocols'],
    ['#privacy', 'Privacy']
  ];
  for (const [href, label] of tocItems) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    nav.appendChild(a);
  }

  const body = document.createElement('div');
  body.className = 'doc__body';

  const makeSection = (id: string, title: string): HTMLElement => {
    const sec = document.createElement('section');
    sec.className = 'doc__section';
    sec.id = id;
    const h2 = document.createElement('h2');
    h2.className = 't-h3';
    h2.textContent = title;
    sec.appendChild(h2);
    return sec;
  };

  // 1. Delivery
  const sDelivery = makeSection('delivery', 'Delivery');
  const delIntro = document.createElement('p');
  delIntro.textContent =
    'The last-pixel rule: do every crop, resize, grade and grain pass first. Embedding is the last step before export, and the exported file is what you send.';

  const pipe = document.createElement('ol');
  pipe.className = 'pipeline';
  pipe.setAttribute('aria-label', 'Order of operations');
  for (const step of [
    'edit',
    'grade',
    'grain',
    'crop',
    'resize',
    'final frame',
    'embed',
    'export PNG',
    'send the original file'
  ]) {
    const li = document.createElement('li');
    if (step === 'embed') li.className = 'is-here';
    const sp = document.createElement('span');
    sp.textContent = step;
    li.appendChild(sp);
    pipe.appendChild(li);
  }

  const cols = document.createElement('div');
  cols.className = 'cols';

  const makeListCard = (title: string, items: string[], breaks = false): HTMLElement => {
    const card = document.createElement('div');
    card.className = 'panel';
    const pb = document.createElement('div');
    pb.className = 'panel__body';
    const h3 = document.createElement('h3');
    h3.className = 't-body strong';
    h3.textContent = title;
    const ul = document.createElement('ul');
    ul.className = breaks ? 'list list--breaks' : 'list';
    for (const text of items) {
      const li = document.createElement('li');
      li.textContent = text;
      ul.appendChild(li);
    }
    pb.append(h3, ul);
    card.appendChild(pb);
    return card;
  };

  cols.append(
    makeListCard('Robust (M7) is tested through', [
      'JPEG quality 80, 4:2:0 chroma subsampling',
      'Two passes at JPEG quality 85',
      'Original-file attachments: email, Drive, AirDrop, a Discord file upload'
    ]),
    makeListCard(
      'These destroy the payload',
      [
        'Cropping or resizing, which breaks block alignment',
        'Screenshots',
        'Recompression below quality 80',
        'Any recompression at all of a Capacity-mode PNG'
      ],
      true
    )
  );
  sDelivery.append(delIntro, pipe, cols);

  // 2. Profiles and modes
  const sProfiles = makeSection('profiles', 'Profiles and modes');
  const profIntro = document.createElement('p');
  profIntro.textContent =
    'Robust is the default and the only profile with a transport claim. Capacity trades that for room. Art is for pictures, not secrets.';

  const tableWrap = document.createElement('div');
  tableWrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.className = 'table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const [label, width] of [
    ['Mode', '19%'],
    ['Domain', '11%'],
    ['What it does', '34%'],
    ['Posture', '36%']
  ]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.style.width = width;
    th.textContent = label;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);

  const tbody = document.createElement('tbody');
  const rows: Array<{
    mode: string;
    domain: string;
    what: string;
    posture: string;
    badge?: { text: string; kind: 'ok' | 'open' };
  }> = [
    {
      mode: 'M7 · Deepwater',
      domain: 'DCT AC',
      what: 'Transform-domain luma embedding with STDM and Reed-Solomon error correction.',
      posture: 'Tested through JPEG quality 80, 4:2:0 chroma subsampling.',
      badge: { text: 'Authenticated', kind: 'ok' }
    },
    {
      mode: 'M1 · Ghost Byte',
      domain: 'Plane 0',
      what: 'Bit-0 embed across a key-shuffled channel permutation.',
      posture: 'Not visible to the eye. Detectable in plane-0 LSB histograms and RS analysis.'
    },
    {
      mode: 'M2 · Adversarial Storm',
      domain: 'Plane 0',
      what: 'A key-seeded noise wash, then a bit-0 keyed embed.',
      posture: 'The whole-frame scramble reads like adversarial-perturbation residue.'
    },
    {
      mode: 'M3 · Edge Camo',
      domain: 'Plane 0',
      what: 'Sobel gradient ranking fills high-frequency edges first.',
      posture: 'Flat regions stay untouched while the payload fits in the top 35% of edges.'
    },
    {
      mode: 'M4 · Spectral Fringe',
      domain: 'Plane 2',
      what: 'A chromatic R/B horizontal split with the payload in bit-plane 2.',
      posture: 'Plane 0 stays clean, so a scan of plane 0 alone finds nothing (plane 2 reveals it).'
    },
    {
      mode: 'M5 · Datamosh Veil',
      domain: 'Plane 0',
      what: 'Key-seeded band shifts and channel rotations over a bit-0 payload.',
      posture: 'A loud glitch look that discourages casual bit-plane inspection.'
    },
    {
      mode: 'M6 · Double Exposure',
      domain: 'Bits 1 to 0',
      what: 'Buries a second image, quantized to 2 bits per pixel, in the low bits of RGB.',
      posture: 'Leaves a measurable signature. For art and watermarks, weak for secrecy.',
      badge: { text: 'Unauthenticated', kind: 'open' }
    }
  ];

  for (const r of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = r.mode;

    const tdDom = document.createElement('td');
    tdDom.textContent = r.domain;

    const tdWhat = document.createElement('td');
    tdWhat.textContent = r.what;

    const tdPost = document.createElement('td');
    if (r.badge) {
      const box = document.createElement('div');
      box.style.display = 'flex';
      box.style.flexDirection = 'column';
      box.style.gap = '6px';
      box.style.alignItems = 'flex-start';

      const b = document.createElement('span');
      b.className = r.badge.kind === 'ok' ? 'badge badge--ok' : 'badge badge--open';
      const dot = document.createElement('span');
      dot.className = r.badge.kind === 'ok' ? 'dot' : 'dot dot--hollow';
      b.append(dot, document.createTextNode(r.badge.text));

      const span = document.createElement('span');
      span.textContent = r.posture;
      box.append(b, span);
      tdPost.appendChild(box);
    } else {
      tdPost.textContent = r.posture;
    }

    tr.append(th, tdDom, tdWhat, tdPost);
    tbody.appendChild(tr);
  }

  table.append(thead, tbody);
  tableWrap.appendChild(table);

  const profFoot = document.createElement('p');
  profFoot.className = 't-body-sm';
  profFoot.textContent =
    'M1 to M5 are the Capacity profile. They run on VG v2, which is authenticated, and need a pixel-identical PNG.';
  sProfiles.append(profIntro, tableWrap, profFoot);

  // Helper for key-value definition lists
  const makeKv = (
    items: Array<[string, string]>,
    cls: string,
    strongDt = false
  ): HTMLDListElement => {
    const dl = document.createElement('dl');
    dl.className = cls;
    for (const [k, v] of items) {
      const dt = document.createElement('dt');
      if (strongDt) dt.className = 'strong';
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
    return dl;
  };

  // 3. How Deepwater works
  const sDeepwater = makeSection('deepwater', 'How Deepwater works');
  sDeepwater.appendChild(
    makeKv(
      [
        ['Colour and transform', 'Opaque sRGB → BT.601 luma → aligned 8×8 orthonormal DCT-II, DC untouched'],
        ['Modulation', '4 disjoint mid-frequency AC pairs ([1,8] [2,16] [9,17] [10,3]) via STDM QIM + single-rail DC headroom shift'],
        ['Key derivation', 'Argon2id (16 B salt, 64 MiB, t=3, p=1) → HKDF-SHA-256, 108 B of subkeys'],
        ['Encryption', 'Dual AES-256-GCM, inner header and payload, AAD = outer metadata ‖ W ‖ H'],
        ['Error correction', 'RS(110,46) outer metadata · RS(54,22) header · interleaved RS(128,96) payload'],
        ['Self-check', 'Closed-loop pixel and simulated JPEG 4:2:0 transport check before export. No LSB fallback.']
      ],
      'kv kv--wide kv--data'
    )
  );

  // 4. Four properties
  const sProps = makeSection('properties', 'Four properties, never conflated');
  sProps.appendChild(
    makeKv(
      [
        ['Confidentiality', 'A mandatory strong passphrase, Argon2id at 64 MiB, and AES-256-GCM. Keys cannot be recovered.'],
        ['Integrity', 'Dual AES-256-GCM tags, bound to the outer metadata and the image dimensions, reject tampering and unrepaired bit damage.'],
        ['Robustness', 'Tested through independent MozJPEG and libjpeg at quality 80, 4:2:0, and two passes at quality 85 across 180 real images. There is no crop, resize, or WebP survival claim.'],
        ['Stealth', 'Visually subtle. Statistical detectability depends on the image and on how full it is. This tool does not claim to be undetectable.']
      ],
      'kv kv--wide',
      true
    )
  );

  // 5. Legacy protocols
  const sLegacy = makeSection('legacy', 'Legacy protocols');
  sLegacy.appendChild(
    makeKv(
      [
        ['VG v2 · Capacity', 'AES-256-GCM with PBKDF2 at 600k rounds, in spatial bit planes. The PNG has to stay pixel-identical.'],
        ['VG v1 · Legacy', 'An unauthenticated, obfuscated format. Kept so old files still decode.'],
        ['M6 · Art', 'An unauthenticated 2-bpp buried image. It never shows an authenticated badge.']
      ],
      'kv kv--wide',
      true
    )
  );

  // 6. Privacy
  const sPrivacy = makeSection('privacy', 'Privacy');
  const privP = document.createElement('p');
  privP.append(
    document.createTextNode(
      'Everything runs in this tab, from self-hosted files, under a content security policy with '
    ),
    (() => {
      const m = document.createElement('span');
      m.className = 'mono';
      m.textContent = "connect-src 'none'";
      return m;
    })(),
    document.createTextNode(
      '. Passphrases stay in memory. If you choose to remember one, it goes to localStorage, where browser extensions can read it.'
    )
  );
  sPrivacy.appendChild(privP);

  body.append(sDelivery, sProfiles, sDeepwater, sProps, sLegacy, sPrivacy);
  doc.append(nav, body);
  page.append(head, doc);

  return page;
}
