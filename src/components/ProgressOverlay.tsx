import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatEta } from '../core/engine';
import { formatDecimal, localizeBackend, useT } from '../i18n';
import { useFitStore } from '../store/useFitStore';

export function ProgressOverlay() {
  const lifecycle = useFitStore((s) => s.lifecycle);
  const activeJob = useFitStore((s) => s.activeJob);
  const minimized = useFitStore((s) => s.overlayMinimized);
  const toggleMinimized = useFitStore((s) => s.toggleOverlayMinimized);
  const t = useT();

  if (lifecycle !== 'running' || !activeJob) return null;

  const { progress } = activeJob;

  return (
    <aside
      aria-label={t('overlay.aria')}
      data-testid="progress-overlay"
      className="fixed bottom-4 right-4 z-40 w-[336px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-300 bg-white/95 backdrop-blur-sm shadow-lg"
    >
      {/* Overlay Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 truncate">
            {localizeBackend(progress.phase)}
          </p>
          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
            {activeJob.id} · 200 ms
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className="font-mono text-sm font-semibold text-[#0284C7] tabular-nums"
            data-testid="overlay-percent"
          >
            {formatDecimal(progress.percent, 1)}%
          </span>
          <button
            type="button"
            onClick={toggleMinimized}
            aria-label={minimized ? t('overlay.expand') : t('overlay.minimize')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            {minimized ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Slim live progress track */}
      <div className="px-4 pb-3">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full w-full origin-left rounded-full bg-[#0284C7] transition-transform duration-150 ease-out"
            style={{ transform: `scaleX(${Math.min(1, Math.max(0.01, progress.percent / 100))})` }}
          />
        </div>
      </div>

      {/* Expanded Live 200ms Metrics: Phase, Percent, Speed, ETA */}
      {!minimized && (
        <div className="grid grid-cols-2 divide-x divide-slate-100 border-t border-slate-100 bg-slate-50/70 rounded-b-xl">
          <div className="px-4 py-2.5">
            <p className="text-[11px] text-slate-500">{t('overlay.speed')}</p>
            <p
              className="font-mono text-xs font-semibold text-slate-900 tabular-nums"
              data-testid="overlay-speed"
            >
              {formatDecimal(progress.speedMbPerSec, 1)} MB/s
            </p>
          </div>
          <div className="px-4 py-2.5">
            <p className="text-[11px] text-slate-500">{t('overlay.eta')}</p>
            <p
              className="font-mono text-xs font-semibold text-slate-900 tabular-nums"
              data-testid="overlay-eta"
            >
              {formatEta(progress.etaSeconds)}
            </p>
          </div>
        </div>
      )}
    </aside>
  );
}
