import { useRef, useState } from 'react';
import { Download, Palette, RotateCcw, Upload } from 'lucide-react';
import { PRESET_OPTIONS, type JobPreset } from '../core/engine';
import {
  LANGUAGE_OPTIONS,
  errorText,
  useI18n,
  useT,
  type TranslationKey,
} from '../i18n';
import { previewOutputName } from '../lib/outputName';
import { pruneHistory } from '../lib/tauri';
import { useFitStore } from '../store/useFitStore';
import { DEFAULT_PREFS, usePrefs, type PresetByKind, type ThemeMode } from '../store/usePrefs';

const KINDS: { id: keyof PresetByKind; labelKey: TranslationKey }[] = [
  { id: 'video', labelKey: 'appearance.kind.video' },
  { id: 'audio', labelKey: 'appearance.kind.audio' },
  { id: 'image', labelKey: 'appearance.kind.image' },
  { id: 'mixed', labelKey: 'appearance.kind.mixed' },
];

const THEMES: { id: ThemeMode; labelKey: TranslationKey }[] = [
  { id: 'light', labelKey: 'appearance.light' },
  { id: 'dark', labelKey: 'appearance.dark' },
  { id: 'system', labelKey: 'appearance.system' },
];

const TEXT_SIZES: { id: 'small' | 'normal' | 'large'; label: string }[] = [
  { id: 'small', label: 'Pequeno' },
  { id: 'normal', label: 'Normal' },
  { id: 'large', label: 'Grande' },
];

