const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvg(
  width: number,
  height: number,
  paths: Array<{ tag: 'path' | 'circle'; attrs: Record<string, string> }>,
  extraClass?: string,
  strokeWidth = '1.3',
  strokeLinecap?: string
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  if (strokeLinecap) svg.setAttribute('stroke-linecap', strokeLinecap);
  svg.setAttribute('aria-hidden', 'true');
  if (extraClass) svg.setAttribute('class', extraClass);

  for (const p of paths) {
    const el = document.createElementNS(SVG_NS, p.tag);
    for (const [k, v] of Object.entries(p.attrs)) {
      el.setAttribute(k, v);
    }
    svg.appendChild(el);
  }
  return svg;
}

export function createThemeIcon(): SVGSVGElement {
  return makeSvg(16, 16, [
    { tag: 'circle', attrs: { cx: '8', cy: '8', r: '5.5' } },
    { tag: 'path', attrs: { d: 'M8 2.5a5.5 5.5 0 0 1 0 11z', fill: 'currentColor', stroke: 'none' } }
  ]);
}

export function createUploadIcon(): SVGSVGElement {
  return makeSvg(
    28,
    28,
    [
      { tag: 'path', attrs: { d: 'M14 19V5' } },
      { tag: 'path', attrs: { d: 'M8.5 10.5 14 5l5.5 5.5' } },
      { tag: 'path', attrs: { d: 'M4 18v5h20v-5' } }
    ],
    undefined,
    '1.3',
    'square'
  );
}

export function createArrowRightIcon(): SVGSVGElement {
  return makeSvg(
    14,
    14,
    [
      { tag: 'path', attrs: { d: 'M2 7h9' } },
      { tag: 'path', attrs: { d: 'M7.5 3.5 11 7l-3.5 3.5' } }
    ],
    undefined,
    '1.5',
    'square'
  );
}

export function createDownloadIcon(): SVGSVGElement {
  return makeSvg(
    14,
    14,
    [
      { tag: 'path', attrs: { d: 'M7 1v8' } },
      { tag: 'path', attrs: { d: 'M3.5 6 7 9.5 10.5 6' } },
      { tag: 'path', attrs: { d: 'M1.5 12.5h11' } }
    ],
    undefined,
    '1.5',
    'square'
  );
}

export function createChevronIcon(): SVGSVGElement {
  return makeSvg(10, 10, [{ tag: 'path', attrs: { d: 'M1.5 3.5 5 7l3.5-3.5' } }], 'chev', '1.3');
}
