import { useEffect, useState } from 'react';
import { FileText, Send } from 'lucide-react';
import {
  onTelegramProgress,
  telegramConfig,
  telegramManifest,
  telegramSend,
  type TelegramConfig,
  type TelegramUpload,
} from '../lib/tauri';
import { errorText, localizeBackend, useT } from '../i18n';

interface Props {
  jobId: string;
  label: string;
  files: string[];
}

export function TelegramPanel({ jobId, label, files }: Props) {
  const [config, setConfig] = useState<TelegramConfig | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const t = useT();

  useEffect(() => {
    let active = true;
    telegramConfig()
      .then((value) => {
        if (active) setConfig(value);
      })
      .catch(() => {
        if (active) setConfig(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void onTelegramProgress((progress) => {
      if (progress.job_id !== jobId) return;
      setStatus(progress.message);
      if (progress.status === 'done') setFinished(true);
      if (progress.status === 'error') setError(progress.message);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [jobId]);

  const destination = config?.use_mtproto
    ? config.mt_target.trim()
    : config?.chat_id.trim();
  const ready = Boolean(config && destination && files.length > 0);

  const send = async () => {
    setBusy(true);
    setError(null);
    setStatus(t('tgp.starting'));
    try {
      const records: TelegramUpload[] = await telegramSend(files, jobId, label);
      const sent = records.filter((r) => r.status === 'sent').length;
      setStatus(
        t('tgp.result', { sent, total: files.length }) +
          (records.some((r) => r.status === 'skipped') ? t('tgp.skipped') : '')
      );
      setFinished(true);
    } catch (e) {
      setError(errorText(e));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  const manifest = async () => {
    setError(null);
    try {
      const path = await telegramManifest(files, jobId, label);
      setStatus(t('tgp.manifestSaved', { path }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-800">{t('tgp.title')}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {destination
              ? t('tgp.destination', {
                  dest: destination,
                  kind: config?.use_mtproto
                    ? t('tgp.mtprotoAccount')
                    : t('tgp.botApi'),
                })
              : t('tgp.configure')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void manifest()}
            disabled={files.length === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            {t('tgp.manifest')}
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!ready || busy || finished}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? t('tgp.sending') : t('tgp.send')}
          </button>
        </div>
      </div>

      {files.length === 0 && (
        <p className="mt-2 text-[11px] text-slate-500">
          {t('tgp.noPaths')}
        </p>
      )}
      {status && (
        <p role="status" className="mt-2 text-[11px] leading-relaxed text-slate-600">
          {localizeBackend(status)}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[11px] leading-relaxed text-red-600">
          {localizeBackend(error)}
        </p>
      )}
    </div>
  );
}
