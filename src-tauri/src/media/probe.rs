use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Serialize, Deserialize)]
pub struct Probe {
    pub format: ProbeFormat,
    pub streams: Vec<ProbeStream>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ProbeFormat {
    pub duration: Option<String>,
    pub size: Option<String>,
    pub bit_rate: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ProbeStream {
    #[serde(default)]
    pub index: u32,
    pub codec_type: String,
    pub codec_name: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub bit_rate: Option<String>,
    pub r_frame_rate: Option<String>,
    pub pix_fmt: Option<String>,
    pub color_transfer: Option<String>,
    pub color_primaries: Option<String>,
    pub color_space: Option<String>,
    pub channels: Option<u32>,
    #[serde(default)]
    pub tags: HashMap<String, String>,
}

pub fn probe(ffprobe: &Path, input: &Path) -> Result<Probe, String> {
    let out = Command::new(ffprobe)
        .args(["-v", "quiet", "-print_format", "json",
               "-show_format", "-show_streams"])
        .arg(input)
        .output()
        .map_err(|e| e.to_string())?;
    serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
}

#[derive(Serialize, Deserialize)]
struct CachedProbe {
    size: u64,
    mtime: i64,
    probe: Probe,
}

fn file_stamp(input: &Path) -> Option<(u64, i64)> {
    let meta = std::fs::metadata(input).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    Some((meta.len(), mtime))
}

/// Probe with a cache keyed by path, size and modification time.
/// A changed file always gets a fresh probe.
pub fn cached_probe(ffprobe: &Path, input: &Path) -> Result<Probe, String> {
    let db_path = crate::db::default_path();
    let (size, mtime) = match file_stamp(input) {
        Some(v) => v,
        None => return probe(ffprobe, input),
    };
    let key = input.to_string_lossy().to_string();
    if let Ok(Some(payload)) = crate::db::probe_cache_get(&db_path, &key) {
        if let Ok(cached) = serde_json::from_str::<CachedProbe>(&payload) {
            if cached.size == size && cached.mtime == mtime {
                return Ok(cached.probe);
            }
        }
    }
    let fresh = probe(ffprobe, input)?;
    if let Ok(payload) = serde_json::to_string(&CachedProbe {
        size,
        mtime,
        probe: Probe {
            format: ProbeFormat {
                duration: fresh.format.duration.clone(),
                size: fresh.format.size.clone(),
                bit_rate: fresh.format.bit_rate.clone(),
            },
            streams: fresh
                .streams
                .iter()
                .map(|s| ProbeStream {
                    index: s.index,
                    codec_type: s.codec_type.clone(),
                    codec_name: s.codec_name.clone(),
                    width: s.width,
                    height: s.height,
                    bit_rate: s.bit_rate.clone(),
                    r_frame_rate: s.r_frame_rate.clone(),
                    pix_fmt: s.pix_fmt.clone(),
                    color_transfer: s.color_transfer.clone(),
                    color_primaries: s.color_primaries.clone(),
                    color_space: s.color_space.clone(),
                    channels: s.channels,
                    tags: s.tags.clone(),
                })
                .collect(),
        },
    }) {
        let _ = crate::db::probe_cache_put(&db_path, &key, size as i64, mtime, &payload);
    }
    Ok(fresh)
}

/// Returns the presentation timestamps (seconds) of the video keyframes.
pub fn keyframe_times(ffprobe: &Path, input: &Path) -> Result<Vec<f64>, String> {
    let out = Command::new(ffprobe)
        .args([
            "-v",
            "quiet",
            "-select_streams",
            "v:0",
            "-show_entries",
            "packet=pts_time,flags",
            "-of",
            "csv=p=0",
        ])
        .arg(input)
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("FFprobe não listou os keyframes.".to_string());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut times: Vec<f64> = text
        .lines()
        .filter_map(|line| {
            let mut fields = line.split(',');
            let ts = fields.next()?.trim().parse::<f64>().ok()?;
            let flags = fields.next().unwrap_or("");
            flags.starts_with('K').then_some(ts)
        })
        .collect();
    times.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    times.dedup_by(|a, b| (*a - *b).abs() < 0.001);
    Ok(times)
}

impl Probe {
    pub fn duration_secs(&self) -> f64 {
        self.format.duration.as_deref()
            .and_then(|s| s.parse().ok()).unwrap_or(0.0)
    }

    pub fn total_bitrate_bps(&self) -> Option<u64> {
        if let Some(v) = self.format.bit_rate.as_deref().and_then(|v| v.parse::<u64>().ok()) {
            if v > 0 {
                return Some(v);
            }
        }
        let sum: u64 = self
            .streams
            .iter()
            .filter_map(|s| s.bit_rate.as_deref().and_then(|v| v.parse::<u64>().ok()))
            .sum();
        (sum > 0).then_some(sum)
    }

    pub fn video_stream(&self) -> Option<&ProbeStream> {
        self.streams.iter().find(|s| s.codec_type == "video")
    }
    pub fn audio_stream(&self) -> Option<&ProbeStream> {
        self.streams.iter().find(|s| s.codec_type == "audio")
    }
    pub fn audio_streams(&self) -> Vec<(u32, &ProbeStream)> {
        self.streams
            .iter()
            .filter(|s| s.codec_type == "audio")
            .enumerate()
            .map(|(ord, s)| (ord as u32, s))
            .collect()
    }
    pub fn subtitle_streams(&self) -> Vec<(u32, &ProbeStream)> {
        self.streams
            .iter()
            .filter(|s| s.codec_type == "subtitle")
            .enumerate()
            .map(|(ord, s)| (ord as u32, s))
            .collect()
    }

    /// Bit depth read from the pixel format, e.g. yuv420p10le -> 10.
    pub fn bit_depth(&self) -> u8 {
        self.video_stream()
            .and_then(|s| s.pix_fmt.as_deref())
            .map(bit_depth_from_pix_fmt)
            .unwrap_or(8)
    }

    pub fn is_hdr(&self) -> bool {
        self.video_stream()
            .map(|s| {
                matches!(
                    s.color_transfer.as_deref(),
                    Some("smpte2084") | Some("arib-std-b67")
                )
            })
            .unwrap_or(false)
    }

    pub fn color_tags(&self) -> Vec<(&'static str, String)> {
        let Some(s) = self.video_stream() else {
            return Vec::new();
        };
        let mut tags = Vec::new();
        if let Some(v) = &s.color_primaries {
            tags.push(("-color_primaries", v.clone()));
        }
        if let Some(v) = &s.color_transfer {
            tags.push(("-color_trc", v.clone()));
        }
        if let Some(v) = &s.color_space {
            tags.push(("-colorspace", v.clone()));
        }
        tags
    }
}

pub fn bit_depth_from_pix_fmt(pix_fmt: &str) -> u8 {
    if pix_fmt.contains("16") {
        16
    } else if pix_fmt.contains("12") {
        12
    } else if pix_fmt.contains("10") {
        10
    } else {
        8
    }
}
