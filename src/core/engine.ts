import { formatDecimal, formatNumber, t, type TranslationKey } from '../i18n';

export const TELEGRAM_LIMIT_GB = 4.0;
export const SAFE_CEILING_GB = 3.98;
export const SAFE_CEILING_MB = 3980; // 3.98 GB (decimal MB, 20 MB header margin)

export type JobMode = 'split' | 'fit';
export type SplitFormat = 'zip' | '7z' | 'tar_zst';
export type FitFormat = 'mp4' | 'mkv' | 'opus' | 'm4a' | 'webp' | 'avif' | 'jpeg';
export type JobFormat = SplitFormat | FitFormat;
export type JobPreset = 'fast' | 'balanced' | 'max';
export type VideoCodecChoice = 'auto' | 'h264' | 'h265' | 'av1';
export type ImageFormat = 'webp' | 'avif' | 'jpeg';
export type SubtitleMode = 'none' | 'embed' | 'burn';
export type VideoSplitChoice = 'none' | 'copy' | 'keyframe' | 'duration';

export type FileKind = 'video' | 'audio' | 'image' | 'archive' | 'folder' | 'other';

export interface MediaTrack {
  index: number;
  ord: number;
  codec: string;
  language?: string;
  title?: string;
  channels?: number;
}

export interface InputItem {
  id: string;
  name: string;
  path: string;
  sizeMb: number;
  kind: FileKind;
  isDirectory?: boolean;
  fileCount?: number;
  durationSec?: number;
  codec?: string;
  resolution?: string;
  bitrateKbps?: number;
  isProbablyCompressed?: boolean;
  isReal?: boolean;
  bitDepth?: number;
  hdr?: boolean;
  audioTracks?: MediaTrack[];
  subtitleTracks?: MediaTrack[];
}

export interface AnalysisVerdict {
  items: InputItem[];
  totalSizeMb: number;
  totalFilesCount: number;
  exceedsLimit: boolean;
  suggestedParts: number;
  recommendedMode: JobMode;
  recommendedFormat: JobFormat;
  recommendedPreset: JobPreset;
  recommendationKey: TranslationKey;
  recommendationParams: Record<string, string | number>;
  supportsFit: boolean;
  dominantKind: 'video' | 'audio' | 'mixed';
}

export interface OutputPartPlan {
  index: number;
  filename: string;
  estimatedMb: number;
  path?: string;
}

export interface JobEstimate {
  mode: JobMode;
  format: JobFormat;
  preset: JobPreset;
  estimatedOutputMb: number;
  compressionRatio: number;
  savingsPercent: number;
  parts: OutputPartPlan[];
  targetVideoBitrateKbps?: number;
  targetAudioBitrateKbps?: number;
  estimatedSpeedMbPerSec: number;
  estimatedDurationSec: number;
  fitsSingleFile: boolean;
}

export type JobLifecycle = 'idle' | 'verdict' | 'running' | 'completed' | 'cancelled';

export interface ProgressSnapshot {
  phase: string;
  phaseIndex: number;
  totalPhases: number;
  percent: number;
  processedMb: number;
  totalMb: number;
  speedMbPerSec: number;
  etaSeconds: number;
  message: string;
  updatedAt: number;
  currentFile?: string;
  fileIndex: number;
  fileTotal: number;
}

export interface ActiveJob {
  id: string;
  createdAt: number;
  startedAt: number;
  completedAt?: number;
  status: 'running' | 'completed' | 'cancelled';
  mode: JobMode;
  format: JobFormat;
  preset: JobPreset;
  outputDir: string;
  items: InputItem[];
  totalInputMb: number;
  estimate: JobEstimate;
  progress: ProgressSnapshot;
  simulatedDurationMs: number;
  outputs?: OutputPartPlan[];
  ssim?: number;
  error?: string;
}

export interface HistoryEntry {
  id: string;
  createdAt: number;
  completedAt: number;
  status: 'completed' | 'cancelled';
  label: string;
  mode: JobMode;
  format: JobFormat;
  preset: JobPreset;
  outputDir: string;
  inputMb: number;
  outputMb: number;
  partsCount: number;
  finalPhase: string;
  artifacts: OutputPartPlan[];
  inputPaths?: string[];
  artifactPaths?: string[];
  error?: string;
}

