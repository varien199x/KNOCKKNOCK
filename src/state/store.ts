import { SLIDER_MAX, SLIDER_MIN } from '../core/constants.ts';
import { ATTACK_MODES, MODE_CATALOG, type AttackMode } from '../core/types.ts';

const STORAGE_KEY = 'spectre_stego_prefs_v1';

export type ThemeMode = 'dark' | 'light';

/**
 * Persisted preferences (US-10): ONLY key, mode, sliders, and theme are persisted.
 * Messages and images are NEVER stored in localStorage or sessionStorage.
 */
export interface PersistedPrefs {
  mode: AttackMode;
  key: string;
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
    const key = typeof parsed.key === 'string' ? parsed.key : '';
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
    return { mode, key, sliders, theme };
  } catch {
    return defaults;
  }
}

export function savePrefs(prefs: PersistedPrefs): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const safePayload: PersistedPrefs = {
      mode: prefs.mode,
      key: prefs.key,
      sliders: prefs.sliders,
      theme: prefs.theme
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safePayload));
  } catch {
    // Ignore storage quota or private-browsing exceptions
  }
}
