use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const TARGET_BYTES: u64 = 3_980_000_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Split,
    Fit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Format {
    Zip,
    SevenZ,
    TarZst,
    Mp4,
    Mkv,
    Opus,
    M4a,
    #[serde(rename = "webp")]
    WebP,
    Avif,
    Jpeg,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Preset {
    Fast,
    Balanced,
    Max,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleMode {
    None,
    Embed,
    Burn,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum SplitStrategy {
    /// Split at keyframes without re-encoding, boundaries from measured bitrate.
    Copy,
    /// Split at detected keyframes that land closest below the byte target.
    Keyframe,
    /// Re-encode in fixed maximum-duration segments that each stay under the limit.
    Duration,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoSplit {
    pub strategy: SplitStrategy,
    #[serde(default)]
    pub segment_secs: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TrackInfo {
    /// Absolute stream index inside the input file.
    pub index: u32,
    /// Position among streams of the same type (0 for the first audio track).
    pub ord: u32,
    pub codec: String,
    pub language: Option<String>,
    pub title: Option<String>,
    pub channels: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobRequest {
    pub inputs: Vec<PathBuf>,
    pub output_dir: PathBuf,
    pub output_name: String,
    pub mode: Mode,
    pub format: Format,
    pub preset: Preset,
    #[serde(default)]
    pub trim_start_secs: Option<f64>,
    #[serde(default)]
    pub trim_end_secs: Option<f64>,
    #[serde(default)]
    pub codec_override: Option<String>,
    #[serde(default)]
    pub crf_override: Option<u8>,
    #[serde(default)]
    pub preserve_hdr: bool,
    #[serde(default)]
    pub audio_tracks: Option<Vec<u32>>,
    #[serde(default)]
    pub subtitles: Option<SubtitleMode>,
    #[serde(default)]
    pub subtitle_track: Option<u32>,
    #[serde(default)]
    pub video_split: Option<VideoSplit>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileInfo {
    pub path: PathBuf,
    pub size: u64,
    pub kind: String,
    pub duration_secs: Option<f64>,
    pub codec: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub bitrate_kbps: Option<u64>,
    pub is_probably_compressed: bool,
    pub bit_depth: Option<u8>,
    pub hdr: bool,
    pub audio_tracks: Vec<TrackInfo>,
    pub subtitle_tracks: Vec<TrackInfo>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Analysis {
    pub files: Vec<FileInfo>,
    pub total_bytes: u64,
    pub estimated_parts: u64,
    pub fits_single: bool,
    pub suggested_mode: Mode,
    pub ffmpeg_available: bool,
    pub ffprobe_available: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Progress {
    pub job_id: String,
    pub phase: String,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub eta_secs: Option<u64>,
    pub message: String,
    pub current_file: Option<String>,
    pub file_index: u64,
    pub file_total: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct JobResult {
    pub job_id: String,
    pub outputs: Vec<PathBuf>,
    pub total_output_bytes: u64,
    pub ssim: Option<f64>,
    pub error: Option<String>,
}
