import { SLIDER_MAX, SLIDER_MIN } from '../core/constants.ts';
import {
  ATTACK_MODES,
  MODE_CATALOG,
  type AttackMode,
  type ProtocolVersion,
  type RobustProfile
} from '../core/types.ts';

export const STORAGE_KEY = 'spectre_stego_prefs_v1';

export type ThemeMode = 'dark' | 'light';

export interface PersistedPrefs {
  mode: AttackMode;
  robustProfile: RobustProfile;
  key: string;
  rememberKey: boolean;
  opsecFilename: boolean;
  protocolVersion: ProtocolVersion;
  sliders: Record<AttackMode, number>;
  theme: ThemeMode;
}

function defaultSliders(): Record<AttackMode, number> {
  return {
    deepwater: 1,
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
    mode: 'deepwater',
    robustProfile: 'ROBUST_Q80',
    key: '',
    rememberKey: false,
    opsecFilename: true,
    protocolVersion: 'v3',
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
    const robustProfile: RobustProfile =
      parsed.robustProfile === 'ROBUST_Q85' ? 'ROBUST_Q85' : 'ROBUST_Q80';
    const rememberKey = parsed.rememberKey === true;
    const key = rememberKey && typeof parsed.key === 'string' ? parsed.key : '';
    const opsecFilename =
      typeof parsed.opsecFilename === 'boolean' ? parsed.opsecFilename : defaults.opsecFilename;
    const protocolVersion: ProtocolVersion =
      parsed.protocolVersion === 'v1'
        ? 'v1'
        : parsed.protocolVersion === 'v2'
          ? 'v2'
          : 'v3';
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
    return {
      mode,
      robustProfile,
      key,
      rememberKey,
      opsecFilename,
      protocolVersion,
      sliders,
      theme
    };
  } catch {
    return defaults;
  }
}

export function savePrefs(prefs: PersistedPrefs): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const safePayload: PersistedPrefs = {
      mode: prefs.mode,
      robustProfile: prefs.robustProfile,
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
