import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FolderOpen,
  ListPlus,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { PRESET_OPTIONS, formatSizeMb, type JobPreset } from '../core/engine';
import { errorText, localizeBackend, useT } from '../i18n';
import { openPath } from '../lib/tauri';
import { useFitStore } from '../store/useFitStore';
import { TelegramPanel } from './TelegramPanel';

export function HistoryPanel() {
  const history = useFitStore((s) => s.history);
  const filter = useFitStore((s) => s.historyFilter);
  const lifecycle = useFitStore((s) => s.lifecycle);
  const setFilter = useFitStore((s) => s.setHistoryFilter);
  const clearHistory = useFitStore((s) => s.clearHistory);
  const reuseHistorySettings = useFitStore((s) => s.reuseHistorySettings);
  const reprocessHistory = useFitStore((s) => s.reprocessHistory);
  const enqueueHistory = useFitStore((s) => s.enqueueHistory);

  const [query, setQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'split' | 'fit'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7' | '30'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const t = useT();

  const formatRelativeTime = (timestamp: number): string => {
    const diffMin = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
    if (diffMin < 1) return t('history.now');
    if (diffMin < 60) return t('history.minutesAgo', { count: diffMin });
    const diffH = Math.round(diffMin / 60);
    if (diffH < 24) return t('history.hoursAgo', { count: diffH });
    return t('history.daysAgo', { count: Math.round(diffH / 24) });
  };

  const now = Date.now();
  const dayMs = 86_400_000;
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = history.filter((item) => {
    if (filter !== 'all' && item.status !== filter) return false;
    if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
    if (dateFilter !== 'all' && now - item.completedAt > Number(dateFilter) * dayMs) {
      return false;
    }
    if (normalizedQuery.length > 0) {
      const hit =
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.id.toLowerCase().includes(normalizedQuery);
      if (!hit) return false;
    }
    return true;
  });

  const hasFilters =
    filter !== 'all' ||
    modeFilter !== 'all' ||
    dateFilter !== 'all' ||
    normalizedQuery.length > 0;

  const completed = history.filter((item) => item.status === 'completed');
  const totalIn = completed.reduce((acc, item) => acc + item.inputMb, 0);
  const totalOut = completed.reduce((acc, item) => acc + item.outputMb, 0);
  const savedMb = Math.max(0, totalIn - totalOut);

  const handleOpen = async (path: string) => {
    try {
      await openPath(path);
      setActionError(null);
    } catch (e) {
      setActionError(errorText(e));
    }
  };

  const handleReprocess = async (id: string, preset?: JobPreset) => {
    setActionError(null);
    const ok = await reprocessHistory(id, preset);
    if (!ok) {
      setActionError(t('history.reprocessFailed'));
    }
  };

  return (
    <aside aria-labelledby="history-heading" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 id="history-heading" className="text-sm font-semibold text-slate-900">
            {t('history.title')}
          </h2>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {t(history.length === 1 ? 'history.count.one' : 'history.count.other', {
              count: history.length,
            })}
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex shrink-0 items-center gap-1">
            {confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="inline-flex min-h-[32px] items-center rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                {t('history.cancel')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                setConfirmClear(false);
                clearHistory();
              }}
              aria-label={t('history.clearAria')}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                confirmClear
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-red-600'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {confirmClear ? t('history.confirm') : t('common.clear')}
            </button>
          </div>
        )}
      </div>

      {completed.length > 0 && (
        <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/50">
          <div className="px-3 py-2.5">
            <p className="text-[11px] text-slate-500">{t('history.completedJobs')}</p>
            <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {completed.length}
            </p>
          </div>
          <div className="px-3 py-2.5">
            <p className="text-[11px] text-slate-500">{t('history.savings')}</p>
            <p className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
              {formatSizeMb(savedMb)}
            </p>
          </div>
          <div className="px-3 py-2.5">
            <p className="text-[11px] text-slate-500">{t('history.totalOut')}</p>
            <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatSizeMb(totalOut)}
            </p>
          </div>
        </div>
      )}

      {/* Status tabs */}
      <div className="border-b border-slate-100 px-5 py-3">
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label={t('history.filterAria')}>
          {(
            [
              { id: 'all', labelKey: 'history.tabAll' },
              { id: 'completed', labelKey: 'history.tabCompleted' },
              { id: 'cancelled', labelKey: 'history.tabCancelled' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(tab.labelKey)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Search and extra filters */}
      <div className="space-y-2 border-b border-slate-100 px-5 py-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('history.searchPlaceholder')}
            aria-label={t('history.searchAria')}
            className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={modeFilter}
            onChange={(event) => setModeFilter(event.target.value as 'all' | 'split' | 'fit')}
            aria-label={t('history.filterModeAria')}
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-[#0284C7] focus:outline-none"
          >
            <option value="all">{t('history.allModes')}</option>
            <option value="split">{t('common.split')}</option>
            <option value="fit">{t('common.fit')}</option>
          </select>
          <select
            value={dateFilter}
            onChange={(event) => setDateFilter(event.target.value as 'all' | '7' | '30')}
            aria-label={t('history.filterDateAria')}
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-[#0284C7] focus:outline-none"
          >
            <option value="all">{t('history.anyDate')}</option>
            <option value="7">{t('history.last7')}</option>
            <option value="30">{t('history.last30')}</option>
          </select>
        </div>
      </div>

      {/* Rows or empty state */}
      {filtered.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <Clock className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
          <p className="mt-2.5 text-sm font-medium text-slate-700">
            {hasFilters ? t('history.emptyFiltered') : t('history.empty')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {hasFilters ? t('history.emptyFilteredHint') : t('history.emptyHint')}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="history-list">
          {filtered.map((entry) => {
            const isOk = entry.status === 'completed';
            const expanded = expandedId === entry.id;
            const canReprocess = Boolean(entry.inputPaths && entry.inputPaths.length > 0);
            return (
              <li key={entry.id} className="px-5 py-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 truncate" title={entry.label}>
                    {entry.label}
                  </p>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {formatRelativeTime(entry.completedAt)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      isOk ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {isOk ? (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-3 w-3" aria-hidden="true" />
                    )}
                    {isOk ? t('history.completed') : t('history.cancelled')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {entry.mode === 'fit' ? t('common.fit') : t('common.split')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono uppercase">{entry.format}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatSizeMb(entry.inputMb)} → {formatSizeMb(entry.outputMb)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[11px] text-slate-400 truncate">
                    {entry.id}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    {lifecycle === 'verdict' && (
                      <button
                        type="button"
                        onClick={() => reuseHistorySettings(entry)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0369A1] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        {t('history.reuse')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : entry.id)}
                      aria-expanded={expanded}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      )}
                      {expanded ? t('history.hide') : t('history.details')}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">{t('history.outputDir')}</p>
                      <p className="break-all font-mono text-[11px] text-slate-700">
                        {entry.outputDir}
                      </p>
                    </div>

                    <div>
                      <p className="text-[11px] font-medium text-slate-500">
                        {t('history.generated', {
                          count: entry.artifactPaths?.length ?? entry.artifacts.length,
                        })}
                      </p>
                      {entry.artifactPaths && entry.artifactPaths.length > 0 ? (
                        <ul className="mt-0.5 space-y-0.5">
                          {entry.artifactPaths.map((path) => (
                            <li key={path} className="break-all font-mono text-[11px] text-slate-700">
                              {path}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <ul className="mt-0.5 space-y-0.5">
                          {entry.artifacts.map((artifact) => (
                            <li
                              key={artifact.index}
                              className="break-all font-mono text-[11px] text-slate-700"
                            >
                              {artifact.filename}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleOpen(entry.outputDir)}
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                      >
                        <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('history.openFolder')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReprocess(entry.id)}
                        disabled={lifecycle === 'running' || !canReprocess}
                        title={canReprocess ? undefined : t('history.noInputs')}
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('history.reprocess')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const added = enqueueHistory(entry);
                          setActionError(
                            added ? null : t('history.notStored')
                          );
                        }}
                        disabled={!canReprocess}
                        title={canReprocess ? undefined : t('history.noInputs')}
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                      >
                        <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        {t('history.enqueue')}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">{t('history.duplicate')}</span>
                      {PRESET_OPTIONS.filter((option) => option.id !== entry.preset).map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => void handleReprocess(entry.id, option.id)}
                          disabled={lifecycle === 'running' || !canReprocess}
                          className="inline-flex min-h-[28px] items-center rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                        >
                          {t(option.labelKey)}
                        </button>
                      ))}
                    </div>

                    {isOk && entry.artifactPaths && entry.artifactPaths.length > 0 && (
                      <TelegramPanel
                        jobId={entry.id}
                        label={entry.label.replace(/\.[^.]+$/, '')}
                        files={entry.artifactPaths}
                      />
                    )}

                    {entry.error && (
                      <div className="rounded-md border border-red-200 bg-red-50/60 px-2.5 py-1.5">
                        <p className="text-[11px] font-medium text-red-700">{t('history.error')}</p>
                        <p className="mt-0.5 break-words text-[11px] text-red-600">
                          {localizeBackend(entry.error)}
                        </p>
                      </div>
                    )}

                    {actionError && (
                      <p role="alert" className="text-[11px] font-medium text-red-600">
                        {actionError}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
