import { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, ListOrdered, Play, Trash2 } from 'lucide-react';
import { useT, type TranslationKey } from '../i18n';
import { useFitStore } from '../store/useFitStore';

export function QueuePanel() {
  const queue = useFitStore((s) => s.queue);
  const lifecycle = useFitStore((s) => s.lifecycle);
  const startNextQueued = useFitStore((s) => s.startNextQueued);
  const removeQueued = useFitStore((s) => s.removeQueued);
  const moveQueued = useFitStore((s) => s.moveQueued);
  const moveQueuedTo = useFitStore((s) => s.moveQueuedTo);
  const updateQueued = useFitStore((s) => s.updateQueued);
  const clearQueue = useFitStore((s) => s.clearQueue);
  const [dragId, setDragId] = useState<string | null>(null);
  const t = useT();

  if (queue.length === 0) return null;

  return (
    <aside aria-labelledby="queue-heading" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 id="queue-heading" className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <ListOrdered className="h-4 w-4 text-slate-500" aria-hidden="true" />
            {t('queue.title')}
          </h2>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {t(queue.length === 1 ? 'queue.waiting.one' : 'queue.waiting.other', {
              count: queue.length,
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={clearQueue}
          aria-label={t('queue.clearAria')}
          className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-red-600 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {t('queue.clear')}
        </button>
      </div>

      <div className="space-y-2 px-5 py-3">
        <p className="text-[11px] text-slate-500">
          {t('queue.limit')}
        </p>
        <button
          type="button"
          onClick={() => void startNextQueued()}
          disabled={lifecycle === 'running'}
          className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0369A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          {lifecycle === 'running' ? t('queue.waitingCurrent') : t('queue.startNext')}
        </button>

        <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
          {queue.map((job, index) => (
            <li
              key={job.id}
              draggable
              onDragStart={() => setDragId(job.id)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragId && dragId !== job.id) moveQueuedTo(dragId, index);
                setDragId(null);
              }}
              onDragEnd={() => setDragId(null)}
              className={`space-y-1 px-3 py-2 transition-colors ${
                dragId === job.id ? 'bg-[#F0F9FF]/70' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-1.5">
                  <GripVertical
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300"
                    aria-hidden="true"
                  />
                  <p className="truncate text-xs font-medium text-slate-900" title={job.label}>
                    {job.label}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    onClick={() => moveQueued(job.id, -1)}
                    disabled={index === 0}
                    aria-label={t('queue.moveUp', { name: job.label })}
                    title={t('queue.up')}
                    className="inline-flex h-7 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveQueued(job.id, 1)}
                    disabled={index === queue.length - 1}
                    aria-label={t('queue.moveDown', { name: job.label })}
                    title={t('queue.down')}
                    className="inline-flex h-7 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQueued(job.id)}
                    aria-label={t('queue.remove', { name: job.label })}
                    title={t('queue.removeTitle')}
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                {job.mode === 'fit' ? t('common.fit') : t('common.split')} ·{' '}
                {job.format.toUpperCase()} ·{' '}
                {t(`preset.${job.preset}.label` as TranslationKey)}
              </p>
              <label className="block text-[11px] text-slate-500">
                {t('queue.outputDir')}
                <input
                  type="text"
                  value={job.outputDir}
                  onChange={(event) => updateQueued(job.id, { outputDir: event.target.value })}
                  className="mt-0.5 w-full rounded-md border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-800"
                />
              </label>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