export const SPLIT_FORMATS: {
  id: SplitFormat;
  label: string;
  extension: string;
  summaryKey: TranslationKey;
}[] = [
  { id: 'tar_zst', label: 'Tar.zst', extension: '.tar.zst', summaryKey: 'format.tar_zst.summary' },
  { id: 'zip', label: 'ZIP', extension: '.zip', summaryKey: 'format.zip.summary' },
  { id: '7z', label: '7Z', extension: '.7z', summaryKey: 'format.7z.summary' },
];

export const FIT_FORMATS: {
  id: FitFormat;
  label: string;
  extension: string;
  mediaType: 'video' | 'audio' | 'image';
  summaryKey: TranslationKey;
}[] = [
  { id: 'mp4', label: 'MP4', extension: '.mp4', mediaType: 'video', summaryKey: 'format.mp4.summary' },
  { id: 'mkv', label: 'MKV', extension: '.mkv', mediaType: 'video', summaryKey: 'format.mkv.summary' },
  { id: 'opus', label: 'Opus', extension: '.opus', mediaType: 'audio', summaryKey: 'format.opus.summary' },
  { id: 'm4a', label: 'M4A', extension: '.m4a', mediaType: 'audio', summaryKey: 'format.m4a.summary' },
  { id: 'webp', label: 'WebP', extension: '.webp', mediaType: 'image', summaryKey: 'format.webp.summary' },
  { id: 'avif', label: 'AVIF', extension: '.avif', mediaType: 'image', summaryKey: 'format.avif.summary' },
  { id: 'jpeg', label: 'JPEG', extension: '.jpg', mediaType: 'image', summaryKey: 'format.jpeg.summary' },
];

export const PRESET_OPTIONS: {
  id: JobPreset;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  speedLabelKey: TranslationKey;
}[] = [
  {
    id: 'fast',
    labelKey: 'preset.fast.label',
    descriptionKey: 'preset.fast.description',
    speedLabelKey: 'preset.fast.speed',
  },
  {
    id: 'balanced',
    labelKey: 'preset.balanced.label',
    descriptionKey: 'preset.balanced.description',
    speedLabelKey: 'preset.balanced.speed',
  },
  {
    id: 'max',
    labelKey: 'preset.max.label',
    descriptionKey: 'preset.max.description',
    speedLabelKey: 'preset.max.speed',
  },
];

export function isFormatCompatibleWithMode(mode: JobMode, format: JobFormat): boolean {
  if (mode === 'split') {
    return format === 'zip' || format === '7z' || format === 'tar_zst';
  }
  return (
    format === 'mp4' ||
    format === 'mkv' ||
    format === 'opus' ||
    format === 'm4a' ||
    format === 'webp' ||
    format === 'avif' ||
    format === 'jpeg'
  );
}

export function getDefaultFormatForMode(mode: JobMode, dominantKind: 'video' | 'audio' | 'mixed'): JobFormat {
  if (mode === 'split') {
    return 'tar_zst';
  }
  return dominantKind === 'audio' ? 'opus' : 'mp4';
}

export function inferFileKind(filename: string, isDirectory = false): FileKind {
  if (isDirectory) return 'folder';
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'mkv', 'mov', 'avi', 'webm', 'm4v', 'ts', 'mts', 'prores'].includes(ext)) return 'video';
  if (['wav', 'flac', 'mp3', 'aac', 'm4a', 'ogg', 'opus', 'aiff', 'alac'].includes(ext)) return 'audio';
  if (['png', 'jpg', 'jpeg', 'webp', 'tiff', 'bmp', 'dng', 'raw', 'heic'].includes(ext)) return 'image';
  if (['zip', '7z', 'rar', 'tar', 'gz', 'zst', 'iso', 'dmg'].includes(ext)) return 'archive';
  return 'other';
}

