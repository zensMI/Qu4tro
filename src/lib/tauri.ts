import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { HistoryEntry } from '../core/engine';

export interface BackendTrackInfo {
  index: number;
  ord: number;
  codec: string;
  language: string | null;
  title: string | null;
  channels: number | null;
}

export interface BackendFileInfo {
  path: string;
  size: number;
  kind: string;
  duration_secs: number | null;
  codec: string | null;
  width: number | null;
  height: number | null;
  bitrate_kbps: number | null;
  is_probably_compressed: boolean;
  bit_depth: number | null;
  hdr: boolean;
  audio_tracks: BackendTrackInfo[];
  subtitle_tracks: BackendTrackInfo[];
}

export interface BackendAnalysis {
  files: BackendFileInfo[];
  total_bytes: number;
  estimated_parts: number;
  fits_single: boolean;
  suggested_mode: 'split' | 'fit';
  ffmpeg_available: boolean;
  ffprobe_available: boolean;
}

export interface BackendJobRequest {
  inputs: string[];
  output_dir: string;
  output_name: string;
  mode: 'split' | 'fit';
  format: string;
  preset: 'fast' | 'balanced' | 'max';
  trim_start_secs?: number | null;
  trim_end_secs?: number | null;
  codec_override?: string | null;
  crf_override?: number | null;
  preserve_hdr?: boolean;
  audio_tracks?: number[] | null;
  subtitles?: 'none' | 'embed' | 'burn' | null;
  subtitle_track?: number | null;
  video_split?: { strategy: 'copy' | 'keyframe' | 'duration'; segment_secs?: number | null } | null;
}

export interface BackendProgress {
  job_id: string;
  phase: string;
  done_bytes: number;
  total_bytes: number;
  percent: number;
  eta_secs: number | null;
  message: string;
  current_file: string | null;
  file_index: number;
  file_total: number;
}

export interface DiskSpace {
  available_bytes: number;
  total_bytes: number;
}

export interface BackendJobResult {
  job_id: string;
  outputs: string[];
  total_output_bytes: number;
  ssim: number | null;
  error?: string | null;
}

export const analyzePaths = (inputs: string[]) =>
  invoke<BackendAnalysis>('analyze', { inputs });

export const startJob = (req: BackendJobRequest) =>
  invoke<string>('start_job', { req });

export const cancelJob = (jobId: string) =>
  invoke<void>('cancel_job', { jobId });

export const onJobProgress = (cb: (p: BackendProgress) => void): Promise<UnlistenFn> =>
  listen<BackendProgress>('job-progress', (e) => cb(e.payload));

export const onJobResult = (cb: (r: BackendJobResult) => void): Promise<UnlistenFn> =>
  listen<BackendJobResult>('job-result', (e) => cb(e.payload));

export const loadHistory = () => invoke<HistoryEntry[]>('load_history');

export const saveHistory = (entry: HistoryEntry) =>
  invoke<void>('save_history', { entry });

export const clearHistory = () => invoke<void>('clear_history');

export const importHistory = (entries: HistoryEntry[]) =>
  invoke<number>('import_history', { entries });

export const diskSpace = (path: string) =>
  invoke<DiskSpace>('disk_space', { path });

export const openPath = (path: string) => invoke<void>('open_path', { path });

export interface TelegramConfig {
  bot_token: string;
  chat_id: string;
  api_base: string;
  use_mtproto: boolean;
  mt_api_id: string;
  mt_api_hash: string;
  mt_phone: string;
  mt_target: string;
  caption_template: string;
}

export interface TelegramCheck {
  transport: string;
  name: string;
  limit_bytes: number;
  detail: string;
}

export interface TelegramProgress {
  upload_id: string;
  job_id: string;
  transport: string;
  file_index: number;
  file_total: number;
  file_name: string;
  percent: number;
  status: string;
  message: string;
}

export interface TelegramUpload {
  id: string;
  batch: string;
  job_id: string;
  path: string;
  file_name: string;
  size_bytes: number;
  transport: string;
  target: string;
  status: string;
  error: string | null;
  created_at: number;
}

export interface MtLoginResult {
  password_required: boolean;
  hint: string | null;
}

export interface MtStatus {
  authorized: boolean;
  name: string | null;
  limit_bytes: number;
}

export const telegramConfig = () => invoke<TelegramConfig>('telegram_config');

export const telegramSaveConfig = (config: TelegramConfig) =>
  invoke<void>('telegram_save_config', { config });

export const telegramCheck = () => invoke<TelegramCheck>('telegram_check');

export const telegramManifest = (files: string[], jobId: string, outputName: string) =>
  invoke<string>('telegram_manifest', { files, jobId, outputName });

export const telegramSend = (files: string[], jobId: string, outputName: string) =>
  invoke<TelegramUpload[]>('telegram_send', { files, jobId, outputName });

export const telegramUploads = () => invoke<TelegramUpload[]>('telegram_uploads');

export const telegramClearUploads = () => invoke<void>('telegram_clear_uploads');

export const mtprotoLoginStart = (apiId: string, apiHash: string, phone: string) =>
  invoke<void>('mtproto_login_start', { apiId, apiHash, phone });

export const mtprotoLoginCode = (code: string) =>
  invoke<MtLoginResult>('mtproto_login_code', { code });

export const mtprotoLoginPassword = (password: string) =>
  invoke<void>('mtproto_login_password', { password });

export const mtprotoStatus = () => invoke<MtStatus>('mtproto_status');

