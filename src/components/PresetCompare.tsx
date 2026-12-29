import { PRESET_OPTIONS, estimateOutput, formatSizeMb } from '../core/engine';
import { useT } from '../i18n';
import { useFitStore } from '../store/useFitStore';

export function PresetCompare() {
  const verdict = useFitStore((s) => s.verdict);
  const mode = useFitStore((s) => s.mode);
  const format = useFitStore((s) => s.format);
  const preset = useFitStore((s) => s.preset);
  const setPreset = useFitStore((s) => s.setPreset);
  const t = useT();

  if (!verdict) return null;

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-2.5">
        <p className="text-xs font-semibold text-slate-800">{t('compare.title')}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">{t('compare.desc')}</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {PRESET_OPTIONS.map((option) => {
          const estimate = estimateOutput(verdict, mode, format, option.id);
          const active = option.id === preset;
          return (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => setPreset(option.id)}
                aria-pressed={active}
                title={`${t(option.labelKey)}: ${t(option.descriptionKey)}`}
                className={`flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                  active ? 'bg-[#F0F9FF]/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900">{t(option.labelKey)}</p>
                  <p className="text-[11px] text-slate-500">{t(option.descriptionKey)}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                  <span>{formatSizeMb(estimate.estimatedOutputMb)}</span>
                  <span>
                    {estimate.parts.length}{' '}
                    {t(
                      estimate.parts.length === 1 ? 'common.part.one' : 'common.part.other'
                    )}
                  </span>
                  <span>{estimate.estimatedDurationSec}s</span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