export function AppearanceSettings() {
  const prefs = usePrefs();
  const verdict = useFitStore((s) => s.verdict);
  const format = useFitStore((s) => s.format);
  const defaultOutputDir = useFitStore((s) => s.defaultOutputDir);
  const defaultPreset = useFitStore((s) => s.defaultPreset);
  const loadHistory = useFitStore((s) => s.loadHistory);
  const setSettings = useFitStore((s) => s.setSettings);

  const [profileName, setProfileName] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const t = useT();
  const language = useI18n((s) => s.language);
  const setLanguage = useI18n((s) => s.setLanguage);

  const exportPrefs = () => {
    const data = JSON.stringify(
      {
        theme: prefs.theme,
        presetByKind: prefs.presetByKind,
        pattern: prefs.pattern,
        retentionDays: prefs.retentionDays,
        debug: prefs.debug,
        notify: prefs.notify,
        profiles: prefs.profiles,
      },
      null,
      2
    );
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'vakum-config.json';
    link.click();
    URL.revokeObjectURL(url);
    setStatus(t('appearance.exported'));
  };

  const importPrefs = async (file: File) => {
    const text = await file.text();
    const failure = prefs.importPrefs(text);
    setStatus(failure ? null : t('appearance.imported'));
    setError(failure);
  };

  const applyRetention = async () => {
    if (prefs.retentionDays === 0) {
      setStatus(t('appearance.retentionOff'));
      return;
    }
    try {
      const removed = await pruneHistory(prefs.retentionDays);
      await loadHistory();
      setStatus(
        t('appearance.retentionApplied', { count: removed, days: prefs.retentionDays })
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  const previewItems = verdict?.items ?? [];

  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-center gap-2">
        <Palette className="h-4 w-4 text-slate-500" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-slate-900">{t('appearance.title')}</h3>
      </div>

      <fieldset className="mt-3">
        <legend className="text-[11px] font-medium text-slate-700">{t('appearance.theme')}</legend>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {THEMES.map((item) => {
            const active = prefs.theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => prefs.setTheme(item.id)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0284C7] bg-[#F0F9FF]/70 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {t(item.labelKey)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="mt-3">
        <legend className="text-[11px] font-medium text-slate-700">Tamanho do texto</legend>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {TEXT_SIZES.map((item) => {
            const active = prefs.textSize === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => prefs.setTextSize(item.id)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0284C7] bg-[#F0F9FF]/70 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="mt-3">
        <legend className="text-[11px] font-medium text-slate-700">
          {t('appearance.language')}
        </legend>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {LANGUAGE_OPTIONS.map((item) => {
            const active = language === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setLanguage(item.id)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0284C7] bg-[#F0F9FF]/70 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {KINDS.map((kind) => (
          <label key={kind.id} className="text-[11px] font-medium text-slate-700">
            {t('appearance.presetFor', { kind: t(kind.labelKey) })}
            <select
              value={prefs.presetByKind[kind.id] ?? ''}
              onChange={(event) =>
                prefs.setPresetForKind(
                  kind.id,
                  event.target.value === '' ? null : (event.target.value as JobPreset)
                )
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900"
            >
              <option value="">{t('appearance.useDefault')}</option>
              {PRESET_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <label className="mt-3 block text-[11px] font-medium text-slate-700">
        {t('appearance.pattern')}
        <input
          type="text"
          value={prefs.pattern}
          onChange={(event) => prefs.setPattern(event.target.value)}
          placeholder="{nome}"
          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
        />
      </label>
      <p className="mt-1 font-mono text-[11px] text-slate-500">
        {t('appearance.preview')}{' '}
        {previewItems.length > 0
          ? previewOutputName(previewItems, format, prefs.pattern)
          : `${prefs.pattern}.zip`}{' '}
        {t('appearance.tokens')}
      </p>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-medium text-slate-700">
          {t('appearance.retention')}
          <input
            type="number"
            min={0}
            value={prefs.retentionDays}
            onChange={(event) => prefs.setRetentionDays(Number(event.target.value) || 0)}
            className="mt-1 w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
          />
        </label>
        <button
          type="button"
          onClick={() => void applyRetention()}
          className="inline-flex min-h-[32px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          {t('appearance.applyRetention')}
        </button>
      </div>

      <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
        <p className="text-[11px] font-medium text-slate-700">{t('appearance.profiles')}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={profileName}
            onChange={(event) => setProfileName(event.target.value)}
            placeholder={t('appearance.profileName')}
            className="min-w-[140px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
          />
          <button
            type="button"
            onClick={() => {
              prefs.saveProfile(profileName, defaultOutputDir, defaultPreset, prefs.pattern);
              setProfileName('');
              setStatus(t('appearance.profileSaved'));
            }}
            className="inline-flex min-h-[32px] items-center rounded-lg bg-[#0284C7] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0369A1] cursor-pointer"
          >
            {t('appearance.saveProfile')}
          </button>
        </div>
        {prefs.profiles.length > 0 && (
          <ul className="mt-2 space-y-1">
            {prefs.profiles.map((profile) => (
              <li key={profile.id} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-slate-700">
                  {profile.name} · {profile.preset} · {profile.pattern}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSettings(profile.outputDir, profile.preset);
                      prefs.setPattern(profile.pattern);
                      setStatus(t('appearance.profileApplied', { name: profile.name }));
                    }}
                    className="text-[#0369A1] hover:underline cursor-pointer"
                  >
                    {t('common.apply')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Remover este perfil?')) prefs.deleteProfile(profile.id);
                    }}
                    className="text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    {t('common.remove')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={exportPrefs}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {t('appearance.export')}
        </button>
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          {t('appearance.import')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importPrefs(file);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => {
            prefs.resetDefaults();
            setStatus(t('appearance.restored'));
          }}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('appearance.reset')}
        </button>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
          <input
            type="checkbox"
            checked={prefs.debug}
            onChange={(event) => prefs.setDebug(event.target.checked)}
            className="h-3.5 w-3.5 accent-[#0284C7]"
          />
          {t('appearance.showDebug')}
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
          <input
            type="checkbox"
            checked={prefs.notify}
            onChange={(event) => prefs.setNotify(event.target.checked)}
            className="h-3.5 w-3.5 accent-[#0284C7]"
          />
          {t('appearance.notify')}
        </label>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        {t('appearance.defaultProfile', {
          pattern: DEFAULT_PREFS.pattern,
          preset: defaultPreset,
        })}
      </p>

      {status && (
        <p role="status" className="mt-1 text-[11px] text-slate-600">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1 text-[11px] text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
