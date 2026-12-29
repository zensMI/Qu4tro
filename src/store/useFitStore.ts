import { create } from 'zustand';
import { errorText, t, translateBackendError } from '../i18n';
import { buildOutputName } from '../lib/outputName';
import { notifyJobDone } from '../lib/notify';
import { presetForKind, usePrefs } from './usePrefs';
import {
  ActiveJob,
  AnalysisVerdict,
  FileKind,
  HistoryEntry,
  InputItem,
  JobEstimate,
  JobFormat,
  JobLifecycle,
  JobMode,
  JobPreset,
  ProgressSnapshot,
  SubtitleMode,
  VideoCodecChoice,
  VideoSplitChoice,
  analyzeSelection,
  estimateOutput,
  getDefaultFormatForMode,
  inferFileKind,
  isFormatCompatibleWithMode,
} from '../core/engine';
import {
  analyzePaths as analyzePathsApi,
  startJob as startJobApi,
  cancelJob as cancelJobApi,
  onJobProgress,
  onJobResult,
  loadHistory as loadHistoryApi,
  saveHistory as saveHistoryApi,
  clearHistory as clearHistoryApi,
  importHistory as importHistoryApi,
  diskSpace as diskSpaceApi,
  type BackendProgress,
  type BackendJobResult,
} from '../lib/tauri';

const HISTORY_STORAGE_KEY = 'fit4gb_sqlite_history_v1';
const SETTINGS_STORAGE_KEY = 'fit4gb_settings_v1';

interface StoredSettings {
  defaultOutputDir: string;
  defaultPreset: JobPreset;
}

function loadSettings(): StoredSettings {
  const fallback: StoredSettings = {
    defaultOutputDir: '~/Downloads/Fit4GB',
    defaultPreset: 'balanced',
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredSettings>;
    const dir =
      typeof parsed.defaultOutputDir === 'string' && parsed.defaultOutputDir.trim().length > 0
        ? parsed.defaultOutputDir
        : fallback.defaultOutputDir;
    const preset =
      parsed.defaultPreset === 'fast' ||
      parsed.defaultPreset === 'balanced' ||
      parsed.defaultPreset === 'max'
        ? parsed.defaultPreset
        : fallback.defaultPreset;
    return { defaultOutputDir: dir, defaultPreset: preset };
  } catch {
    return fallback;
  }
}

const initialSettings: StoredSettings =
  typeof window !== 'undefined' ? loadSettings() : { defaultOutputDir: '~/Downloads/Fit4GB', defaultPreset: 'balanced' };

const SPLIT_PHASES = [
  'Indexando arquivos',
  'Compactando volumes',
  'Validando integridade',
  'Finalizando saída',
];
const FIT_PHASES = [
  'Sondando mídia (FFprobe)',
  'Calculando bitrate alvo',
  'Recompressão FFmpeg',
  'Muxing e validação < 3,98 GB',
];

function phaseIndexFor(mode: JobMode, phase: string): number {
  const labels = mode === 'split' ? SPLIT_PHASES : FIT_PHASES;
  const idx = labels.findIndex((label) => phase.includes(label));
  if (idx >= 0) return idx + 1;
  if (phase === 'Concluído' || phase === 'done') return labels.length;
  return 1;
}

function formatToBackend(format: JobFormat): string {
  return format === '7z' ? 'seven_z' : format;
}

function mapBackendKind(kind: string, name: string): FileKind {
  switch (kind) {
    case 'video':
    case 'audio':
    case 'image':
    case 'archive':
    case 'folder':
      return kind;
    default:
      return inferFileKind(name, false);
  }
}

function friendlyAnalyzeError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('no such file') || m.includes('not found') || m.includes('não encontrado')) {
    return t('error.notFound');
  }
  if (m.includes('permission denied') || m.includes('permissão')) {
    return t('error.permission');
  }
  return translateBackendError(message);
}

