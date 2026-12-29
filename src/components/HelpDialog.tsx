import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useT, type TranslationKey } from '../i18n';

interface Props {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: { keys: string; actionKey: TranslationKey }[] = [
  { keys: '?', actionKey: 'help.openHelp' },
  { keys: 'Ctrl + ,', actionKey: 'help.openSettings' },
  { keys: 'Ctrl + D', actionKey: 'help.openDebug' },
  { keys: 'Ctrl + O', actionKey: 'help.pickFiles' },
  { keys: 'Esc', actionKey: 'help.closeDialogs' },
];

export function HelpDialog({ open, onClose }: Props) {
  const t = useT();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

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
        aria-labelledby="help-title"
        className="w-full max-w-sm rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 id="help-title" className="text-sm font-semibold text-slate-900">
              {t('help.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('help.close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <dl className="divide-y divide-slate-100 px-5 py-2">
          {SHORTCUTS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-3 py-2">
              <dt className="font-mono text-[11px] text-slate-900">{item.keys}</dt>
              <dd className="text-[11px] text-slate-600">{t(item.actionKey)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
