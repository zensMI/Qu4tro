import { useEffect, useState } from 'react';
import { AlertTriangle, Play, Trash2, X } from 'lucide-react';
import {
  journalDiscard,
  journalInterrupted,
  onJobProgress,
  onJobResult,
  resumeJob,
  type JournalEntry,
} from '../lib/tauri';
import { errorText, localizeBackend, useT } from '../i18n';
import { useFitStore } from '../store/useFitStore';

export function RecoveryBanner() {
  const loadHistory = useFitStore((s) => s.loadHistory);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  const refresh = () => {
    journalInterrupted()
      .then(setEntries)
      .catch(() => setEntries([]));
  };

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!activeId) return;
    let unlistenProgress: (() => void) | null = null;
    let unlistenResult: (() => void) | null = null;
    void onJobProgress((p) => {
      if (p.job_id !== activeId) return;
      setPercent(p.percent);
      setMessage(p.message);
    }).then((fn) => {
      unlistenProgress = fn;
    });
    void onJobResult((r) => {
      if (r.job_id !== activeId) return;
      setActiveId(null);
      setPercent(100);
      setMessage(
        r.outputs.length > 0
          ? t('recovery.resumedDone', { count: r.outputs.length })
          : t('recovery.resumedNone')
      );
      void loadHistory();
      journalDiscard(r.job_id).catch(() => {});
      setTimeout(refresh, 800);
    }).then((fn) => {
      unlistenResult = fn;
    });
    return () => {
      unlistenProgress?.();
      unlistenResult?.();
    };
  }, [activeId, loadHistory]);

  if (entries.length === 0 && !message) return null;

  const resume = async (entry: JournalEntry) => {
    setError(null);
    setMessage(t('recovery.starting'));
    setPercent(0);
    try {
      const id = await resumeJob(entry.id);
      setActiveId(id);
      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
    } catch (e) {
      setMessage(null);
      setError(errorText(e));
    }
  };

  const discard = async (entry: JournalEntry) => {
    try {
      await journalDiscard(entry.id);
      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-amber-900">
            {t('recovery.title')}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-800">
            {t('recovery.body')}
          </p>

          {entries.map((entry) => (
            <div
              key={entry.id}
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate font-mono text-[11px] font-medium text-slate-800">
                  {entry.output_name} · {entry.format.toUpperCase()} · {entry.mode}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {entry.output_dir}
                  {entry.error ? ` · ${localizeBackend(entry.error)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void resume(entry)}
                  disabled={activeId !== null}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-[#0284C7] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  {t('recovery.resume')}
                </button>
                <button
                  type="button"
                  onClick={() => void discard(entry)}
                  aria-label={t('recovery.discardAria')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}

          {activeId && (
            <p role="status" className="mt-2 text-[11px] text-amber-900">
              {t('recovery.resuming', { percent: percent.toFixed(0) })}
              {message ? ` · ${localizeBackend(message)}` : ''}
            </p>
          )}
          {message && !activeId && (
            <p role="status" className="mt-2 text-[11px] text-amber-900">
              {localizeBackend(message)}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-[11px] text-red-600">
              {error}
            </p>
          )}
        </div>
        {entries.length === 0 && (
          <button
            type="button"
            onClick={() => setMessage(null)}
            aria-label={t('recovery.close')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-amber-700 hover:bg-amber-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