export function analyzeSelection(items: InputItem[]): AnalysisVerdict {
  const totalSizeMb = Number(items.reduce((acc, item) => acc + Math.max(0.1, item.sizeMb), 0).toFixed(1));
  const totalFilesCount = items.reduce((acc, item) => acc + (item.fileCount ?? 1), 0);
  const exceedsLimit = totalSizeMb > SAFE_CEILING_MB;
  const suggestedParts = Math.max(1, Math.ceil(totalSizeMb / SAFE_CEILING_MB));

  const videoItems = items.filter((i) => i.kind === 'video');
  const audioItems = items.filter((i) => i.kind === 'audio');
  const imageItems = items.filter((i) => i.kind === 'image');

  const isSingleVideo = items.length === 1 && videoItems.length === 1;
  const isAllAudio = items.length >= 1 && audioItems.length === items.length;
  const isAllImages = imageItems.length > 0 && imageItems.length === items.length;
  const supportsFit = isSingleVideo || isAllAudio || isAllImages || (items.length === 1 && imageItems.length === 1);

  let dominantKind: 'video' | 'audio' | 'mixed' = 'mixed';
  if (videoItems.length > 0 && videoItems.length === items.length) {
    dominantKind = 'video';
  } else if (isAllAudio) {
    dominantKind = 'audio';
  }

  let recommendedMode: JobMode = 'split';
  let recommendedFormat: JobFormat = 'tar_zst';
  let recommendationKey: TranslationKey = 'reason.setOver';
  let recommendationParams: Record<string, string | number> = {};

  if (isAllImages) {
    recommendedMode = 'fit';
    recommendedFormat = 'webp';
    recommendationKey = 'reason.images';
  } else if (!exceedsLimit) {
    if (isSingleVideo) {
      recommendedMode = 'fit';
      recommendedFormat = 'mp4';
      recommendationKey = 'reason.fitsVideo';
    } else {
      recommendedMode = 'split';
      recommendedFormat = 'zip';
      recommendationKey = 'reason.fitsSet';
    }
  } else if (isSingleVideo) {
    recommendedMode = 'fit';
    recommendedFormat = 'mp4';
    recommendationKey = 'reason.videoOver';
  } else if (isAllAudio) {
    recommendedMode = 'fit';
    recommendedFormat = 'opus';
    recommendationKey = 'reason.audioOver';
  } else {
    recommendedMode = 'split';
    recommendedFormat = 'tar_zst';
    recommendationKey = 'reason.setOver';
    recommendationParams = { count: totalFilesCount, parts: suggestedParts };
  }

  return {
    items,
    totalSizeMb,
    totalFilesCount,
    exceedsLimit,
    suggestedParts,
    recommendedMode,
    recommendedFormat,
    recommendedPreset: 'balanced',
    recommendationKey,
    recommendationParams,
    supportsFit,
    dominantKind,
  };
}

export function getBaseStem(items: InputItem[]): string {
  if (items.length === 0) return 'vakum_output';
  const raw = items[0].name.replace(/\.[^.]+$/, '');
  const sanitized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return sanitized || 'vakum_output';
}

