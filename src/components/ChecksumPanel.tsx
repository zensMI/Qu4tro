import { useState } from 'react';
import { ShieldCheck, ShieldX } from 'lucide-react';
import { errorText, useT } from '../i18n';
import { verifyOutputs, type VerifyPart } from '../lib/tauri';

interface Props {
  files: string[];
}

export function ChecksumPanel({ files }: Props) {
  const [parts, setParts] = useState<VerifyPart[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useT();

  if (files.length === 0) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setParts(await verifyOutputs(files));
    } catch (e) {
      setParts(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const allOk = parts !== null && parts.every((p) => p.ok);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {allOk ? (
            <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          ) : (
            <ShieldX className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
          <p className="text-xs font-semibold text-slate-800">{t('checksum.title')}</p>
        </div>
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          {busy ? t('checksum.checking') : t('checksum.verify')}
        </button>
      </div>

      {parts && (
        <ul className="mt-2 space-y-1">
          {parts.map((part) => (
            <li key={part.name} className="flex items-center justify-between gap-3 text-[11px]">
              <span className="truncate font-mono text-slate-700">{part.name}</span>
              <span className={part.ok ? 'text-emerald-700' : 'text-red-600'}>
                {part.ok ? t('checksum.ok') : t('checksum.fail')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[11px] leading-relaxed text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
