import { SLIDER_MAX, SLIDER_MIN } from '../core/constants.ts';
import {
  ATTACK_MODES,
  MODE_CATALOG,
  type AttackMode,
  type ProtocolVersion
} from '../core/types.ts';

export const STORAGE_KEY = 'spectre_stego_prefs_v1';

export type ThemeMode = 'dark' | 'light';

/**
 * Persisted preferences (A5 / US-10):
 *  - Mode, sliders, theme, protocolVersion, and export OPSEC preference persist in localStorage.
 *  - Passphrase (`key`) is NOT persisted by default (volatile RAM only) because localStorage
 *    is readable by browser extensions with storage permissions. Users must explicitly opt in
 *    via `rememberKey: true` to persist their passphrase.
 *  - Messages and images are NEVER stored.
 */
export interface PersistedPrefs {
  mode: AttackMode;
  key: string;
  rememberKey: boolean;
  opsecFilename: boolean;
  protocolVersion: ProtocolVersion;
  sliders: Record<AttackMode, number>;
  theme: ThemeMode;
}

function defaultSliders(): Record<AttackMode, number> {
  return {
    ghost: MODE_CATALOG.ghost.sliderDefault,
    storm: MODE_CATALOG.storm.sliderDefault,
    edge: MODE_CATALOG.edge.sliderDefault,
    fringe: MODE_CATALOG.fringe.sliderDefault,
    glitch: MODE_CATALOG.glitch.sliderDefault,
    mask: MODE_CATALOG.mask.sliderDefault
  };
}

export function getDefaultPrefs(): PersistedPrefs {
  return {
    mode: 'ghost',
    key: '',
    rememberKey: false,
    opsecFilename: true,
    protocolVersion: 'v2',
    sliders: defaultSliders(),
    theme: 'dark'
  };
}

export function loadPrefs(): PersistedPrefs {
  const defaults = getDefaultPrefs();
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedPrefs>;
    const mode =
      parsed.mode && ATTACK_MODES.includes(parsed.mode) ? parsed.mode : defaults.mode;
    const rememberKey = parsed.rememberKey === true;
    const key = rememberKey && typeof parsed.key === 'string' ? parsed.key : '';
    const opsecFilename =
      typeof parsed.opsecFilename === 'boolean' ? parsed.opsecFilename : defaults.opsecFilename;
    const protocolVersion: ProtocolVersion = parsed.protocolVersion === 'v1' ? 'v1' : 'v2';
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';
    const sliders = defaultSliders();
    if (parsed.sliders && typeof parsed.sliders === 'object') {
      for (const m of ATTACK_MODES) {
        const val = parsed.sliders[m];
        if (typeof val === 'number' && Number.isFinite(val)) {
          sliders[m] = Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, Math.round(val)));
        }
      }
    }
    return { mode, key, rememberKey, opsecFilename, protocolVersion, sliders, theme };
  } catch {
    return defaults;
  }
}

export function savePrefs(prefs: PersistedPrefs): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const safePayload: PersistedPrefs = {
      mode: prefs.mode,
      // Strict OPSEC: never write passphrase to localStorage unless user explicitly opted in
      key: prefs.rememberKey ? prefs.key : '',
      rememberKey: prefs.rememberKey,
      opsecFilename: prefs.opsecFilename,
      protocolVersion: prefs.protocolVersion,
      sliders: prefs.sliders,
      theme: prefs.theme
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safePayload));
  } catch {
    // Ignore storage quota or private-browsing exceptions
  }
}