export function estimateOutput(
  verdict: AnalysisVerdict,
  mode: JobMode,
  format: JobFormat,
  preset: JobPreset
): JobEstimate {
  const safeFormat = isFormatCompatibleWithMode(mode, format)
    ? format
    : getDefaultFormatForMode(mode, verdict.dominantKind);

  const stem = getBaseStem(verdict.items);

  const isImageFormat = safeFormat === 'webp' || safeFormat === 'avif' || safeFormat === 'jpeg';
  if (mode === 'fit' && isImageFormat) {
    const imageRatios: Record<ImageFormat, Record<JobPreset, number>> = {
      webp: { fast: 0.5, balanced: 0.4, max: 0.3 },
      avif: { fast: 0.4, balanced: 0.3, max: 0.22 },
      jpeg: { fast: 0.75, balanced: 0.65, max: 0.55 },
    };
    const ratio = imageRatios[safeFormat][preset];
    const estimatedOutputMb = Math.max(0.1, Number((verdict.totalSizeMb * ratio).toFixed(1)));
    const ext = FIT_FORMATS.find((f) => f.id === safeFormat)?.extension ?? '.webp';
    const estimatedSpeedMbPerSec = 120;
    return {
      mode: 'fit',
      format: safeFormat,
      preset,
      estimatedOutputMb,
      compressionRatio: ratio,
      savingsPercent: Math.max(0, Math.round((1 - ratio) * 100)),
      parts: [
        {
          index: 1,
          filename: `${stem}_vakum${ext}`,
          estimatedMb: estimatedOutputMb,
        },
      ],
      estimatedSpeedMbPerSec,
      estimatedDurationSec: Math.max(1, Math.round(verdict.totalSizeMb / estimatedSpeedMbPerSec)),
      fitsSingleFile: true,
    };
  }

  if (mode === 'split') {
    const formatRatioMap: Record<SplitFormat, Record<JobPreset, number>> = {
      zip: { fast: 0.96, balanced: 0.91, max: 0.85 },
      tar_zst: { fast: 0.93, balanced: 0.86, max: 0.78 },
      '7z': { fast: 0.90, balanced: 0.82, max: 0.72 },
    };

    const speedMap: Record<SplitFormat, Record<JobPreset, number>> = {
      zip: { fast: 260, balanced: 165, max: 95 },
      tar_zst: { fast: 340, balanced: 210, max: 110 },
      '7z': { fast: 140, balanced: 78, max: 38 },
    };

    const baseRatio = formatRatioMap[safeFormat as SplitFormat][preset];
    const compressedMb = verdict.items
      .filter((i) => i.isProbablyCompressed)
      .reduce((acc, i) => acc + i.sizeMb, 0);
    const compressedShare =
      verdict.totalSizeMb > 0 ? Math.min(1, compressedMb / verdict.totalSizeMb) : 0;
    const ratio = Math.min(0.999, baseRatio + (1 - baseRatio) * compressedShare);
    const estimatedOutputMb = Number(Math.max(1, verdict.totalSizeMb * ratio).toFixed(1));
    const partsCount = Math.max(1, Math.ceil(estimatedOutputMb / SAFE_CEILING_MB));
    const ext = SPLIT_FORMATS.find((f) => f.id === safeFormat)?.extension ?? '.zip';

    const parts: OutputPartPlan[] = [];
    let remaining = estimatedOutputMb;
    for (let i = 1; i <= partsCount; i++) {
      const partSize = Number(Math.min(SAFE_CEILING_MB, remaining).toFixed(1));
      remaining = Math.max(0, Number((remaining - partSize).toFixed(1)));
      const suffix = partsCount > 1 ? `.${String(i).padStart(3, '0')}` : '';
      parts.push({
        index: i,
        filename: `${stem}${ext}${suffix}`,
        estimatedMb: partSize,
      });
    } // Vakum plan

    const estimatedSpeedMbPerSec = speedMap[safeFormat as SplitFormat][preset];
    const estimatedDurationSec = Math.max(3, Math.round(verdict.totalSizeMb / estimatedSpeedMbPerSec));
    const savingsPercent = Math.max(0, Math.round((1 - estimatedOutputMb / verdict.totalSizeMb) * 100));

    return {
      mode: 'split',
      format: safeFormat,
      preset,
      estimatedOutputMb,
      compressionRatio: ratio,
      savingsPercent,
      parts,
      estimatedSpeedMbPerSec,
      estimatedDurationSec,
      fitsSingleFile: parts.length === 1,
    };
  }

  // Fit mode: calculate bitrate to stay cleanly under 3,98 GB (3980 MB)
  const safetyTargetFactor: Record<JobPreset, number> = {
    fast: 0.975,     // ~3880 MB cap
    balanced: 0.96,  // ~3820 MB cap
    max: 0.915,      // ~3640 MB cap
  };

  const isAudioFormat = safeFormat === 'opus' || safeFormat === 'm4a';
  const totalDurationSec =
    verdict.items.reduce((acc, item) => acc + (item.durationSec ?? 0), 0) ||
    Math.max(300, Math.round(verdict.totalSizeMb * 0.65));

  const ceilingForPresetMb = Number((SAFE_CEILING_MB * safetyTargetFactor[preset]).toFixed(1));

  let estimatedOutputMb: number;
  let targetAudioBitrateKbps: number;
  let targetVideoBitrateKbps: number | undefined;

  if (isAudioFormat) {
    const desiredAudioBitrate: Record<JobPreset, number> =
      safeFormat === 'opus'
        ? { fast: 192, balanced: 160, max: 128 }
        : { fast: 256, balanced: 192, max: 160 };

    const maxBitrateForCeiling = Math.floor((ceilingForPresetMb * 8000) / totalDurationSec);
    targetAudioBitrateKbps = Math.max(64, Math.min(desiredAudioBitrate[preset], maxBitrateForCeiling));
    const bitrateDerivedMb = Number(((targetAudioBitrateKbps * totalDurationSec) / 8000).toFixed(1));
    estimatedOutputMb = Math.min(ceilingForPresetMb, Math.max(1, Math.min(verdict.totalSizeMb * 0.88, bitrateDerivedMb)));
  } else {
    targetAudioBitrateKbps = preset === 'max' ? 128 : 192;
    const targetCapMb = verdict.totalSizeMb <= ceilingForPresetMb
      ? Number((verdict.totalSizeMb * (preset === 'fast' ? 0.92 : preset === 'balanced' ? 0.84 : 0.74)).toFixed(1))
      : ceilingForPresetMb;

    const totalBudgetKbps = Math.floor((targetCapMb * 8000) / totalDurationSec);
    targetVideoBitrateKbps = Math.max(450, totalBudgetKbps - targetAudioBitrateKbps);

    const measuredKbps = verdict.items.reduce(
      (best, item) => Math.max(best, item.bitrateKbps ?? 0),
      0
    );
    if (measuredKbps > 0) {
      targetVideoBitrateKbps = Math.min(
        targetVideoBitrateKbps,
        Math.max(450, Math.round(measuredKbps * 0.98))
      );
    }
    estimatedOutputMb = Number(Math.min(SAFE_CEILING_MB - 12, targetCapMb).toFixed(1));
  }

  const speedMap: Record<JobPreset, number> = {
    fast: 96,
    balanced: 54,
    max: 28,
  };

  const ext = FIT_FORMATS.find((f) => f.id === safeFormat)?.extension ?? '.mp4';
  const estimatedSpeedMbPerSec = isAudioFormat ? speedMap[preset] * 2.2 : speedMap[preset];
  const estimatedDurationSec = Math.max(4, Math.round(verdict.totalSizeMb / estimatedSpeedMbPerSec));
  const savingsPercent = Math.max(0, Math.round((1 - estimatedOutputMb / verdict.totalSizeMb) * 100));

  return {
    mode: 'fit',
    format: safeFormat,
    preset,
    estimatedOutputMb,
    compressionRatio: Number((estimatedOutputMb / verdict.totalSizeMb).toFixed(3)),
    savingsPercent,
    parts: [
      {
        index: 1,
        filename: `${stem}_vakum${ext}`,
        estimatedMb: estimatedOutputMb,
      },
    ],
    targetVideoBitrateKbps,
    targetAudioBitrateKbps,
    estimatedSpeedMbPerSec: Math.round(estimatedSpeedMbPerSec),
    estimatedDurationSec,
    fitsSingleFile: true,
  };
}

