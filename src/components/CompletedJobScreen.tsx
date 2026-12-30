import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FolderOpen,
  RotateCcw,
  X,
} from 'lucide-react';
import { SAFE_CEILING_GB, formatMbPair, formatSizeMb } from '../core/engine';
import {
  formatDecimal,
  localizeBackend,
  useT,
  type TranslationKey,
} from '../i18n';
import { useFitStore } from '../store/useFitStore';
import { openPath } from '../lib/tauri';
import { TelegramPanel } from './TelegramPanel';
import { ChecksumPanel } from './ChecksumPanel';
import { DeliveryPanel } from './DeliveryPanel';

export function CompletedJobScreen() {
  const activeJob = useFitStore((s) => s.activeJob);
  const closeResult = useFitStore((s) => s.closeResult);
  const returnToVerdict = useFitStore((s) => s.returnToVerdict);
  const [copiedPath, setCopiedPath] = useState(false);
  const t = useT();

  if (!activeJob) return null;

  const isCompleted = activeJob.status === 'completed';
  const artifacts =
    activeJob.outputs && activeJob.outputs.length > 0 ? activeJob.outputs : activeJob.estimate.parts;
  const elapsedSec = activeJob.completedAt
    ? Math.max(1, Math.round((activeJob.completedAt - activeJob.startedAt) / 1000))
    : 1;

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(activeJob.outputDir);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1800);
    } catch {
      setCopiedPath(false);
    }
  };

  return (
    <section aria-labelledby="result-job-heading" className="rounded-xl border border-slate-200 bg-white">
      {/* Status Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-6 py-6">
        <div className="flex items-start gap-3.5">
          <div
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
              isCompleted
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-700'
            }`}
          >
            {isCompleted ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h1 id="result-job-heading" className="text-xl font-semibold text-slate-900">
              {isCompleted ? t('done.title') : t('done.cancelledTitle')}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700">{activeJob.id}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>
                {activeJob.mode === 'fit' ? t('common.fit') : t('common.split')} ·{' '}
                {activeJob.format.toUpperCase()} ·{' '}
                {t(`preset.${activeJob.preset}.label` as TranslationKey)}
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{elapsedSec}s</span>
            </p>
          </div>
        </div>
      </div>

      {/* Required Summary Fields: Fase + MB feitos/totais + Saída */}
      <div className="grid grid-cols-1 divide-y divide-slate-100 border-b border-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-6 py-4">
          <p className="text-xs font-medium text-slate-500">{t('done.phase')}</p>
          <p
            className={`mt-1 text-base font-semibold ${
              isCompleted ? 'text-emerald-700' : 'text-amber-700'
            }`}
            data-testid="completed-phase"
          >
            {localizeBackend(activeJob.progress.phase)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {isCompleted
              ? t('done.validated', { size: formatDecimal(SAFE_CEILING_GB, 2) })
              : t('done.tempDiscarded')}
          </p>
        </div>

        <div className="px-6 py-4">
          <p className="text-xs font-medium text-slate-500">{t('done.mb')}</p>
          <p
            className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums"
            data-testid="completed-mb"
          >
            {formatMbPair(activeJob.progress.processedMb, activeJob.progress.totalMb)}
          </p>
          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
            {t('done.percent', { percent: Math.round(activeJob.progress.percent) })}
          </p>
        </div>

        <div className="px-6 py-4">
          <p className="text-xs font-medium text-slate-500">{t('done.result')}</p>
          <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
            {isCompleted ? formatSizeMb(activeJob.estimate.estimatedOutputMb) : '—'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {isCompleted
              ? t(
                  artifacts.length === 1 ? 'done.ready.one' : 'done.ready.other',
                  { count: artifacts.length }
                )
              : t('done.none')}
          </p>
          {isCompleted && activeJob.ssim != null && (
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
              {t('done.ssim', { value: formatDecimal(activeJob.ssim, 3) })}
            </p>
          )}
        </div>
      </div>

      {/* Output Files List & Destination Folder */}
      <div className="px-6 py-6 space-y-5">
        {isCompleted ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                <span className="font-mono text-xs text-slate-800 truncate">
                  {activeJob.outputDir}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void openPath(activeJob.outputDir)}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Abrir pasta
              </button>
              <button
                type="button"
                onClick={handleCopyPath}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedPath ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700">{t('done.pathCopied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('done.copyPath')}
                  </>
                )}
              </button>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                {t('done.generated', { count: artifacts.length })}
              </p>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {artifacts.map((part) => (
                  <li
                    key={part.index}
                    className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
                  >
                    <span className="font-mono font-medium text-slate-900 truncate">
                      {part.filename}
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-emerald-700 font-medium">≤ 3,98 GB</span>
                      <span className="font-mono font-semibold text-slate-800 tabular-nums">
                        {formatSizeMb(part.estimatedMb)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <ChecksumPanel
              files={artifacts
                .map((part) => part.path)
                .filter((path): path is string => Boolean(path))}
            />

            <TelegramPanel
              jobId={activeJob.id}
              label={artifacts[0]?.filename?.replace(/\.[^.]+$/, '') || activeJob.id}
              files={artifacts
                .map((part) => part.path)
                .filter((path): path is string => Boolean(path))}
            />

            <DeliveryPanel
              files={artifacts
                .map((part) => part.path)
                .filter((path): path is string => Boolean(path))}
            />
          </>
        ) : (
          <p className="text-sm text-slate-600">
            {t('done.cancelledBody', { percent: Math.round(activeJob.progress.percent) })}
          </p>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 bg-slate-50/50 px-6 py-4 rounded-b-xl">
        {!isCompleted && (
          <button
            type="button"
            onClick={returnToVerdict}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {t('done.back')}
          </button>
        )}

        <button
          type="button"
          onClick={closeResult}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          {t('done.close')}
        </button>
      </div>
    </section>
  );
}
