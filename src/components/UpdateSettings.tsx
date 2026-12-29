import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { Update } from '@tauri-apps/plugin-updater';
import { useT } from '../i18n';

type Phase = 'idle' | 'checking' | 'latest' | 'available' | 'working' | 'error';

/** Item 148: automatic update from the signed release feed. */
export function UpdateSettings() {
  const t = useT();
  const [current, setCurrent] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [version, setVersion] = useState('');
  const [percent, setPercent] = useState(0);
  const [update, setUpdate] = useState<Update | null>(null);

  useEffect(() => {
    let disposed = false;
    void import('@tauri-apps/api/app')
      .then((mod) => mod.getVersion())
      .then((value) => {
        if (!disposed) setCurrent(value);
      })
      .catch(() => {
        // Outside the desktop shell there is no version to show.
      });
    return () => {
      disposed = true;
    };
  }, []);

  const checkNow = async () => {
    setPhase('checking');
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const result = await check();
      if (!result) {
        setUpdate(null);
        setPhase('latest');
        return;
      }
      setUpdate(result);
      setVersion(result.version);
      setPhase('available');
    } catch {
      setPhase('error');
    }
  };

  const install = async () => {
    if (!update) return;
    setPhase('working');
    setPercent(0);
    let total = 0;
    let done = 0;
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0;
        } else if (event.event === 'Progress') {
          done += event.data.chunkLength;
          if (total > 0) setPercent(Math.round((done / total) * 100));
        }
      });
      setPhase('latest');
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch {
      setPhase('error');
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-center gap-2">
        <RefreshCw className="h-4 w-4 text-slate-500" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-slate-900">{t('update.title')}</h3>
      </div>

      <p className="mt-1 text-[11px] text-slate-500">
        {current ? t('update.current', { version: current }) : null}
      </p>

      {phase === 'latest' && (
        <p role="status" className="mt-1 text-[11px] text-slate-600">
          {t('update.upToDate')}
        </p>
      )}
      {phase === 'available' && (
        <p role="status" className="mt-1 text-[11px] text-[#0369A1]">
          {t('update.available', { version })}
        </p>
      )}
      {phase === 'working' && (
        <p role="status" className="mt-1 text-[11px] text-slate-600">
          {t('update.installing', { percent })}
        </p>
      )}
      {phase === 'error' && (
        <p role="alert" className="mt-1 text-[11px] text-red-600">
          {t('update.failed')}
        </p>
      )}

      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void checkNow()}
          disabled={phase === 'checking' || phase === 'working'}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {phase === 'checking' ? t('update.checking') : t('update.check')}
        </button>
        {phase === 'available' && (
          <button
            type="button"
            onClick={() => void install()}
            className="inline-flex min-h-[32px] items-center rounded-lg bg-[#0284C7] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0369A1] cursor-pointer"
          >
            {t('update.install')}
          </button>
        )}
      </div>
    </section>
  );
}
