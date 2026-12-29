import { useEffect, useState } from 'react';
import { Bug, Copy, RefreshCw, Trash2, X } from 'lucide-react';
import { localeFor, useT } from '../i18n';
import { clearLogs, hardwareInfo, readLogs, type HardwareInfo, type LogLine } from '../lib/tauri';

interface Props {
  open: boolean;
  onClose: () => void;
}

function formatLine(line: LogLine): string {
  const time = line.ts ? new Date(line.ts * 1000).toLocaleTimeString(localeFor()) : '--:--';
  const level = (line.level ?? 'info').toUpperCase();
  const job = line.job ? ` [${line.job.slice(0, 8)}]` : '';
  return `${time} ${level}${job} ${line.msg}`;
}

export function DebugPanel({ open, onClose }: Props) {
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const t = useT();

  const refresh = () => {
    readLogs(400)
      .then(setLogs)
      .catch(() => setLogs([]));
    hardwareInfo()
      .then(setHardware)
      .catch(() => setHardware(null));
  };

  useEffect(() => {
    if (!open) return;
    refresh();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const report = [
    t('debug.reportTitle'),
    t('debug.reportHardware', { value: hardware?.cpu_model ?? t('debug.unknown') }),
    t('debug.reportThreads', { value: hardware?.logical_cores ?? '?' }),
    t('debug.reportEncoders', {
      value: hardware?.hw_encoders.join(', ') || t('debug.none'),
    }),
    t('debug.reportFfmpeg', {
      value: hardware ? (hardware.ffmpeg_available ? t('debug.ok') : t('debug.missing')) : '?',
    }),
    '',
    ...logs.slice(-60).map(formatLine),
  ].join('\n');

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(report);
      setStatus(t('debug.reportCopied'));
    } catch {
      setStatus(t('debug.copyFailed'));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 px-4 py-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="debug-title"
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <Bug className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 id="debug-title" className="text-sm font-semibold text-slate-900">
              {t('debug.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('debug.close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-1 gap-2 text-[11px] text-slate-600 sm:grid-cols-2">
            <p>
              {t('debug.cpu')}{' '}
              <span className="text-slate-900">{hardware?.cpu_model ?? '...'}</span>
            </p>
            <p>
              {t('debug.threads')}{' '}
              <span className="text-slate-900">{hardware?.logical_cores ?? '...'}</span>
            </p>
            <p>
              {t('debug.ram')}{' '}
              <span className="text-slate-900">
                {hardware && hardware.ram_mb > 0
                  ? `${Math.round(hardware.ram_mb / 1024)} GB`
                  : '...'}
              </span>
            </p>
            <p>
              {t('debug.ffmpeg')}{' '}
              <span className="text-slate-900">
                {hardware
                  ? hardware.ffmpeg_available
                    ? t('debug.ok')
                    : t('debug.missing')
                  : '...'}
              </span>
            </p>
            <p className="sm:col-span-2">
              {t('debug.encoders')} {hardware?.hw_encoders.join(', ') || t('debug.none')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={refresh}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('debug.refresh')}
            </button>
            <button
              type="button"
              onClick={() => void copyReport()}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {t('debug.copyReport')}
            </button>
            <button
              type="button"
              onClick={() => {
                clearLogs()
                  .then(() => {
                    setLogs([]);
                    setStatus(t('debug.logCleared'));
                  })
                  .catch(() => setStatus(t('debug.clearFailed')));
              }}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('debug.clearLog')}
            </button>
            {status && <span className="text-[11px] text-slate-500">{status}</span>}
          </div>

          <div className="max-h-[45vh] overflow-auto rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            {logs.length === 0 ? (
              <p className="text-[11px] text-slate-500">{t('debug.empty')}</p>
            ) : (
              <ul className="space-y-0.5 font-mono text-[11px] leading-relaxed">
                {logs.slice(-300).map((line, index) => (
                  <li
                    key={`${line.ts ?? index}-${index}`}
                    className={line.level === 'error' ? 'text-red-600' : 'text-slate-700'}
                  >
                    {formatLine(line)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
