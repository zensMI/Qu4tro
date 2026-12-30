import { useEffect, useState } from 'react';
import { Settings, X } from 'lucide-react';
import { PRESET_OPTIONS, type JobPreset } from '../core/engine';
import { useT } from '../i18n';
import { useFitStore } from '../store/useFitStore';
import { TelegramSettings } from './TelegramSettings';
import { PerformanceSettings } from './PerformanceSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { UpdateSettings } from './UpdateSettings';

export function SettingsDialog() {
  const open = useFitStore((s) => s.settingsOpen);
  const close = useFitStore((s) => s.closeSettings);
  const save = useFitStore((s) => s.setSettings);
  const defaultOutputDir = useFitStore((s) => s.defaultOutputDir);
  const defaultPreset = useFitStore((s) => s.defaultPreset);

  const [dir, setDir] = useState(defaultOutputDir);
  const [preset, setPreset] = useState<JobPreset>(defaultPreset);
  const t = useT();

  useEffect(() => {
    if (open) {
      setDir(defaultOutputDir);
      setPreset(defaultPreset);
    }
  }, [open, defaultOutputDir, defaultPreset]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 px-4 py-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 id="settings-title" className="text-sm font-semibold text-slate-900">
              {t('settings.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={t('settings.close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            save(dir, preset);
          }}
        >
          <div className="space-y-4 px-5 py-4">
            <div>
              <label htmlFor="default-output-dir" className="block text-sm font-semibold text-slate-900">
                {t('settings.defaultDir')}
              </label>
              <input
                id="default-output-dir"
                type="text"
                value={dir}
                onChange={(event) => setDir(event.target.value)}
                placeholder="~/Downloads/Qu4tro"
                className="mt-2 w-full rounded-lg border border-slate-200 px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
              />
              <p className="mt-1 text-xs text-slate-500">
                {t('settings.defaultDirHint')}
              </p>
            </div>

            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">
                {t('settings.defaultPreset')}
              </legend>
              <div className="mt-2 grid grid-cols-1 gap-2">
                {PRESET_OPTIONS.map((option) => {
                  const active = preset === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPreset(option.id)}
                      className={`rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer ${
                        active
                          ? 'border-[#0284C7] bg-[#F0F9FF]/70'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <span className="text-sm font-medium text-slate-900">
                        {t(option.labelKey)}
                      </span>
                      <span className="ml-2 text-xs text-slate-500">
                        {t(option.descriptionKey)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <AppearanceSettings />

            <PerformanceSettings />

            <TelegramSettings />

            <UpdateSettings />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 rounded-b-xl">
            <button
              type="button"
              onClick={close}
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400 cursor-pointer"
            >
              {t('settings.cancel')}
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#0284C7] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0369A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
            >
              {t('settings.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
