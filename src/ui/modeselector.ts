import { ATTACK_MODES, MODE_CATALOG, type AttackMode } from '../core/types.ts';

export interface ModeSelectorHandle {
  element: HTMLElement;
  setActive(mode: AttackMode): void;
}

export function createModeSelector(
  initialMode: AttackMode,
  onSelect: (mode: AttackMode) => void
): ModeSelectorHandle {
  const grid = document.createElement('div');
  grid.className = 'mode-grid';
  grid.setAttribute('role', 'radiogroup');
  grid.setAttribute('aria-label', 'Attack style');

  const buttons = new Map<AttackMode, HTMLButtonElement>();

  for (const modeId of ATTACK_MODES) {
    const meta = MODE_CATALOG[modeId];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-card';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', modeId === initialMode ? 'true' : 'false');
    btn.dataset.mode = modeId;
    btn.dataset.testid = `mode-card-${modeId}`;

    const head = document.createElement('div');
    head.className = 'mode-card-head';

    const code = document.createElement('span');
    code.className = 'mode-code';
    code.textContent = meta.code;

    const plane = document.createElement('span');
    plane.className = 'mode-plane';
    plane.textContent =
      typeof meta.bitPlane === 'number' ? `BIT ${meta.bitPlane}` : meta.bitPlane.toUpperCase();

    head.append(code, plane);

    const name = document.createElement('div');
    name.className = 'mode-name';
    name.textContent = meta.name;

    const desc = document.createElement('div');
    desc.className = 'mode-desc';
    desc.textContent = meta.shortDesc;

    btn.append(head, name, desc);
    btn.addEventListener('click', () => onSelect(modeId));
    grid.appendChild(btn);
    buttons.set(modeId, btn);
  }

  return {
    element: grid,
    setActive(mode: AttackMode): void {
      for (const [id, btn] of buttons.entries()) {
        btn.setAttribute('aria-checked', id === mode ? 'true' : 'false');
      }
    }
  };
}
