import { useEffect, useState } from 'react';
import {
  FileAudio,
  FileVideo,
  FolderArchive,
  FolderOpen,
  Upload,
  ArrowRight,
} from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { SAFE_CEILING_GB, formatSizeMb } from '../core/engine';
import { getSampleScenarios } from '../core/samples';
import { formatDecimal, useT } from '../i18n';
import { useFitStore } from '../store/useFitStore';

export function MainDropScreen() {
  const selectItems = useFitStore((s) => s.selectItems);
  const analyzePaths = useFitStore((s) => s.analyzePaths);
  const analyzing = useFitStore((s) => s.analyzing);
  const error = useFitStore((s) => s.error);
  const [isDragging, setIsDragging] = useState(false);
  const t = useT();
  const scenarios = getSampleScenarios();

  const pickFiles = async () => {
    const selected = await open({ directory: false, multiple: true });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    await analyzePaths(paths as string[]);
  };

  const pickFolder = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (!selected || Array.isArray(selected)) return;
    await analyzePaths([selected as string]);
  };

  // Native Tauri drag-and-drop provides real absolute file paths.
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'over' || event.payload.type === 'enter') {
          setIsDragging(true);
        } else if (event.payload.type === 'drop') {
          setIsDragging(false);
          if (event.payload.paths.length > 0) {
            void analyzePaths(event.payload.paths);
          }
        } else {
          setIsDragging(false);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [analyzePaths]);

  return (
    <section aria-labelledby="fit4gb-main-title" className="space-y-5">
      {/* Primary Dropzone Surface */}
      <div
        className={`rounded-xl border bg-white p-6 sm:p-7 transition-colors duration-150 ${
          isDragging ? 'border-[#0284C7] bg-[#F0F9FF]' : 'border-slate-200'
        }`}
      >
        <div className="max-w-xl">
          <h1
            id="fit4gb-main-title"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
            style={{ textWrap: 'balance' }}
          >
            Qu4tro
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {t('main.intro', { size: `${formatDecimal(SAFE_CEILING_GB, 2)} GB` })}
          </p>
        </div>

        {/* Interactive Drop Target */}
        <div
          className={`mt-5 rounded-lg border border-dashed px-6 py-7 text-center transition-colors duration-150 ${
            isDragging ? 'border-[#0284C7] bg-white' : 'border-slate-300 bg-slate-50/70'
          }`}
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#0284C7]">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>

          <p className="mt-3 text-sm font-medium text-slate-900">
            {t('main.dropTitle')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {t('main.dropSubtitle')}
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void pickFiles()}
              disabled={analyzing}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0284C7] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#0369A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
            >
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
              {analyzing ? t('main.analyzing') : t('main.select')}
            </button>

            <button
              type="button"
              onClick={() => void pickFolder()}
              disabled={analyzing}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
            >
              {t('main.openFolder')}
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-600">
              {error}
            </p>
          )}
        </div>

        {/* Capabilities strip — clean unboxed typography */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
          <div>
            <p className="text-sm font-semibold text-slate-900">{t('main.splitTitle')}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              {t('main.splitDesc')}
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">{t('main.fitTitle')}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              {t('main.fitDesc')}
            </p>
          </div>
        </div>
      </div>

      {/* Quick Prototype Test Scenarios */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {t('main.samplesTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('main.samplesDesc')}
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {scenarios.map((scenario) => {
            const totalMb = scenario.items.reduce((acc, i) => acc + i.sizeMb, 0);
            const Icon =
              scenario.items[0]?.kind === 'video'
                ? FileVideo
                : scenario.items[0]?.kind === 'audio'
                ? FileAudio
                : FolderArchive;

            return (
              <button
                key={scenario.id}
                type="button"
                onClick={() => selectItems(scenario.items)}
                className="group flex w-full items-center justify-between gap-4 py-2.5 text-left transition-colors duration-150 hover:bg-slate-50/80 -mx-2 px-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 group-hover:border-[#0284C7]/40 group-hover:text-[#0284C7] transition-colors">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {scenario.title}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {scenario.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-xs font-medium text-slate-600 tabular-nums">
                    {formatSizeMb(totalMb)}
                  </span>
                  <ArrowRight
                    className="h-4 w-4 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#0284C7]"
                    aria-hidden="true"
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
