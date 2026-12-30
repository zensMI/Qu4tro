import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderArchive,
  Play,
  Plus,
  Scissors,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  FIT_FORMATS,
  PRESET_OPTIONS,
  SAFE_CEILING_GB,
  SAFE_CEILING_MB,
  SPLIT_FORMATS,
  FileKind,
  InputItem,
  formatDuration,
  formatSizeMb,
} from '../core/engine';
import { OUTPUT_FOLDER_PRESETS, filesToInputItems } from '../core/samples';
import { formatDecimal, formatNumber, useT } from '../i18n';
import { previewOutputName } from '../lib/outputName';
import { usePrefs } from '../store/usePrefs';
import { useFitStore } from '../store/useFitStore';
import { PresetCompare } from './PresetCompare';

function getKindIcon(kind: FileKind) {
  switch (kind) {
    case 'video':
      return FileVideo;
    case 'audio':
      return FileAudio;
    case 'image':
      return FileImage;
    case 'archive':
      return FolderArchive;
    case 'folder':
      return Folder;
    default:
      return FileText;
  }
}

export function VerdictScreen() {
  const pattern = usePrefs((s) => s.pattern);
  const items = useFitStore((s) => s.selectedItems);
  const verdict = useFitStore((s) => s.verdict);
  const mode = useFitStore((s) => s.mode);
  const format = useFitStore((s) => s.format);
  const preset = useFitStore((s) => s.preset);
  const outputDir = useFitStore((s) => s.outputDir);
  const outputDirError = useFitStore((s) => s.outputDirError);
  const analysisWarning = useFitStore((s) => s.analysisWarning);
  const diskSpace = useFitStore((s) => s.diskSpace);
  const diskSpaceError = useFitStore((s) => s.diskSpaceError);
  const refreshDiskSpace = useFitStore((s) => s.refreshDiskSpace);
  const trimStartSec = useFitStore((s) => s.trimStartSec);
  const trimEndSec = useFitStore((s) => s.trimEndSec);
  const codecOverride = useFitStore((s) => s.codecOverride);
  const crfOverride = useFitStore((s) => s.crfOverride);
  const preserveHdr = useFitStore((s) => s.preserveHdr);
  const selectedAudioTracks = useFitStore((s) => s.selectedAudioTracks);
  const subtitleMode = useFitStore((s) => s.subtitleMode);
  const subtitleTrack = useFitStore((s) => s.subtitleTrack);
  const videoSplit = useFitStore((s) => s.videoSplit);
  const segmentMaxSecs = useFitStore((s) => s.segmentMaxSecs);
  const setTrimStartSec = useFitStore((s) => s.setTrimStartSec);
  const setTrimEndSec = useFitStore((s) => s.setTrimEndSec);
  const setCodecOverride = useFitStore((s) => s.setCodecOverride);
  const setCrfOverride = useFitStore((s) => s.setCrfOverride);
  const setPreserveHdr = useFitStore((s) => s.setPreserveHdr);
  const toggleAudioTrack = useFitStore((s) => s.toggleAudioTrack);
  const setSubtitleMode = useFitStore((s) => s.setSubtitleMode);
  const setSubtitleTrack = useFitStore((s) => s.setSubtitleTrack);
  const setVideoSplit = useFitStore((s) => s.setVideoSplit);
  const setSegmentMaxSecs = useFitStore((s) => s.setSegmentMaxSecs);
  const estimate = useFitStore((s) => s.estimate);

  const setMode = useFitStore((s) => s.setMode);
  const setFormat = useFitStore((s) => s.setFormat);
  const setPreset = useFitStore((s) => s.setPreset);
  const setOutputDir = useFitStore((s) => s.setOutputDir);
  const appendItems = useFitStore((s) => s.appendItems);
  const removeItem = useFitStore((s) => s.removeItem);
  const moveItem = useFitStore((s) => s.moveItem);
  const startJob = useFitStore((s) => s.startJob);
  const enqueueSelection = useFitStore((s) => s.enqueueSelection);
  const resetToIdle = useFitStore((s) => s.resetToIdle);

  const addMoreRef = useRef<HTMLInputElement>(null);
  const [grouped, setGrouped] = useState(false);
  const t = useT();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshDiskSpace();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [outputDir, refreshDiskSpace]);

  if (!verdict || !estimate) return null;

  const scaleMaxMb = Math.max(SAFE_CEILING_MB * 1.15, verdict.totalSizeMb);
  const ceilingPercent = Math.min(100, (SAFE_CEILING_MB / scaleMaxMb) * 100);
  const inputPercent = Math.min(100, (verdict.totalSizeMb / scaleMaxMb) * 100);
  const outputPercent = Math.min(100, (estimate.estimatedOutputMb / scaleMaxMb) * 100);
  const hasRealInputs = verdict.items.every((i) => i.isReal);
  const hasCompressedInputs =
    mode === 'split' && verdict.items.some((i) => i.isProbablyCompressed);
  const totalDurationSec = verdict.items.reduce(
    (acc, item) => acc + (item.durationSec ?? 0),
    0
  );
  const primaryVideo = verdict.items.find((item) => item.kind === 'video');
  const audioTracks = primaryVideo?.audioTracks ?? [];
  const subtitleTracks = primaryVideo?.subtitleTracks ?? [];
  const hasWideColor =
    Boolean(primaryVideo?.hdr) || (primaryVideo?.bitDepth ?? 8) > 8;

  const groups = new Map<string, InputItem[]>();
  for (const item of verdict.items) {
    const folder = item.isDirectory
      ? item.path
      : item.path.replace(/[\\/][^\\/]*$/, '') || t('verdict.noFolder');
    const list = groups.get(folder) ?? [];
    list.push(item);
    groups.set(folder, list);
  }

  const renderItem = (item: InputItem, index: number, showOrder: boolean) => {
    const Icon = getKindIcon(item.kind);
    return (
      <div key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm">
        <div className="flex min-w-0 items-center gap-3">
          <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-900 sm:text-sm">{item.name}</p>
            <p className="truncate text-xs text-slate-500">
              {item.codec
                ? `${item.codec}${item.resolution ? ` · ${item.resolution}` : ''}${item.durationSec ? ` · ${formatDuration(item.durationSec)}` : ''}`
                : item.isDirectory
                ? t('verdict.folder', { count: item.fileCount ?? 1, unit: t('common.file.other') })
                : item.path}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
            {formatSizeMb(item.sizeMb)}
          </span>
          {showOrder && (
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => moveItem(item.id, -1)}
                disabled={index === 0}
                aria-label={t('verdict.moveUp', { name: item.name })}
                className="inline-flex h-8 w-7 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => moveItem(item.id, 1)}
                disabled={index === verdict.items.length - 1}
                aria-label={t('verdict.moveDown', { name: item.name })}
                className="inline-flex h-8 w-7 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => removeItem(item.id)}
            aria-label={t('verdict.remove', { name: item.name })}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <section aria-labelledby="verdict-heading" className="space-y-6">
      {/* Main Verdict Card */}
      <div className="rounded-xl border border-slate-200 bg-white">
        {/* Top bar inside stage */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={resetToIdle}
              aria-label={t('verdict.backAria')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div>
              <h1 id="verdict-heading" className="text-lg font-semibold text-slate-900">
                {t('verdict.title')}
              </h1>
              <p className="text-xs text-slate-500">
                {t(
                  verdict.totalFilesCount === 1 ? 'verdict.inspected.one' : 'verdict.inspected.other',
                  { count: verdict.totalFilesCount }
                )}{' '}
                · {t('verdict.safeLimit', { size: formatDecimal(SAFE_CEILING_GB, 2) })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => addMoreRef.current?.click()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('verdict.addFiles')}
            </button>
            <input
              ref={addMoreRef}
              type="file"
              multiple
              tabIndex={-1}
              aria-hidden="true"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  appendItems(filesToInputItems(e.target.files));
                }
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Verdict Metrics Strip (flat grid, hairline borders, zero pills) */}
        <div className="grid grid-cols-1 divide-y divide-slate-100 border-b border-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-6 py-3.5">
            <p className="text-xs font-medium text-slate-500">{t('verdict.totalSize')}</p>
            <p className="mt-0.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatSizeMb(verdict.totalSizeMb)}
            </p>
            <p className="font-mono text-xs text-slate-500 tabular-nums">
              {t('verdict.rawMb', { value: formatNumber(Math.round(verdict.totalSizeMb)) })}
            </p>
          </div>

          <div className="px-6 py-3.5">
            <p className="text-xs font-medium text-slate-500">{t('verdict.suggestedParts')}</p>
            <p className="mt-0.5 font-mono text-xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {verdict.suggestedParts}{' '}
              <span className="font-sans text-sm font-medium text-slate-600">
                {t(verdict.suggestedParts === 1 ? 'common.part.one' : 'common.part.other')}
              </span>
            </p>
            <p className="text-xs text-slate-500">
              {mode === 'fit'
                ? t('verdict.fitOutput')
                : t(estimate.parts.length === 1 ? 'verdict.plan.one' : 'verdict.plan.other', {
                    count: estimate.parts.length,
                  })}
            </p>
          </div>

          <div className="px-6 py-3.5">
            <p className="text-xs font-medium text-slate-500">{t('verdict.recommendedMode')}</p>
            <p className="mt-0.5 text-lg font-semibold text-[#0369A1]">
              {verdict.recommendedMode === 'fit' ? t('verdict.modeFit') : t('verdict.modeSplit')}
            </p>
            <p className="text-xs text-slate-500">
              {t('verdict.suggestedFormat', { format: verdict.recommendedFormat })}
            </p>
          </div>
        </div>

        {/* Recommendation Context + Capacity Comparison Meter */}
        <div className="border-b border-slate-100 bg-slate-50/50 px-6 py-3.5 space-y-2.5">
          <p className="text-xs leading-relaxed text-slate-600">
            <span className="font-semibold text-slate-900">{t('verdict.diagnosis')}</span>{' '}
            {t(verdict.recommendationKey, {
              ...verdict.recommendationParams,
              unit: t(
                verdict.totalFilesCount === 1 ? 'common.file.one' : 'common.file.other'
              ),
            })}
          </p>

          {/* Visual 3,98 GB capacity bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">
                {t('verdict.inputVsCeiling', { size: formatDecimal(SAFE_CEILING_GB, 2) })}
              </span>
              <span className="font-mono text-slate-700 tabular-nums">
                {t('verdict.estimatedOutput', { size: formatSizeMb(estimate.estimatedOutputMb) })}
                {estimate.savingsPercent > 0
                  ? t('verdict.savings', { percent: estimate.savingsPercent })
                  : ''}
              </span>
            </div>

            <div className="relative h-6 w-full overflow-hidden rounded-md border border-slate-200 bg-white">
              {/* Original input ghost bar */}
              <div
                className="absolute inset-y-0 left-0 bg-slate-200/70 transition-all duration-200"
                style={{ width: `${inputPercent}%` }}
                aria-hidden="true"
              />

              {/* Output estimate bar */}
              {mode === 'fit' ? (
                <div
                  className="absolute inset-y-0 left-0 bg-[#0284C7] transition-all duration-200"
                  style={{ width: `${outputPercent}%` }}
                  aria-hidden="true"
                />
              ) : (
                <div
                  className="absolute inset-y-0 left-0 flex gap-[2px] transition-all duration-200"
                  style={{ width: `${outputPercent}%` }}
                  aria-hidden="true"
                >
                  {estimate.parts.map((part) => (
                    <div
                      key={part.index}
                      className="h-full bg-[#0284C7]"
                      style={{ flexGrow: part.estimatedMb }}
                    />
                  ))}
                </div>
              )}

              {/* 3.98 GB ceiling marker */}
              <div
                className="absolute inset-y-0 w-[2px] bg-amber-600"
                style={{ left: `${ceilingPercent}%` }}
                aria-hidden="true"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                {t(
                  estimate.parts.length === 1
                    ? 'verdict.chartBlue.one'
                    : 'verdict.chartBlue.other',
                  {
                    count: estimate.parts.length,
                    unit: t(
                      estimate.parts.length === 1 ? 'common.file.one' : 'common.part.other'
                    ),
                  }
                )}
              </span>
              <span className="font-medium text-amber-700">{t('verdict.amberLine')}</span>
            </div>
          </div>
        </div>

        {(hasCompressedInputs || analysisWarning) && (
          <div className="space-y-1.5 border-b border-amber-100 bg-amber-50/60 px-6 py-3">
            {hasCompressedInputs && (
              <p className="text-xs leading-relaxed text-amber-900">
                <span className="font-semibold">{t('verdict.compressedTitle')}</span>{' '}
                {t('verdict.compressedBody')}
              </p>
            )}
            {analysisWarning && (
              <p className="text-xs leading-relaxed text-amber-900">
                <span className="font-semibold">{t('verdict.env')}</span> {analysisWarning}
              </p>
            )}
          </div>
        )}

        {/* Selected Files Manifest */}
        <div className="border-b border-slate-100 px-6 py-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-700">
              {t('verdict.selectedFiles', { count: verdict.items.length })}
            </p>
            <button
              type="button"
              onClick={() => setGrouped((value) => !value)}
              aria-pressed={grouped}
              className="inline-flex min-h-[32px] items-center rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer"
            >
              {grouped ? t('verdict.orderSelection') : t('verdict.groupByFolder')}
            </button>
          </div>
          {grouped ? (
            <div className="overflow-hidden rounded-lg border border-slate-200">
              {Array.from(groups.entries()).map(([folder, items]) => (
                <div key={folder} className="border-b border-slate-100 last:border-b-0">
                  <p className="truncate bg-slate-50 px-3.5 py-1.5 font-mono text-[11px] text-slate-500">
                    {folder}
                  </p>
                  <div className="divide-y divide-slate-100">
                    {items.map((item) => renderItem(item, verdict.items.indexOf(item), false))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {verdict.items.map((item, index) => renderItem(item, index, true))}
            </div>
          )}
        </div>

        {/* All Three Selectors: Mode, Format, Preset + Output Directory */}
        <div className="space-y-4 px-6 py-4">
          {/* 1. Mode Selector (split / fit) */}
          <div>
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <span className="text-sm font-semibold text-slate-900">{t('verdict.modeHeading')}</span>
              {!verdict.supportsFit && (
                <span className="text-xs text-amber-700">
                  {t('verdict.fitRequires')}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t('verdict.modeHeading')}>
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'split'}
                onClick={() => setMode('split')}
                className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer ${
                  mode === 'split'
                    ? 'border-[#0284C7] bg-[#F0F9FF]/70'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <Scissors
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    mode === 'split' ? 'text-[#0284C7]' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{t('verdict.splitTitle')}</span>
                    {verdict.recommendedMode === 'split' && (
                      <span className="text-xs font-medium text-[#0369A1]">{t('verdict.recommended')}</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {t('verdict.splitDesc')}
                  </p>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={mode === 'fit'}
                disabled={!verdict.supportsFit}
                onClick={() => setMode('fit')}
                className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] ${
                  !verdict.supportsFit
                    ? 'border-slate-200 bg-slate-50 opacity-55 cursor-not-allowed'
                    : mode === 'fit'
                    ? 'border-[#0284C7] bg-[#F0F9FF]/70 cursor-pointer'
                    : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
                }`}
              >
                <SlidersHorizontal
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    mode === 'fit' ? 'text-[#0284C7]' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{t('verdict.fitTitle')}</span>
                    {verdict.recommendedMode === 'fit' && (
                      <span className="text-xs font-medium text-[#0369A1]">{t('verdict.recommended')}</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {t('verdict.fitDesc')}
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* 2. Format Selector (zip / 7z / tar_zst / mp4 / mkv / opus / m4a) */}
          <div>
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <span className="text-sm font-semibold text-slate-900">{t('verdict.formatHeading')}</span>
              <span className="text-xs text-slate-500">
                {mode === 'split'
                  ? t('verdict.formatSplitHint')
                  : t('verdict.formatFitHint')}
              </span>
            </div>

            <div className="space-y-3">
              {/* Split Formats Row */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-xs font-medium text-slate-500 shrink-0">{t('verdict.archiveRow')}</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('verdict.archiveRow')}>
                  {SPLIT_FORMATS.map((f) => {
                    const active = format === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        title={`${f.label} (${f.id})`}
                        onClick={() => setFormat(f.id)}
                        className={`min-h-[40px] rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'border-[#0284C7] bg-[#0284C7] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-mono font-semibold">{f.label}</span>
                        <span className={`ml-1.5 ${active ? 'text-sky-100' : 'text-slate-400'}`}>
                          ({f.id})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Fit Formats Row */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-xs font-medium text-slate-500 shrink-0">{t('verdict.mediaRow')}</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('verdict.mediaRow')}>
                  {FIT_FORMATS.map((f) => {
                    const active = format === f.id;
                    const disabled = !verdict.supportsFit;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => setFormat(f.id)}
                        className={`min-h-[40px] rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 ${
                          disabled
                            ? 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                            : active
                            ? 'border-[#0284C7] bg-[#0284C7] text-white cursor-pointer'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer'
                        }`}
                      >
                        <span className="font-mono font-semibold">{f.label}</span>
                        <span className={`ml-1.5 ${active ? 'text-sky-100' : 'text-slate-400'}`}>
                          ({f.id})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Preset Selector (fast / balanced / max) */}
          <div>
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <span className="text-sm font-semibold text-slate-900">{t('verdict.presetHeading')}</span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {t('verdict.speedEstimate', { speed: estimate.estimatedSpeedMbPerSec })}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label={t('verdict.presetHeading')}>
              {PRESET_OPTIONS.map((opt) => {
                const active = preset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={`${t(opt.labelKey)}: ${t(opt.descriptionKey)}`}
                    onClick={() => setPreset(opt.id)}
                    className={`rounded-lg border p-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] cursor-pointer ${
                      active
                        ? 'border-[#0284C7] bg-[#F0F9FF]/70'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{t(opt.labelKey)}</span>
                      <span className="font-mono text-[11px] text-slate-500">{opt.id}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{t(opt.descriptionKey)}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <PresetCompare />

          {mode === 'fit' &&
            format !== 'webp' &&
            format !== 'avif' &&
            format !== 'jpeg' && (
              <details className="rounded-lg border border-slate-200 bg-white px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                  {t('verdict.advanced')}
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="trim-start" className="block text-xs font-medium text-slate-600 mb-1">
                      {t('verdict.trimStart')}
                    </label>
                    <input
                      id="trim-start"
                      type="number"
                      min={0}
                      step={0.1}
                      value={trimStartSec}
                      onChange={(e) => setTrimStartSec(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                    />
                  </div>
                  <div>
                    <label htmlFor="trim-end" className="block text-xs font-medium text-slate-600 mb-1">
                      {t('verdict.trimEnd')}
                    </label>
                    <input
                      id="trim-end"
                      type="number"
                      min={0}
                      step={0.1}
                      value={trimEndSec}
                      onChange={(e) => setTrimEndSec(e.target.value)}
                      placeholder={t('verdict.untilEnd')}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                    />
                  </div>
                  {(format === 'mp4' || format === 'mkv') && (
                    <>
                      <div>
                        <label htmlFor="codec-override" className="block text-xs font-medium text-slate-600 mb-1">
                          {t('verdict.videoCodec')}
                        </label>
                        <select
                          id="codec-override"
                          value={codecOverride}
                          onChange={(e) =>
                            setCodecOverride(e.target.value as 'auto' | 'h264' | 'h265' | 'av1')
                          }
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                        >
                          <option value="auto">{t('verdict.codecAuto')}</option>
                          <option value="h264">H.264</option>
                          <option value="h265">H.265</option>
                          <option value="av1">AV1</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="crf-override" className="block text-xs font-medium text-slate-600 mb-1">
                          {t('verdict.crf')}
                        </label>
                        <input
                          id="crf-override"
                          type="number"
                          min={0}
                          max={51}
                          step={1}
                          value={crfOverride}
                          onChange={(e) => setCrfOverride(e.target.value)}
                          placeholder={t('verdict.auto')}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-700">{t('verdict.videoTracks')}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {t('verdict.videoTracksHint', {
                        depth: primaryVideo?.bitDepth ?? 8,
                        hdr: primaryVideo?.hdr ? t('verdict.hdrSuffix') : '',
                      })}
                    </p>
                  </div>

                  {hasWideColor && (
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={preserveHdr}
                        onChange={(e) => setPreserveHdr(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                      {t('verdict.preserveHdr')}
                    </label>
                  )}

                  {audioTracks.length > 0 && (
                    <fieldset>
                      <legend className="text-xs font-medium text-slate-600">
                        {t('verdict.audioTracksLegend', { count: audioTracks.length })}
                      </legend>
                      <div className="mt-1.5 space-y-1">
                        {audioTracks.map((track) => {
                          const checked = selectedAudioTracks.includes(track.index);
                          const label =
                            track.title ||
                            track.language ||
                            t('verdict.track', { number: track.ord + 1 });
                          return (
                            <label
                              key={track.index}
                              className="flex items-center gap-2 text-xs text-slate-700"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  toggleAudioTrack(track.index, e.target.checked)
                                }
                                className="h-4 w-4 rounded border-slate-300"
                              />
                              <span className="font-mono text-slate-500">#{track.index}</span>
                              {label}
                              <span className="text-slate-400">
                                {track.codec}
                                {track.channels
                                  ? ` · ${t('verdict.channels', { count: track.channels })}`
                                  : ''}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}

                  {subtitleTracks.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="subtitle-mode"
                          className="block text-xs font-medium text-slate-600 mb-1"
                        >
                          {t('verdict.subtitles', { count: subtitleTracks.length })}
                        </label>
                        <select
                          id="subtitle-mode"
                          value={subtitleMode}
                          onChange={(e) => {
                            const next = e.target.value as 'none' | 'embed' | 'burn';
                            setSubtitleMode(next);
                            if (next !== 'none' && subtitleTrack === null) {
                              setSubtitleTrack(subtitleTracks[0].index);
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                        >
                          <option value="none">{t('verdict.subNone')}</option>
                          <option value="embed">{t('verdict.subEmbed')}</option>
                          <option value="burn">{t('verdict.subBurn')}</option>
                        </select>
                      </div>
                      {subtitleMode !== 'none' && (
                        <div>
                          <label
                            htmlFor="subtitle-track"
                            className="block text-xs font-medium text-slate-600 mb-1"
                          >
                            {t('verdict.subTrack')}
                          </label>
                          <select
                            id="subtitle-track"
                            value={subtitleTrack ?? subtitleTracks[0].index}
                            onChange={(e) => setSubtitleTrack(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                          >
                            {subtitleTracks.map((track) => (
                              <option key={track.index} value={track.index}>
                                {track.title ||
                                  track.language ||
                                  t('verdict.track', { number: track.ord + 1 })}{' '}
                                ({track.codec})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="video-split"
                        className="block text-xs font-medium text-slate-600 mb-1"
                      >
                        {t('verdict.videoSplit')}
                      </label>
                      <select
                        id="video-split"
                        value={videoSplit}
                        onChange={(e) =>
                          setVideoSplit(
                            e.target.value as 'none' | 'copy' | 'keyframe' | 'duration'
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                      >
                        <option value="none">{t('verdict.splitNone')}</option>
                        <option value="copy">{t('verdict.splitCopy')}</option>
                        <option value="keyframe">{t('verdict.splitKeyframe')}</option>
                        <option value="duration">{t('verdict.splitDuration')}</option>
                      </select>
                    </div>
                    {videoSplit === 'duration' && (
                      <div>
                        <label
                          htmlFor="segment-max"
                          className="block text-xs font-medium text-slate-600 mb-1"
                        >
                          {t('verdict.segmentMax')}
                        </label>
                        <input
                          id="segment-max"
                          type="number"
                          min={5}
                          step={30}
                          value={segmentMaxSecs}
                          onChange={(e) => setSegmentMaxSecs(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
                        />
                      </div>
                    )}
                  </div>
                  {videoSplit !== 'none' && (
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      {videoSplit === 'duration'
                        ? t('verdict.splitDurationHint')
                        : t('verdict.splitCopyHint')}
                    </p>
                  )}
                </div>
              </details>
            )}

          {/* 4. Output Directory */}
          <div>
            <label htmlFor="output-dir-input" className="block text-sm font-semibold text-slate-900 mb-2">
              {t('verdict.outputDir')}
            </label>
            <input
              id="output-dir-input"
              type="text"
              value={outputDir}
              onChange={(e) => setOutputDir(e.target.value)}
              placeholder="~/Downloads/Qu4tro"
              aria-invalid={Boolean(outputDirError)}
              aria-describedby={outputDirError ? 'output-dir-error' : undefined}
              className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                outputDirError
                  ? 'border-red-400 bg-red-50/40 focus:ring-red-200'
                  : 'border-slate-200 bg-white focus:border-[#0284C7] focus:ring-[#0284C7]/20'
              }`}
            />
            {outputDirError && (
              <p id="output-dir-error" role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-red-600">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {outputDirError}
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">{t('verdict.shortcuts')}</span>
              {OUTPUT_FOLDER_PRESETS.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setOutputDir(dir)}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                    outputDir === dir
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
            {diskSpace && (
              <p className="mt-2 text-xs text-slate-500">
                {t('verdict.disk', {
                  free: formatSizeMb(diskSpace.availableBytes / 1_000_000),
                  total: formatSizeMb(diskSpace.totalBytes / 1_000_000),
                })}
              </p>
            )}
            {diskSpaceError && (
              <p className="mt-2 text-xs font-medium text-red-600">{diskSpaceError}</p>
            )}
          </div>

          {/* Planned Output Artifacts Preview */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                {t('verdict.outputPreview', {
                  count: estimate.parts.length,
                  unit: t(
                    estimate.parts.length === 1 ? 'common.file.one' : 'common.part.other'
                  ),
                })}
              </span>
              {estimate.mode === 'fit' && (
                <span className="font-mono text-xs text-slate-600 tabular-nums">
                  {estimate.targetVideoBitrateKbps
                    ? t('verdict.bitrateBoth', {
                        video: formatNumber(estimate.targetVideoBitrateKbps),
                        audio: estimate.targetAudioBitrateKbps ?? 0,
                      })
                    : t('verdict.bitrateAudio', { audio: estimate.targetAudioBitrateKbps ?? 0 })}
                </span>
              )}
            </div>
            {estimate.mode === 'fit' &&
              estimate.targetVideoBitrateKbps &&
              totalDurationSec > 0 && (
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  {t('verdict.calc', {
                    duration: formatDuration(Math.round(totalDurationSec)),
                    bitrate: formatNumber(
                      estimate.targetVideoBitrateKbps +
                        (estimate.targetAudioBitrateKbps ?? 0)
                    ),
                  })}
                </p>
              )}
            <ul className="mt-2.5 space-y-1.5">
              {estimate.parts.map((part) => (
                <li
                  key={part.index}
                  className="flex items-center justify-between gap-4 font-mono text-xs text-slate-700"
                >
                  <span className="truncate">{part.filename}</span>
                  <span className="shrink-0 font-medium text-slate-900 tabular-nums">
                    {formatSizeMb(part.estimatedMb)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">{t('verdict.outputName')}</p>
          <p className="mt-0.5 break-all font-mono text-xs text-slate-900">
            {previewOutputName(items, format, pattern)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {t('verdict.patternCurrent', { pattern })}
          </p>
        </div>

        {/* Footer Primary CTA */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 bg-slate-50/50 px-6 py-4 rounded-b-xl">
          <div className="text-xs text-slate-600">
            <span className="font-medium text-slate-900">
              {mode === 'fit' ? t('common.fit') : t('common.split')} · {format.toUpperCase()} ·{' '}
              {t(PRESET_OPTIONS.find((option) => option.id === preset)?.labelKey ?? 'preset.balanced.label')}
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {t('verdict.final', { size: formatSizeMb(estimate.estimatedOutputMb) })}
            </span>
            {!hasRealInputs && (
              <span className="ml-2 font-medium text-amber-700">
                {t('verdict.sampleWarning')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => enqueueSelection()}
              disabled={!hasRealInputs}
              title={hasRealInputs ? undefined : t('verdict.realFilesTitle')}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('verdict.addToQueue')}
            </button>
            <button
              type="button"
              onClick={() => void startJob()}
              disabled={!hasRealInputs}
              title={hasRealInputs ? undefined : t('verdict.realFilesTitle')}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0284C7] px-6 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#0369A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              {t('verdict.start')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