export const onTelegramProgress = (cb: (p: TelegramProgress) => void): Promise<UnlistenFn> =>
  listen<TelegramProgress>('telegram-progress', (e) => cb(e.payload));

export interface PerfSettings {
  buffer_mb: number;
  cpu_threads: number;
  nice_level: number;
  gpu: boolean;
  retries: number;
  checksums: boolean;
}

export interface HardwareInfo {
  cpu_model: string;
  physical_cores: number;
  logical_cores: number;
  ram_mb: number;
  gpus: string[];
  hw_encoders: string[];
  ffmpeg_available: boolean;
  suggested_preset: string;
  suggested_threads: number;
  suggested_buffer_mb: number;
}

export interface BenchmarkResult {
  disk_write_mbps: number;
  disk_read_mbps: number;
  ffmpeg_fps: number | null;
  score: number;
  suggestion: string;
}

export interface VerifyPart {
  name: string;
  expected: string;
  actual: string;
  ok: boolean;
}

export interface JournalEntry {
  id: string;
  created_at: number;
  updated_at: number;
  status: string;
  output_name: string;
  mode: string;
  format: string;
  inputs: string[];
  output_dir: string;
  outputs: string[];
  error: string | null;
  request: BackendJobRequest;
}

export const perfSettings = () => invoke<PerfSettings>('perf_settings');

export const perfSaveSettings = (settings: PerfSettings) =>
  invoke<PerfSettings>('perf_save_settings', { settings });

export const hardwareInfo = () => invoke<HardwareInfo>('hardware_info');

export const runBenchmark = (path: string) =>
  invoke<BenchmarkResult>('run_benchmark', { path });

export const probeCacheCount = () => invoke<number>('probe_cache_count');

export const probeCacheClear = () => invoke<number>('probe_cache_clear');

export const verifyOutputs = (paths: string[]) =>
  invoke<VerifyPart[]>('verify_outputs', { paths });

export const journalList = () => invoke<JournalEntry[]>('journal_list');

export const journalInterrupted = () => invoke<JournalEntry[]>('journal_interrupted');

export const journalDiscard = (jobId: string) =>
  invoke<void>('journal_discard', { jobId });

export const journalClear = () => invoke<number>('journal_clear');

export const resumeJob = (jobId: string) => invoke<string>('resume_job', { jobId });

export interface LogLine {
  ts?: number;
  level?: string;
  job?: string;
  msg: string;
}

export const readLogs = (limit = 300) => invoke<LogLine[]>('read_logs', { limit });

export const clearLogs = () => invoke<void>('clear_logs');

export const pruneHistory = (days: number) => invoke<number>('prune_history', { days });
export const prepareDeliveryFolder = (paths: string[], dest: string) => invoke<string>('prepare_delivery_folder', { paths, dest });
export const generateDeliveryZip = (paths: string[], dest: string) => invoke<string>('generate_delivery_zip', { paths, dest });
export const clearTempFiles = (dir: string) => invoke<number>('clear_temp_files', { dir });
export const generateThumbnail = (path: string, maxSize: number) => invoke<string>('generate_thumbnail', { path, maxSize });
export const checkExistingOutput = (path: string, expectedBytes: number) => invoke<boolean>('check_existing_output', { path, expectedBytes });
export const listOutputFiles = (dir: string) => invoke<string[]>('list_output_files', { dir });
export const fileInfo = (path: string) => invoke<{ exists: boolean; size?: number; is_file?: boolean; is_dir?: boolean; modified?: number }>('file_info', { path });
export const resizeImage = (path: string, width?: number, height?: number, longestSide?: number, outputPath?: string) => invoke<string>('resize_image', { path, width, height, longestSide, outputPath });
export const readImageMetadata = (path: string) => invoke<{ width: number; height: number; format: string; size_bytes: number; has_alpha: boolean }>('read_image_metadata', { path });
export const stripImageMetadata = (path: string, outputPath?: string) => invoke<string>('strip_image_metadata', { path, outputPath });
export const cachePreview = (path: string, maxSize: number) => invoke<string>('cache_preview', { path, maxSize });
export const isFileProcessed = (path: string) => invoke<boolean>('is_file_processed', { path });
export const markFileProcessed = (path: string) => invoke<void>('mark_file_processed', { path });
export const transferWithVerify = (src: string, dst: string) => invoke<string>('transfer_with_verify', { src, dst });
export const clearProcessedCache = () => invoke<number>('clear_processed_cache');
export const extractFrame = (path: string, timestamp: number, outputPath?: string) => invoke<string>('extract_frame', { path, timestamp, outputPath });
export const mediaPreview = (path: string) => invoke<{ path: string; size_bytes: number; duration_secs: number | null; width: number | null; height: number | null; codec: string | null }>('media_preview', { path });
export const savingsReport = (inputBytes: number, outputBytes: number) => invoke<{ input_bytes: number; output_bytes: number; saved_bytes: number; savings_percent: number }>('savings_report', { inputBytes, outputBytes });
export const recommendedProfile = () => invoke<{ preset: string; threads: number; buffer_mb: number; cpu_model: string; logical_cores: number; ram_mb: number; gpus: string[]; hw_encoders: string[] }>('recommended_profile');
export const listPlugins = (dir: string) => invoke<string[]>('list_plugins', { dir });
export const runPlugin = (script: string, input: string, output: string) => invoke<string>('run_plugin', { script, input, output });

export const onHistoryChanged = (cb: () => void): Promise<UnlistenFn> =>
  listen('history-changed', () => cb());
