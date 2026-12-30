import { useState } from 'react';
import { Archive, FolderOpen } from 'lucide-react';
import { prepareDeliveryFolder, generateDeliveryZip } from '../lib/tauri';

interface DeliveryPanelProps {
  files: string[];
}

export function DeliveryPanel({ files }: DeliveryPanelProps) {
  const [dest, setDest] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (files.length === 0) return null;

  const handleCopy = async () => {
    if (!dest.trim()) {
      setError('Informe a pasta de destino.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const msg = await prepareDeliveryFolder(files, dest.trim());
      setStatus(msg);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleZip = async () => {
    if (!dest.trim()) {
      setError('Informe o caminho do arquivo zip.');
      return;
    }
    const zipPath = dest.trim().endsWith('.zip') ? dest.trim() : `${dest.trim()}.zip`;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const msg = await generateDeliveryZip(files, zipPath);
      setStatus(msg);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-center gap-2">
        <Archive className="h-4 w-4 text-slate-500" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-slate-900">
          Entrega e compartilhamento
        </h3>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Copie as partes para uma pasta ou gere um zip de entrega.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={dest}
          onChange={(e) => setDest(e.target.value)}
          placeholder="~/Downloads/Vakum-Entrega"
          className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
        />
        <button
          type="button"
          onClick={handleCopy}
          disabled={busy}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Copiar para pasta
        </button>
        <button
          type="button"
          onClick={handleZip}
          disabled={busy}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
          Gerar zip
        </button>
      </div>
      {status && (
        <p role="status" className="mt-2 text-[11px] text-emerald-700">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[11px] text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
