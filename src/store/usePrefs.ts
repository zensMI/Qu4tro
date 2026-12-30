import { create } from 'zustand';
import { t } from '../i18n';
import type { FileKind, JobPreset } from '../core/engine';

export type ThemeMode = 'light' | 'dark' | 'system';
export type TextSize = 'small' | 'normal' | 'large';

export interface Profile {
  id: string;
  name: string;
  outputDir: string;
  preset: JobPreset;
  pattern: string;
}

export type PresetByKind = Record<'video' | 'audio' | 'image' | 'mixed', JobPreset | null>;

export interface Prefs {
  theme: ThemeMode;
  textSize: TextSize;
  presetByKind: PresetByKind;
  pattern: string;
  retentionDays: number;
  debug: boolean;
  notify: boolean;
  profiles: Profile[];
  onboarded: boolean;
}

const STORAGE_KEY = 'vakum_prefs_v1';

export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  textSize: 'normal',
  presetByKind: { video: null, audio: null, image: null, mixed: null },
  pattern: '{nome}',
  retentionDays: 0,
  debug: false,
  notify: true,
  profiles: [],
  onboarded: false,
};

function readPrefs(): Prefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      theme:
        parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
          ? parsed.theme
          : DEFAULT_PREFS.theme,
      textSize:
        parsed.textSize === 'small' || parsed.textSize === 'normal' || parsed.textSize === 'large'
          ? parsed.textSize
          : DEFAULT_PREFS.textSize,
      presetByKind: { ...DEFAULT_PREFS.presetByKind, ...(parsed.presetByKind ?? {}) },
      pattern:
        typeof parsed.pattern === 'string' && parsed.pattern.trim().length > 0
          ? parsed.pattern
          : DEFAULT_PREFS.pattern,
      retentionDays:
        typeof parsed.retentionDays === 'number' && parsed.retentionDays >= 0
          ? parsed.retentionDays
          : DEFAULT_PREFS.retentionDays,
      debug: Boolean(parsed.debug),
      notify: typeof parsed.notify === 'boolean' ? parsed.notify : true,
      profiles: Array.isArray(parsed.profiles) ? (parsed.profiles as Profile[]) : [],
      onboarded: Boolean(parsed.onboarded),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writePrefs(prefs: Prefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be blocked. The app keeps working with in-memory values.
  }
}

interface PrefsState extends Prefs {
  setTheme: (theme: ThemeMode) => void;
  setTextSize: (size: TextSize) => void;
  setPresetForKind: (kind: keyof PresetByKind, preset: JobPreset | null) => void;
  setPattern: (pattern: string) => void;
  setRetentionDays: (days: number) => void;
  setDebug: (debug: boolean) => void;
  setNotify: (notify: boolean) => void;
  saveProfile: (name: string, outputDir: string, preset: JobPreset, pattern: string) => void;
  deleteProfile: (id: string) => void;
  setOnboarded: (done: boolean) => void;
  resetDefaults: () => void;
  importPrefs: (raw: string) => string | null;
}

const initial = typeof window !== 'undefined' ? readPrefs() : DEFAULT_PREFS;

export const usePrefs = create<PrefsState>((set, get) => {
  const persist = (patch: Partial<Prefs>) => {
    set(patch as PrefsState);
    const state = { ...get(), ...patch } as Prefs;
    writePrefs({
      theme: state.theme,
      textSize: state.textSize,
      presetByKind: state.presetByKind,
      pattern: state.pattern,
      retentionDays: state.retentionDays,
      debug: state.debug,
      notify: state.notify,
      profiles: state.profiles,
      onboarded: state.onboarded,
    });
  };

  return {
    ...initial,
    setTheme: (theme) => persist({ theme }),
    setTextSize: (textSize) => persist({ textSize }),
    setPresetForKind: (kind, preset) =>
      persist({ presetByKind: { ...get().presetByKind, [kind]: preset } }),
    setPattern: (pattern) => persist({ pattern: pattern.trim() || DEFAULT_PREFS.pattern }),
    setRetentionDays: (days) => persist({ retentionDays: Math.max(0, Math.round(days)) }),
    setDebug: (debug) => persist({ debug }),
    setNotify: (notify) => persist({ notify }),
    saveProfile: (name, outputDir, preset, pattern) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const profiles = get().profiles.filter((p) => p.name !== trimmed);
      persist({
        profiles: [
          ...profiles,
          { id: `p_${Date.now()}`, name: trimmed, outputDir, preset, pattern },
        ],
      });
    },
    deleteProfile: (id) => persist({ profiles: get().profiles.filter((p) => p.id !== id) }),
    setOnboarded: (done) => persist({ onboarded: done }),
    resetDefaults: () => persist({ ...DEFAULT_PREFS, onboarded: get().onboarded, textSize: get().textSize }),
    importPrefs: (raw) => {
      try {
        const parsed = JSON.parse(raw) as Partial<Prefs>;
        if (typeof parsed !== 'object' || parsed === null) return t('error.importInvalid');
        persist({
          theme:
            parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
              ? parsed.theme
              : get().theme,
          presetByKind: { ...get().presetByKind, ...(parsed.presetByKind ?? {}) },
          pattern:
            typeof parsed.pattern === 'string' && parsed.pattern.trim().length > 0
              ? parsed.pattern
              : get().pattern,
          retentionDays:
            typeof parsed.retentionDays === 'number' ? parsed.retentionDays : get().retentionDays,
          debug: typeof parsed.debug === 'boolean' ? parsed.debug : get().debug,
          notify: typeof parsed.notify === 'boolean' ? parsed.notify : get().notify,
          profiles: Array.isArray(parsed.profiles)
            ? (parsed.profiles as Profile[])
            : get().profiles,
        });
        return null;
      } catch {
        return t('error.importRead');
      }
    },
  };
});

export function presetForKind(kind: FileKind | 'mixed'): JobPreset | null {
  const map = usePrefs.getState().presetByKind;
  if (kind === 'video' || kind === 'audio' || kind === 'image') return map[kind];
  return map.mixed;
}

export const PATTERN_TOKENS = ['{nome}', '{data}'];