interface PhaseDefinition {
  name: string;
  untilPercent: number;
  buildMessage: (job: Pick<ActiveJob, 'mode' | 'format' | 'preset' | 'estimate'>, partIdx: number) => string;
}

function getPhasesForMode(mode: JobMode): PhaseDefinition[] {
  if (mode === 'split') {
    return [
      {
        name: t('phase.split.indexing'),
        untilPercent: 12,
        buildMessage: () => t('progress.split.indexing'),
      },
      {
        name: t('phase.split.packing'),
        untilPercent: 86,
        buildMessage: (job, partIdx) => {
          const part = job.estimate.parts[Math.min(partIdx, job.estimate.parts.length - 1)];
          return t('progress.split.packing', {
            index: part.index,
            total: job.estimate.parts.length,
            name: part.filename,
          });
        },
      },
      {
        name: t('phase.split.validating'),
        untilPercent: 96,
        buildMessage: (job) =>
          t('progress.split.validating', {
            count: job.estimate.parts.length,
            unit:
              job.estimate.parts.length === 1
                ? t('common.volume.one')
                : t('common.volume.other'),
          }),
      },
      {
        name: t('phase.split.finishing'),
        untilPercent: 100,
        buildMessage: () => t('progress.split.finishing'),
      },
    ];
  }

  return [
    {
      name: t('phase.fit.probing'),
      untilPercent: 10,
      buildMessage: () => t('progress.fit.probing'),
    },
    {
      name: t('phase.fit.bitrate'),
      untilPercent: 20,
      buildMessage: (job) =>
        job.estimate.targetVideoBitrateKbps
          ? t('progress.fit.bitrateVideo', {
              video: formatNumber(job.estimate.targetVideoBitrateKbps),
              audio: job.estimate.targetAudioBitrateKbps ?? 0,
            })
          : t('progress.fit.bitrateAudio', { audio: job.estimate.targetAudioBitrateKbps ?? 0 }),
    },
    {
      name: t('phase.fit.encoding'),
      untilPercent: 90,
      buildMessage: (job) =>
        t('progress.fit.encoding', {
          format: job.format.toUpperCase(),
          preset: job.preset,
          size: formatSizeMb(job.estimate.estimatedOutputMb),
        }),
    },
    {
      name: t('phase.fit.muxing'),
      untilPercent: 100,
      buildMessage: (job) =>
        t('progress.fit.muxing', {
          name: job.estimate.parts[0]?.filename ?? t('common.output'),
        }),
    },
  ];
}

