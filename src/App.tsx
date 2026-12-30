/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { Bug, Keyboard, Layers, Settings } from 'lucide-react';
import { CompletedJobScreen } from './components/CompletedJobScreen';
import { DebugPanel } from './components/DebugPanel';
import { HelpDialog } from './components/HelpDialog';
import { Onboarding } from './components/Onboarding';
import { onHistoryChanged } from './lib/tauri';
import { usePrefs } from './store/usePrefs';
import { HistoryPanel } from './components/HistoryPanel';
import { SettingsDialog } from './components/SettingsDialog';
import { MainDropScreen } from './components/MainDropScreen';
import { ProgressOverlay } from './components/ProgressOverlay';
import { QueuePanel } from './components/QueuePanel';
import { RecoveryBanner } from './components/RecoveryBanner';
import { RunningJobScreen } from './components/RunningJobScreen';
import { VerdictScreen } from './components/VerdictScreen';
import { SAFE_CEILING_GB } from './core/engine';
import { useFitStore } from './store/useFitStore';
import { formatDecimal, useI18n, useT, type TranslationKey } from './i18n';

const STATE_LABEL: Record<string, TranslationKey> = {
  idle: 'app.stage.idle',
  verdict: 'app.stage.verdict',
  running: 'app.stage.running',
  completed: 'app.stage.completed',
  cancelled: 'app.stage.cancelled',
};

export default function App() {
  const lifecycle = useFitStore((s) => s.lifecycle);
  const tickJob = useFitStore((s) => s.tickJob);
  const resetToIdle = useFitStore((s) => s.resetToIdle);
  const loadHistory = useFitStore((s) => s.loadHistory);
  const openSettings = useFitStore((s) => s.openSettings);
  const theme = usePrefs((s) => s.theme);
  const textSize = usePrefs((s) => s.textSize);
  const debug = usePrefs((s) => s.debug);
  const t = useT();
  const language = useI18n((s) => s.language);
  const [debugOpen, setDebugOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Item 93: reload the history when another window changes the SQLite table.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void onHistoryChanged(() => {
      void loadHistory();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [loadHistory]);

  // Item 69: keep the document language in sync with the chosen interface language.
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Item 58: theme class on the document root.
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = theme === 'dark' || (theme === 'system' && prefersDark);
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
  }, [theme]);

  // Grupo 13: text size adjustment.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('text-size-small', 'text-size-normal', 'text-size-large');
    root.classList.add(`text-size-${textSize}`);
  }, [textSize]);

  // Item 59: keyboard shortcuts.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (typing) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key === ',') {
        event.preventDefault();
        openSettings();
      } else if (mod && (event.key === 'd' || event.key === 'D')) {
        event.preventDefault();
        setDebugOpen(true);
      } else if (event.key === '?' || event.key === 'F1') {
        event.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openSettings]);

  // Updates active job and ProgressOverlay every 200ms while running
  useEffect(() => {
    if (lifecycle !== 'running') return;
    const intervalId = window.setInterval(() => {
      tickJob(Date.now());
    }, 200);
    return () => window.clearInterval(intervalId);
  }, [lifecycle, tickJob]);

  // Grupo 13: avoid silent loss of work — warn before closing while running.
  useEffect(() => {
    if (lifecycle !== 'running') return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [lifecycle]);

  return (
    <div
      className="min-h-screen bg-[#F5F7FA] text-slate-900 flex flex-col"
      data-lifecycle={lifecycle}
    >
      <a
        href="#main-stage"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-[#0284C7] focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t('app.skipToContent')}
      </a>
      {/* Clean single-row desktop app top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              if (lifecycle !== 'running') resetToIdle();
            }}
            disabled={lifecycle === 'running'}
            className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0284C7] text-white">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="font-display text-base font-bold tracking-tight text-slate-900">
              Vakum
            </span>
          </button>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span>{t(STATE_LABEL[lifecycle])}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-700">
              {t('app.ceiling', { value: formatDecimal(SAFE_CEILING_GB, 2) })}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs font-medium text-slate-600 whitespace-nowrap">
              {t('app.telegramPremium')}
            </span>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label={t('app.shortcutsAria')}
              title={t('app.shortcutsTitle')}
              className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </button>
            {debug && (
              <button
                type="button"
                onClick={() => setDebugOpen(true)}
                aria-label={t('app.debugAria')}
                title={t('app.debugTitle')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
              >
                <Bug className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={openSettings}
              aria-label={t('app.settingsAria')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Single-page state-driven workbench */}
      <main
        id="main-stage"
        className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8 pb-28"
      >
        <RecoveryBanner />
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Primary Active State Stage (appears/disappears based on Zustand lifecycle state) */}
          <div className="lg:col-span-8">
            {lifecycle === 'idle' && <MainDropScreen />}
            {lifecycle === 'verdict' && <VerdictScreen />}
            {lifecycle === 'running' && <RunningJobScreen />}
            {(lifecycle === 'completed' || lifecycle === 'cancelled') && (
              <CompletedJobScreen />
            )}
          </div>

          {/* Persistent Local Job History Rail */}
          <div className="lg:col-span-4 space-y-4">
            <QueuePanel />
            <HistoryPanel />
          </div>
        </div>
      </main>

      {/* Live 200ms Floating Progress Overlay */}
      <ProgressOverlay />
      <SettingsDialog />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <DebugPanel open={debugOpen} onClose={() => setDebugOpen(false)} />
      <Onboarding />
    </div>
  );
}
