use crate::types::{Preset, TARGET_BYTES};

#[derive(Debug, Clone)]
pub struct VideoPlan {
    pub video_bitrate_kbps: u64,
    pub audio_bitrate_kbps: u64,
    pub scale_height: Option<u32>,
    pub codec: &'static str,
    pub two_pass: bool,
    pub needs_reencode: bool,
}

pub fn plan_video(
    duration_secs: f64,
    original_video_bitrate_kbps: Option<u64>,
    original_height: u32,
    preset: &Preset,
) -> VideoPlan {
    let audio_kbps: u64 = if duration_secs > 4.0 * 3600.0 { 96 } else { 128 };

    let audio_bytes = (duration_secs * audio_kbps as f64 * 1000.0 / 8.0) as u64;
    let container_margin = 8_000_000u64;
    let video_budget = TARGET_BYTES
        .saturating_sub(audio_bytes)
        .saturating_sub(container_margin);

    let computed_kbps =
        ((video_budget as f64 * 8.0 / duration_secs) / 1000.0 * 0.98) as u64;
    let cap_kbps = original_video_bitrate_kbps
        .map(|orig| ((orig as f64) * 1.05) as u64)
        .unwrap_or(100_000);
    let video_kbps = computed_kbps.min(cap_kbps).max(200);

    let needs_reencode = match original_video_bitrate_kbps {
        Some(orig) => video_kbps < orig,
        None => true,
    };

    let scale_height = if video_kbps < 1200 && original_height > 480 {
        Some(480)
    } else if video_kbps < 2500 && original_height > 720 {
        Some(720)
    } else if video_kbps < 5000 && original_height > 1080 {
        Some(1080)
    } else {
        None
    };

    let (codec, two_pass) = match preset {
        Preset::Fast => ("libx264", false),
        Preset::Balanced => ("libx265", true),
        Preset::Max => ("libsvtav1", true),
    };

    VideoPlan {
        video_bitrate_kbps: video_kbps,
        audio_bitrate_kbps: audio_kbps,
        scale_height,
        codec,
        two_pass,
        needs_reencode,
    }
}