function readLegacyHistory(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

let unlistenProgress: (() => void) | null = null;
let unlistenResult: (() => void) | null = null;
let prevTick = { at: 0, bytes: 0 };

function clearListeners(): void {
  if (unlistenProgress) {
    unlistenProgress();
    unlistenProgress = null;
  }
  if (unlistenResult) {
    unlistenResult();
    unlistenResult = null;
  }
}

function buildHistoryEntry(job: ActiveJob, status: 'completed' | 'cancelled'): HistoryEntry {
  const label =
    job.items.length === 1
      ? job.items[0].name
      : `${job.items[0].name} (+${job.items.length - 1})`;
  const parts = job.outputs && job.outputs.length > 0 ? job.outputs : job.estimate.parts;
  const outputMb =
    job.outputs && job.outputs.length > 0
      ? job.outputs.reduce((acc, p) => acc + p.estimatedMb, 0)
      : job.estimate.estimatedOutputMb;
  return {
    id: job.id,
    createdAt: job.createdAt,
    completedAt: job.completedAt ?? Date.now(),
    status,
    label,
    mode: job.mode,
    format: job.format,
    preset: job.preset,
    outputDir: job.outputDir,
    inputMb: job.totalInputMb,
    outputMb: status === 'completed' ? outputMb : job.progress.processedMb,
    partsCount: parts.length,
    finalPhase: job.progress.phase,
    artifacts: status === 'completed' ? parts : [],
    inputPaths: job.items.filter((item) => item.isReal).map((item) => item.path),
    artifactPaths:
      status === 'completed' && job.outputs
        ? job.outputs.map((part) => part.path).filter((p): p is string => Boolean(p))
        : [],
    error: job.error,
  };
}

export interface QueuedJob {
  id: string;
  label: string;
  inputs: string[];
  mode: JobMode;
  format: JobFormat;
  preset: JobPreset;
  outputDir: string;
}

interface Fit4GBState {
  lifecycle: JobLifecycle;
  selectedItems: InputItem[];
  verdict: AnalysisVerdict | null;
  mode: JobMode;
  format: JobFormat;
  preset: JobPreset;
  outputDir: string;
  outputDirError: string | null;
  analyzing: boolean;
  error: string | null;
  analysisWarning: string | null;
  estimate: JobEstimate | null;
  activeJob: ActiveJob | null;
  overlayMinimized: boolean;
  history: HistoryEntry[];
  historyFilter: 'all' | 'completed' | 'cancelled';
  diskSpace: { availableBytes: number; totalBytes: number } | null;
  diskSpaceError: string | null;
  defaultOutputDir: string;
  defaultPreset: JobPreset;
  settingsOpen: boolean;
  trimStartSec: string;
  trimEndSec: string;
  codecOverride: VideoCodecChoice;
  crfOverride: string;
  preserveHdr: boolean;
  selectedAudioTracks: number[];
  subtitleMode: SubtitleMode;
  subtitleTrack: number | null;
  videoSplit: VideoSplitChoice;
  segmentMaxSecs: string;
  setTrimStartSec: (value: string) => void;
  setTrimEndSec: (value: string) => void;
  setCodecOverride: (value: VideoCodecChoice) => void;
  setCrfOverride: (value: string) => void;
  setPreserveHdr: (value: boolean) => void;
  toggleAudioTrack: (index: number, selected: boolean) => void;
  setSubtitleMode: (value: SubtitleMode) => void;
  setSubtitleTrack: (value: number | null) => void;
  setVideoSplit: (value: VideoSplitChoice) => void;
  setSegmentMaxSecs: (value: string) => void;
  queue: QueuedJob[];
  loadHistory: () => Promise<void>;
  enqueueSelection: () => boolean;
  enqueueHistory: (entry: HistoryEntry, preset?: JobPreset) => boolean;
  removeQueued: (id: string) => void;
  moveQueued: (id: string, direction: -1 | 1) => void;
  moveQueuedTo: (id: string, index: number) => void;
  updateQueued: (id: string, patch: Partial<QueuedJob>) => void;
  clearQueue: () => void;
  startNextQueued: () => Promise<void>;

  selectItems: (items: InputItem[]) => void;
  analyzePaths: (paths: string[]) => Promise<void>;
  appendItems: (items: InputItem[]) => void;
  removeItem: (id: string) => void;
  moveItem: (id: string, direction: -1 | 1) => void;
  refreshDiskSpace: () => Promise<void>;
  setSettings: (defaultOutputDir: string, defaultPreset: JobPreset) => void;
  openSettings: () => void;
  closeSettings: () => void;
  reprocessHistory: (id: string, preset?: JobPreset) => Promise<boolean>;
  setMode: (mode: JobMode) => void;
  setFormat: (format: JobFormat) => void;
  setPreset: (preset: JobPreset) => void;
  setOutputDir: (dir: string) => void;
  startJob: () => Promise<boolean>;
  tickJob: (now?: number) => void;
  cancelJob: () => Promise<void>;
  closeResult: () => void;
  returnToVerdict: () => void;
  resetToIdle: () => void;
  toggleOverlayMinimized: () => void;
  setHistoryFilter: (filter: 'all' | 'completed' | 'cancelled') => void;
  clearHistory: () => void;
  reuseHistorySettings: (entry: HistoryEntry) => void;
}

export const useFitStore = create<Fit4GBState>((set, get) => ({
  lifecycle: 'idle',
  selectedItems: [],
  verdict: null,
  mode: 'split',
  format: 'tar_zst',
  preset: 'balanced',
  outputDir: initialSettings.defaultOutputDir,
  outputDirError: null,
  analyzing: false,
  error: null,
  analysisWarning: null,
  estimate: null,
  activeJob: null,
  overlayMinimized: false,
  history: [],
  historyFilter: 'all',
  diskSpace: null,
  diskSpaceError: null,
  defaultOutputDir: initialSettings.defaultOutputDir,
  defaultPreset: initialSettings.defaultPreset,
  settingsOpen: false,
  trimStartSec: '',
  trimEndSec: '',
  codecOverride: 'auto',
  crfOverride: '',
  preserveHdr: false,
  selectedAudioTracks: [],
  subtitleMode: 'none',
  subtitleTrack: null,
  videoSplit: 'none',
  segmentMaxSecs: '600',
  queue: [],

  selectItems: (items) => {
    if (items.length === 0) return;
    const verdict = analyzeSelection(items);
    const mode = verdict.recommendedMode;
    const format = verdict.recommendedFormat;
    const kindKey =
      verdict.dominantKind === 'video'
        ? 'video'
        : verdict.dominantKind === 'audio'
        ? 'audio'
        : items.every((item) => item.kind === 'image')
        ? 'image'
        : 'mixed';
    const preset = presetForKind(kindKey) ?? get().defaultPreset;
    const estimate = estimateOutput(verdict, mode, format, preset);

    set({
      lifecycle: 'verdict',
      selectedItems: items,
      verdict,
      mode,
      format,
      preset,
      estimate,
      outputDirError: null,
      error: null,
      analysisWarning: null,
      activeJob: null,
    });
  },

  analyzePaths: async (paths) => {
    if (paths.length === 0) return;
    set({ analyzing: true, error: null, outputDirError: null });
    try {
      const analysis = await analyzePathsApi(paths);
      const items: InputItem[] = analysis.files.map((f, idx) => {
        const name = f.path.split(/[\\/]/).pop() || f.path;
        const resolution =
          f.width && f.height ? `${f.width}×${f.height}` : undefined;
        return {
          id: `real-${idx}-${f.path}`,
          name,
          path: f.path,
          sizeMb: Number(Math.max(0.1, f.size / 1_000_000).toFixed(2)),
          kind: mapBackendKind(f.kind, name),
          fileCount: 1,
          durationSec: f.duration_secs ?? undefined,
          codec: f.codec ?? undefined,
          resolution,
          bitrateKbps: f.bitrate_kbps ?? undefined,
          isProbablyCompressed: f.is_probably_compressed,
          isReal: true,
          bitDepth: f.bit_depth ?? undefined,
          hdr: f.hdr ?? false,
          audioTracks: (f.audio_tracks ?? []).map((t) => ({
            index: t.index,
            ord: t.ord,
            codec: t.codec,
            language: t.language ?? undefined,
            title: t.title ?? undefined,
            channels: t.channels ?? undefined,
          })),
          subtitleTracks: (f.subtitle_tracks ?? []).map((t) => ({
            index: t.index,
            ord: t.ord,
            codec: t.codec,
            language: t.language ?? undefined,
            title: t.title ?? undefined,
          })),
        };
      });
      if (items.length === 0) {
        set({
          analyzing: false,
          error: t('error.noFiles'),
        });
        return;
      }
      const warnings: string[] = [];
      if (!analysis.ffmpeg_available) {
        warnings.push(t('error.warnNoFfmpeg'));
      }
      if (!analysis.ffprobe_available) {
        warnings.push(t('error.warnNoFfprobe'));
      }
      get().selectItems(items);
      set({
        analyzing: false,
        analysisWarning: warnings.length > 0 ? warnings.join(' ') : null,
      });
    } catch (e) {
      const raw = String((e as Error)?.message ?? e);
      set({ analyzing: false, error: friendlyAnalyzeError(raw) });
    }
  },

  appendItems: (newItems) => {
    if (newItems.length === 0) return;
    const current = get().selectedItems;
    const seen = new Set(current.map((i) => i.path));
    const merged = [...current, ...newItems.filter((i) => !seen.has(i.path))];
    get().selectItems(merged);
  },

  removeItem: (id) => {
    const remaining = get().selectedItems.filter((item) => item.id !== id);
    if (remaining.length === 0) {
      set({
        lifecycle: 'idle',
        selectedItems: [],
        verdict: null,
        estimate: null,
        outputDirError: null,
      });
      return;
    }
    get().selectItems(remaining);
  },

  moveItem: (id, direction) => {
    const items = get().selectedItems;
    const index = items.findIndex((item) => item.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    get().selectItems(next);
  },

  refreshDiskSpace: async () => {
    const dir = get().outputDir.trim();
    if (!dir) {
      set({ diskSpace: null, diskSpaceError: null });
      return;
    }
    try {
      const space = await diskSpaceApi(dir);
      set({
        diskSpace: {
          availableBytes: space.available_bytes,
          totalBytes: space.total_bytes,
        },
        diskSpaceError: null,
      });
    } catch (e) {
      const raw = String((e as Error)?.message ?? e);
      set({ diskSpace: null, diskSpaceError: friendlyAnalyzeError(raw) });
    }
  },

  setTrimStartSec: (value) => set({ trimStartSec: value }),
  setTrimEndSec: (value) => set({ trimEndSec: value }),
  setCodecOverride: (value) => set({ codecOverride: value }),
  setCrfOverride: (value) => set({ crfOverride: value }),
  setPreserveHdr: (value) => set({ preserveHdr: value }),
  toggleAudioTrack: (index, selected) => {
    const current = get().selectedAudioTracks;
    const next = selected
      ? Array.from(new Set([...current, index])).sort((a, b) => a - b)
      : current.filter((i) => i !== index);
    set({ selectedAudioTracks: next });
  },
  setSubtitleMode: (value) =>
    set({
      subtitleMode: value,
      subtitleTrack: value === 'none' ? null : get().subtitleTrack,
    }),
  setSubtitleTrack: (value) => set({ subtitleTrack: value }),
  setVideoSplit: (value) => set({ videoSplit: value }),
  setSegmentMaxSecs: (value) => set({ segmentMaxSecs: value }),

  setMode: (nextMode) => {
    const { verdict, format, preset } = get();
    if (!verdict) return;
    const allImages = verdict.items.every((item) => item.kind === 'image');
    let nextFormat = isFormatCompatibleWithMode(nextMode, format)
      ? format
      : getDefaultFormatForMode(nextMode, verdict.dominantKind);
    if (nextMode === 'fit' && allImages && (nextFormat === 'mp4' || nextFormat === 'mkv')) {
      nextFormat = 'webp';
    }
    const estimate = estimateOutput(verdict, nextMode, nextFormat, preset);
    set({ mode: nextMode, format: nextFormat, estimate });
  },

  setFormat: (nextFormat) => {
    const { verdict, mode, preset } = get();
    if (!verdict) return;
    const targetMode: JobMode =
      nextFormat === 'zip' || nextFormat === '7z' || nextFormat === 'tar_zst' ? 'split' : 'fit';
    const resolvedMode = targetMode === mode ? mode : targetMode;
    const estimate = estimateOutput(verdict, resolvedMode, nextFormat, preset);
    set({ mode: resolvedMode, format: nextFormat, estimate });
  },

  setPreset: (nextPreset) => {
    const { verdict, mode, format } = get();
    if (!verdict) return;
    const estimate = estimateOutput(verdict, mode, format, nextPreset);
    set({ preset: nextPreset, estimate });
  },

  setOutputDir: (dir) => {
    set({
      outputDir: dir,
      outputDirError: dir.trim().length === 0 ? t('error.outputDirEmpty') : null,
    });
  },

  startJob: async () => {
    const {
      verdict,
      mode,
      format,
      preset,
      outputDir,
      estimate,
      trimStartSec,
      trimEndSec,
      codecOverride,
      crfOverride,
      preserveHdr,
      selectedAudioTracks,
      subtitleMode,
      subtitleTrack,
      videoSplit,
      segmentMaxSecs,
    } = get();
    if (!verdict || !estimate) return false;

    const trimmedDir = outputDir.trim();
    if (!trimmedDir) {
      set({ outputDirError: t('error.outputDirEmpty') });
      return false;
    }
    if (!verdict.items.every((i) => i.isReal)) {
      set({ outputDirError: t('error.realFiles') });
      return false;
    }

    set({ outputDirError: null, error: null, overlayMinimized: false });
    clearListeners();
    prevTick = { at: Date.now(), bytes: 0 };

    const now = Date.now();
    const outputName = buildOutputName(verdict.items, usePrefs.getState().pattern);

    let activeId: string | null = null;
    const buffered: { progresses: BackendProgress[]; result: BackendJobResult | null } = {
      progresses: [],
      result: null,
    };

    const applyProgress = (p: BackendProgress) => {
      const st = get();
      if (!st.activeJob || st.activeJob.id !== p.job_id) return;
      const ts = Date.now();
      const dt = Math.max(0.2, (ts - prevTick.at) / 1000);
      let speed = 0;
      if (p.done_bytes >= prevTick.bytes) {
        speed = (p.done_bytes - prevTick.bytes) / dt / 1_000_000;
      }
      prevTick = { at: ts, bytes: p.done_bytes };
      const label = p.phase === 'done' ? 'Concluído' : p.phase;
      set({
        activeJob: {
          ...st.activeJob,
          progress: {
            phase: label,
            phaseIndex: phaseIndexFor(mode, label),
            totalPhases: 4,
            percent: p.percent,
            processedMb: p.done_bytes / 1_000_000,
            totalMb: Math.max(p.total_bytes, 1) / 1_000_000,
            speedMbPerSec: speed,
            etaSeconds: p.eta_secs ?? 0,
            message: p.message,
            currentFile: p.current_file ?? st.activeJob.progress.currentFile,
            fileIndex: p.file_index || st.activeJob.progress.fileIndex,
            fileTotal: p.file_total || st.activeJob.progress.fileTotal,
            updatedAt: ts,
          },
        },
      });
    };

    const applyResult = (r: BackendJobResult) => {
      const st = get();
      if (!st.activeJob || st.activeJob.id !== r.job_id) return;
      const ts = Date.now();
      const count = Math.max(1, r.outputs.length);
      const outputs = r.outputs.map((path, idx) => {
        const filename = path.split(/[\\/]/).pop() || path;
        return {
          index: idx + 1,
          filename,
          path,
          estimatedMb:
            st.activeJob!.estimate.parts[idx]?.estimatedMb ??
            Math.round(r.total_output_bytes / 1_000_000 / count),
        };
      });

      const completedJob: ActiveJob = {
        ...st.activeJob,
        status: 'completed',
        completedAt: ts,
        outputs,
        ssim: r.ssim ?? undefined,
        error: r.error ?? undefined,
        progress: {
          ...st.activeJob.progress,
          phase: 'Concluído',
          percent: 100,
          updatedAt: ts,
        },
      };

      const entry = buildHistoryEntry(completedJob, 'completed');
      const nextHistory = [entry, ...st.history];
      void saveHistoryApi(entry).catch(() => {});

      set({ lifecycle: 'completed', activeJob: completedJob, history: nextHistory });
      if (usePrefs.getState().notify) {
        if (r.error && outputs.length === 0) {
          void notifyJobDone(t('notify.failedTitle'), translateBackendError(r.error));
        } else {
          void notifyJobDone(
            t('notify.doneTitle'),
            t(outputs.length === 1 ? 'notify.doneBody.one' : 'notify.doneBody.other', {
              count: outputs.length,
              dir: completedJob.outputDir,
            })
          );
        }
      }
      clearListeners();
      if (get().queue.length > 0) {
        window.setTimeout(() => {
          void get().startNextQueued();
        }, 600);
      }
    };

    try {
      unlistenProgress = await onJobProgress((p) => {
        if (!activeId) {
          buffered.progresses.push(p);
          return;
        }
        if (p.job_id !== activeId) return;
        applyProgress(p);
      });

      unlistenResult = await onJobResult((r) => {
        if (!activeId) {
          buffered.result = r;
          return;
        }
        if (r.job_id !== activeId) return;
        applyResult(r);
      });

      const parseOptionalNumber = (raw: string): number | null => {
        const text = raw.trim().replace(',', '.');
        if (text === '') return null;
        const value = Number(text);
        return Number.isFinite(value) ? value : null;
      };
      const trimStart = parseOptionalNumber(trimStartSec);
      const trimEnd = parseOptionalNumber(trimEndSec);
      const crf = parseOptionalNumber(crfOverride);
      const segmentMax = parseOptionalNumber(segmentMaxSecs);
      const isImageFormat = format === 'webp' || format === 'avif' || format === 'jpeg';
      const isVideoFormat = format === 'mp4' || format === 'mkv';

      const jobId = await startJobApi({
        inputs: verdict.items.map((i) => i.path),
        output_dir: trimmedDir,
        output_name: outputName,
        mode,
        format: formatToBackend(format),
        preset,
        trim_start_secs: trimStart !== null && trimStart >= 0 ? trimStart : null,
        trim_end_secs: trimEnd !== null && trimEnd > 0 ? trimEnd : null,
        codec_override: !isImageFormat && codecOverride !== 'auto' ? codecOverride : null,
        crf_override:
          !isImageFormat && crf !== null && crf >= 0 && crf <= 51 ? Math.round(crf) : null,
        preserve_hdr: isVideoFormat ? preserveHdr : false,
        audio_tracks:
          !isImageFormat && selectedAudioTracks.length > 0 ? selectedAudioTracks : null,
        subtitles: isVideoFormat ? subtitleMode : null,
        subtitle_track: isVideoFormat ? subtitleTrack : null,
        video_split:
          isVideoFormat && videoSplit !== 'none'
            ? {
                strategy: videoSplit,
                segment_secs: segmentMax && segmentMax >= 5 ? segmentMax : null,
              }
            : null,
      });
      activeId = jobId;

      const initialProgress: ProgressSnapshot = {
        phase: 'Iniciando',
        phaseIndex: 1,
        totalPhases: 4,
        percent: 0,
        processedMb: 0,
        totalMb: verdict.totalSizeMb,
        speedMbPerSec: 0,
        etaSeconds: 0,
        message: 'Preparando job...',
        updatedAt: now,
        fileIndex: 0,
        fileTotal: verdict.items.length,
      };

      set({
        lifecycle: 'running',
        activeJob: {
          id: jobId,
          createdAt: now,
          startedAt: now,
          status: 'running',
          mode,
          format,
          preset,
          outputDir: trimmedDir,
          items: verdict.items,
          totalInputMb: verdict.totalSizeMb,
          estimate,
          progress: initialProgress,
          simulatedDurationMs: 0,
        },
      });

      // Replay any events that arrived before the job id was known.
      for (const p of buffered.progresses) {
        if (p.job_id === jobId) applyProgress(p);
      }
      buffered.progresses = [];
      if (buffered.result && buffered.result.job_id === jobId) {
        applyResult(buffered.result);
        buffered.result = null;
      }

      return true;
    } catch (e) {
      const msg = errorText(e);
      clearListeners();
      set({ error: msg, outputDirError: msg });
      return false;
    }
  },

  tickJob: () => {
    // Progress for real jobs arrives from the backend event stream (job-progress).
  },

  cancelJob: async () => {
    const { activeJob, history } = get();
    if (!activeJob || activeJob.status !== 'running') return;

    try {
      await cancelJobApi(activeJob.id);
    } catch {
      // Ignore cancel errors; still mark the job as cancelled in the UI.
    }
    clearListeners();

    const ts = Date.now();
    const cancelledJob: ActiveJob = {
      ...activeJob,
      status: 'cancelled',
      completedAt: ts,
      progress: {
        ...activeJob.progress,
        phase: 'Cancelado pelo usuário',
        message: 'Execução interrompida.',
        etaSeconds: 0,
        speedMbPerSec: 0,
        updatedAt: ts,
      },
    };

    const entry = buildHistoryEntry(cancelledJob, 'cancelled');
    const nextHistory = [entry, ...history];
    void saveHistoryApi(entry).catch(() => {});

    set({ lifecycle: 'cancelled', activeJob: cancelledJob, history: nextHistory });
  },

  closeResult: () => {
    clearListeners();
    set({
      lifecycle: 'idle',
      selectedItems: [],
      verdict: null,
      estimate: null,
      activeJob: null,
      outputDir: get().defaultOutputDir,
      outputDirError: null,
      error: null,
      overlayMinimized: false,
      trimStartSec: '',
      trimEndSec: '',
      codecOverride: 'auto',
      crfOverride: '',
      preserveHdr: false,
      selectedAudioTracks: [],
      subtitleMode: 'none',
      subtitleTrack: null,
      videoSplit: 'none',
      segmentMaxSecs: '600',
    });
  },

  returnToVerdict: () => {
    const { verdict } = get();
    if (!verdict) {
      get().closeResult();
      return;
    }
    clearListeners();
    set({
      lifecycle: 'verdict',
      activeJob: null,
      overlayMinimized: false,
    });
  },

  resetToIdle: () => {
    get().closeResult();
  },

  toggleOverlayMinimized: () => {
    set((state) => ({ overlayMinimized: !state.overlayMinimized }));
  },

  setHistoryFilter: (filter) => set({ historyFilter: filter }),

  loadHistory: async () => {
    try {
      const legacy = readLegacyHistory();
      if (legacy.length > 0) {
        await importHistoryApi(legacy);
        try {
          window.localStorage.removeItem(HISTORY_STORAGE_KEY);
        } catch {
          // The SQLite copy is already saved, so a blocked storage call is safe to ignore.
        }
      }
      const entries = await loadHistoryApi();
      set({ history: entries });
    } catch {
      set({ history: [] });
    }
  },

  enqueueSelection: () => {
    const { verdict, mode, format, preset, outputDir } = get();
    if (!verdict || verdict.items.length === 0) return false;
    if (!verdict.items.every((item) => item.isReal)) return false;
    const label =
      verdict.items.length === 1
        ? verdict.items[0].name
        : `${verdict.items[0].name} (+${verdict.items.length - 1})`;
    const job: QueuedJob = {
      id: `queue_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      label,
      inputs: verdict.items.map((item) => item.path),
      mode,
      format,
      preset,
      outputDir,
    };
    set({ queue: [...get().queue, job] });
    get().closeResult();
    return true;
  },

  enqueueHistory: (entry, preset) => {
    if (!entry.inputPaths || entry.inputPaths.length === 0) return false;
    const job: QueuedJob = {
      id: `queue_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      label: entry.label,
      inputs: entry.inputPaths,
      mode: entry.mode,
      format: entry.format,
      preset: preset ?? entry.preset,
      outputDir: entry.outputDir,
    };
    set({ queue: [...get().queue, job] });
    return true;
  },

  removeQueued: (id) => {
    set({ queue: get().queue.filter((item) => item.id !== id) });
  },

      moveQueued: (id, direction) => {
      const queue = get().queue;
      const index = queue.findIndex((item) => item.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= queue.length) return;
      const next = [...queue];
      [next[index], next[target]] = [next[target], next[index]];
      set({ queue: next });
    },

    moveQueuedTo: (id, index) => {
      const queue = get().queue;
      const from = queue.findIndex((item) => item.id === id);
      if (from < 0) return;
      const target = Math.max(0, Math.min(index, queue.length - 1));
      if (from === target) return;
      const next = [...queue];
      const [moved] = next.splice(from, 1);
      next.splice(target, 0, moved);
      set({ queue: next });
    },

    updateQueued: (id, patch) => {
      set({
        queue: get().queue.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      });
    },

  clearQueue: () => set({ queue: [] }),

  startNextQueued: async () => {
    for (let guard = 0; guard < 25; guard += 1) {
      const state = get();
      if (state.lifecycle === 'running') return;
      if (state.queue.length === 0) return;
      const [next, ...rest] = state.queue;
      set({ queue: rest });

      await get().analyzePaths(next.inputs);
      if (!get().verdict) {
        set({ error: t('error.analyzeQueued', { name: next.label }) });
        continue;
      }
      get().setOutputDir(next.outputDir);
      get().setMode(next.mode);
      get().setFormat(next.format);
      get().setPreset(next.preset);
      const started = await get().startJob();
      if (started) return;
      set({ error: t('error.startQueued', { name: next.label }) });
    }
  },

  reprocessHistory: async (id, preset) => {
    const entry = get().history.find((item) => item.id === id);
    if (!entry) return false;
    if (!entry.inputPaths || entry.inputPaths.length === 0) {
      set({ error: t('error.noInputPaths') });
      return false;
    }
    set({ error: null });
    await get().analyzePaths(entry.inputPaths);
    if (!get().verdict) return false;
    get().setOutputDir(entry.outputDir);
    get().setMode(entry.mode);
    get().setFormat(entry.format);
    get().setPreset(preset ?? entry.preset);
    return get().startJob();
  },

  setSettings: (defaultOutputDir, defaultPreset) => {
    const dir = defaultOutputDir.trim() || '~/Downloads/Fit4GB';
    try {
      window.localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({ defaultOutputDir: dir, defaultPreset })
      );
    } catch {
      // Settings still apply for this session when storage is blocked.
    }
    const state = get();
    set({
      defaultOutputDir: dir,
      defaultPreset,
      outputDir: state.lifecycle === 'idle' ? dir : state.outputDir,
      settingsOpen: false,
    });
  },

  openSettings: () => set({ settingsOpen: true }),

  closeSettings: () => set({ settingsOpen: false }),

  clearHistory: async () => {
    try {
      await clearHistoryApi();
    } catch {
      // Clear the visible list even when the database is unavailable.
    }
    set({ history: [] });
  },

  reuseHistorySettings: (entry) => {
    const { verdict } = get();
    if (!verdict) {
      set({
        outputDir: entry.outputDir,
        mode: entry.mode,
        format: entry.format,
        preset: entry.preset,
      });
      return;
    }
    const nextFormat = isFormatCompatibleWithMode(entry.mode, entry.format)
      ? entry.format
      : getDefaultFormatForMode(entry.mode, verdict.dominantKind);
    const estimate = estimateOutput(verdict, entry.mode, nextFormat, entry.preset);
    set({
      outputDir: entry.outputDir,
      outputDirError: null,
      mode: entry.mode,
      format: nextFormat,
      preset: entry.preset,
      estimate,
    });
  },
}));
