import { useState } from 'react';
import { Check, Copy, OctagonX } from 'lucide-react';
import { formatEta, formatMbPair } from '../core/engine';
import { formatDecimal, localizeBackend, useT, type TranslationKey } from '../i18n';
import { useFitStore } from '../store/useFitStore';

const SPLIT_STEP_KEYS: TranslationKey[] = [
  'run.step.split.1',
  'run.step.split.2',
  'run.step.split.3',
  'run.step.split.4',
];

const FIT_STEP_KEYS: TranslationKey[] = [
  'run.step.fit.1',
  'run.step.fit.2',
  'run.step.fit.3',
  'run.step.fit.4',
];

export function RunningJobScreen() {
  const activeJob = useFitStore((s) => s.activeJob);
  const cancelJob = useFitStore((s) => s.cancelJob);
  const [copiedId, setCopiedId] = useState(false);
  const t = useT();

  if (!activeJob) return null;

  const { progress } = activeJob;
  const stepKeys = activeJob.mode === 'split' ? SPLIT_STEP_KEYS : FIT_STEP_KEYS;

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(activeJob.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      setCopiedId(false);
    }
  };

  return (
    <section aria-labelledby="running-job-heading" className="rounded-xl border border-slate-200 bg-white">
      {/* Header with Job ID */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-5">
        <div>
          <h1 id="running-job-heading" className="text-lg font-semibold text-slate-900">
            {t('run.title')}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{t('run.jobId')}</span>
            <span className="font-mono font-medium text-slate-900" data-testid="job-id">
              {activeJob.id}
            </span>
            <button
              type="button"
              onClick={handleCopyId}
              aria-label={t('run.copyId')}
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              {copiedId ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">{t('common.copied')}</span>
                </>
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
            <span aria-hidden="true">·</span>
            <span>
              {activeJob.mode === 'fit' ? t('common.fit') : t('common.split')} ·{' '}
              {activeJob.format.toUpperCase()} ·
              {t(`preset.${activeJob.preset}.label` as TranslationKey)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={cancelJob}
          className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition-colors duration-150 hover:border-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <OctagonX className="h-4 w-4" aria-hidden="true" />
          {t('run.cancel')}
        </button>
      </div>

      {/* Big Progress Readout */}
      <div className="px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">{t('run.currentPhase')}</p>
            <p className="mt-1 text-xl font-semibold text-slate-900" data-testid="running-phase">
              {localizeBackend(progress.phase)}
            </p>
          </div>
          <p
            className="font-mono text-4xl font-semibold tracking-tight text-[#0284C7] tabular-nums"
            data-testid="running-percent"
          >
            {Math.round(progress.percent)}%
          </p>
        </div>

        {/* Compositor-only transform progress track */}
        <div
          role="progressbar"
          aria-label={t('run.progressAria')}
          aria-valuenow={Math.round(progress.percent)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
        >
          <div
            className="h-full w-full origin-left rounded-full bg-[#0284C7] transition-transform duration-150 ease-out"
            style={{ transform: `scaleX(${Math.min(1, Math.max(0.01, progress.percent / 100))})` }}
          />
        </div>

        {/* Live Telemetry Grid */}
        <div className="grid grid-cols-1 divide-y divide-slate-100 rounded-lg border border-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3.5">
            <p className="text-xs text-slate-500">{t('run.mb')}</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums" data-testid="running-mb">
              {formatMbPair(progress.processedMb, progress.totalMb)}
            </p>
          </div>

          <div className="px-4 py-3.5">
            <p className="text-xs text-slate-500">{t('run.eta')}</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums" data-testid="running-eta">
              {formatEta(progress.etaSeconds)}
            </p>
          </div>

          <div className="px-4 py-3.5">
            <p className="text-xs text-slate-500">{t('run.speed')}</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatDecimal(progress.speedMbPerSec, 1)} MB/s
            </p>
          </div>
        </div>

        {progress.fileTotal > 0 && (
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2">
              <span className="text-xs font-medium text-slate-500">{t('run.currentFile')}</span>
              <span className="font-mono text-xs text-slate-700 tabular-nums">
                {t('run.fileOf', { index: progress.fileIndex, total: progress.fileTotal })}
              </span>
            </div>
            <p className="truncate px-4 py-2 font-mono text-xs text-slate-800">
              {progress.currentFile ?? t('run.preparingFiles')}
            </p>
            {activeJob.items.length > 1 && (
              <ul className="max-h-36 divide-y divide-slate-100 overflow-auto border-t border-slate-100">
                {activeJob.items.map((item, index) => {
                  const position = index + 1;
                  const done = position < progress.fileIndex;
                  const current = position === progress.fileIndex;
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs"
                    >
                      <span
                        className={`truncate ${
                          current ? 'font-medium text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {item.name}
                      </span>
                      <span
                        className={`shrink-0 ${
                          done
                            ? 'text-emerald-700'
                            : current
                            ? 'text-[#0369A1]'
                            : 'text-slate-400'
                        }`}
                      >
                        {done ? t('run.done') : current ? t('run.inProgress') : t('run.queued')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Live Status Message */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
          <p className="text-xs font-medium text-slate-500">{t('run.message')}</p>
          <p className="mt-1 font-mono text-xs text-slate-800 break-words" data-testid="running-message">
            {localizeBackend(progress.message)}
          </p>
        </div>

        {/* Stepper Pipeline */}
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4 pt-1">
          {stepKeys.map((stepKey, idx) => {
            const stepLabel = t(stepKey);
            const stepNum = idx + 1;
            const isDone = progress.phaseIndex > stepNum;
            const isActive = progress.phaseIndex === stepNum;
            return (
              <li
                key={stepKey}
                className={`rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                  isDone
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                    : isActive
                    ? 'border-[#0284C7] bg-[#F0F9FF]/70 text-slate-900 font-medium'
                    : 'border-slate-200 bg-white text-slate-400'
                }`}
              >
                <span className="font-mono text-[11px] block">
                  0{stepNum}
                </span>
                <span className="mt-0.5 block leading-snug">{stepLabel}</span>
              </li>
            );
          })}
        </ol>

        {/* Output Destination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <span>
            {t('run.destination')}{' '}
            <span className="font-mono text-slate-700">{activeJob.outputDir}</span>
          </span>
          <span>{t('run.refresh')}</span>
        </div>
      </div>
    </section>
  );
}