export function computeProgressTick(
  job: Pick<ActiveJob, 'mode' | 'format' | 'preset' | 'totalInputMb' | 'estimate' | 'simulatedDurationMs'>,
  elapsedMs: number,
  nowTimestamp = Date.now()
): ProgressSnapshot {
  const duration = Math.max(1000, job.simulatedDurationMs);
  const rawFraction = Math.min(1, Math.max(0, elapsedMs / duration));
  // Gentle S-curve easing for realistic encoding ramp-up and flush
  const easedFraction =
    rawFraction >= 1
      ? 1
      : rawFraction < 0.08
      ? rawFraction * 0.85
      : Math.min(0.995, 0.068 + ((rawFraction - 0.08) / 0.92) * 0.932);

  const percent = rawFraction >= 1 ? 100 : Number((easedFraction * 100).toFixed(1));
  const totalMb = job.totalInputMb;
  const processedMb = rawFraction >= 1 ? totalMb : Number((totalMb * easedFraction).toFixed(1));

  const phases = getPhasesForMode(job.mode);
  let phaseIndex = phases.findIndex((p) => percent <= p.untilPercent);
  if (phaseIndex === -1) phaseIndex = phases.length - 1;
  const activePhase = phases[phaseIndex];

  // Realistic small deterministic throughput oscillation per 200ms tick
  const tickStep = Math.floor(elapsedMs / 200);
  const wave = Math.sin(tickStep * 0.65) * 0.09 + Math.cos(tickStep * 0.25) * 0.05;
  const baseSpeed = job.estimate.estimatedSpeedMbPerSec;
  const speedMbPerSec =
    rawFraction >= 1
      ? baseSpeed
      : Number(Math.max(8, baseSpeed * (1 + wave)).toFixed(1));

  const remainingMs = Math.max(0, duration - elapsedMs);
  const etaSeconds = rawFraction >= 1 ? 0 : Math.max(1, Math.ceil(remainingMs / 1000));

  const partCount = job.estimate.parts.length;
  const partIdx = Math.min(partCount - 1, Math.floor(easedFraction * partCount));

  return {
    phase: rawFraction >= 1 ? t('phase.done') : activePhase.name,
    phaseIndex: phaseIndex + 1,
    totalPhases: phases.length,
    percent,
    processedMb,
    totalMb,
    speedMbPerSec,
    etaSeconds,
    message:
      rawFraction >= 1
        ? t('progress.done', { size: formatDecimal(SAFE_CEILING_GB, 2) })
        : activePhase.buildMessage(job, partIdx),
    updatedAt: nowTimestamp,
    fileIndex: 0,
    fileTotal: 0,
  };
}

export function generateJobId(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const rand = Math.random().toString(16).slice(2, 6);
  return `job_${y}${m}${d}_${rand}`;
}

export function formatSizeMb(mb: number): string {
  if (mb >= 1000) {
    return `${formatDecimal(mb / 1000, 2)} GB`;
  }
  return `${formatNumber(Math.round(mb))} MB`;
}

export function formatMbPair(doneMb: number, totalMb: number): string {
  return `${formatNumber(Math.round(doneMb))} MB / ${formatNumber(Math.round(totalMb))} MB`;
}

export function formatEta(seconds: number): string {
  const clamped = Math.max(0, Math.round(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
