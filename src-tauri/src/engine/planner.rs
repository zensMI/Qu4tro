use crate::media::probe::cached_probe;
use crate::types::*;
use rayon::prelude::*;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};

const PROBE_LIMIT: usize = 50;

pub fn analyze_paths(inputs: &[PathBuf]) -> Result<Analysis, String> {
    let mut files = Vec::new();

    for input in inputs {
        if !input.exists() {
            return Err(format!("Caminho não encontrado: {}", input.display()));
        }
        if input.is_dir() {
            for entry in walkdir::WalkDir::new(input).into_iter().filter_map(|e| e.ok()) {
                if !entry.file_type().is_file() {
                    continue;
                }
                let meta = fs::metadata(entry.path()).map_err(|e| {
                    format!("Não foi possível ler {}: {}", entry.path().display(), e)
                })?;
                files.push(describe_meta(entry.path().to_path_buf(), meta.len()));
            }
        } else if input.is_file() {
            let meta = fs::metadata(input)
                .map_err(|e| format!("Não foi possível ler {}: {}", input.display(), e))?;
            files.push(describe_meta(input.clone(), meta.len()));
        }
    }

    // Probe media files in parallel. The counter keeps the probe limit
    // deterministic even with many cores.
    let probe_count = AtomicUsize::new(0);
    files.par_iter_mut().for_each(|info| {
        if !matches!(info.kind.as_str(), "video" | "audio") {
            return;
        }
        if probe_count.fetch_add(1, Ordering::SeqCst) >= PROBE_LIMIT {
            return;
        }
        fill_probe(info);
    });

    let mut analysis = analyze_files(files);
    analysis.ffmpeg_available = tool_available("ffmpeg");
    analysis.ffprobe_available = tool_available("ffprobe");
    Ok(analysis)
}

fn describe_meta(path: PathBuf, size: u64) -> FileInfo {
    let kind = classify(&path).to_string();
    FileInfo {
        is_probably_compressed: is_probably_compressed(&path),
        path,
        size,
        kind,
        duration_secs: None,
        codec: None,
        width: None,
        height: None,
        bitrate_kbps: None,
        bit_depth: None,
        hdr: false,
        audio_tracks: Vec::new(),
        subtitle_tracks: Vec::new(),
    }
}

fn fill_probe(info: &mut FileInfo) {
    let ffprobe = crate::engine::executor::ffprobe_bin();
    let Ok(p) = cached_probe(Path::new(ffprobe), &info.path) else {
        return;
    };
    let duration = p.duration_secs();
    if duration > 0.0 {
        info.duration_secs = Some(duration);
    }
    if let Some(v) = p.video_stream() {
        info.codec = Some(v.codec_name.clone());
        info.width = v.width;
        info.height = v.height;
        info.bitrate_kbps = parse_kbps(v.bit_rate.as_deref())
            .or_else(|| parse_kbps(p.format.bit_rate.as_deref()));
        info.bit_depth = Some(p.bit_depth());
        info.hdr = p.is_hdr();
    } else if let Some(a) = p.audio_stream() {
        info.codec = Some(a.codec_name.clone());
        info.bitrate_kbps = parse_kbps(a.bit_rate.as_deref())
            .or_else(|| parse_kbps(p.format.bit_rate.as_deref()));
    }
    info.audio_tracks = p
        .audio_streams()
        .iter()
        .map(|(ord, s)| track_info(s, *ord, true))
        .collect();
    info.subtitle_tracks = p
        .subtitle_streams()
        .iter()
        .map(|(ord, s)| track_info(s, *ord, false))
        .collect();
}

fn track_info(s: &crate::media::probe::ProbeStream, ord: u32, with_channels: bool) -> TrackInfo {
    TrackInfo {
        index: s.index,
        ord,
        codec: s.codec_name.clone(),
        language: s.tags.get("language").cloned(),
        title: s.tags.get("title").cloned(),
        channels: if with_channels { s.channels } else { None },
    }
}

fn parse_kbps(raw: Option<&str>) -> Option<u64> {
    let bps = raw?.parse::<u64>().ok()?;
    (bps > 0).then_some(bps / 1000)
}

fn classify(p: &Path) -> &'static str {
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "mkv" | "avi" | "mov" | "webm" | "m4v" | "ts" | "mts" | "prores" => "video",
        "mp3" | "wav" | "aac" | "ogg" | "flac" | "opus" | "m4a" | "aiff" | "alac" => "audio",
        "jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "tiff" | "heic" => "image",
        "zip" | "7z" | "rar" | "tar" | "gz" | "zst" | "xz" | "bz2" | "iso" | "dmg" => "archive",
        _ => "file",
    }
}

fn is_probably_compressed(p: &Path) -> bool {
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    matches!(
        ext.as_str(),
        "zip"
            | "7z"
            | "rar"
            | "gz"
            | "zst"
            | "xz"
            | "bz2"
            | "iso"
            | "dmg"
            | "mp4"
            | "mkv"
            | "mov"
            | "webm"
            | "m4v"
            | "mp3"
            | "aac"
            | "m4a"
            | "opus"
            | "ogg"
            | "jpg"
            | "jpeg"
            | "png"
            | "webp"
            | "heic"
    )
}

fn tool_available(bin: &str) -> bool {
    Command::new(bin)
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn analyze_files(files: Vec<FileInfo>) -> Analysis {
    let total: u64 = files.iter().map(|f| f.size).sum();
    let parts = total.div_ceil(TARGET_BYTES).max(1);
    let single_video = files.len() == 1 && files[0].kind == "video";

    Analysis {
        fits_single: total <= TARGET_BYTES,
        estimated_parts: parts,
        suggested_mode: if single_video && total > TARGET_BYTES {
            Mode::Fit
        } else {
            Mode::Split
        },
        files,
        total_bytes: total,
        ffmpeg_available: false,
        ffprobe_available: false,
    }
}
