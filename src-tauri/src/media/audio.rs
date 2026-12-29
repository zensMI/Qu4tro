use crate::types::TARGET_BYTES;

pub fn plan_audio_bitrate(duration_secs: f64) -> u64 {
    let bitrate_kbps = (TARGET_BYTES as f64 * 8.0 / duration_secs / 1000.0 * 0.98) as u64;
    bitrate_kbps.min(320).max(64)
}

pub fn needs_reencode(original_bitrate_kbps: Option<u64>, planned: u64) -> bool {
    match original_bitrate_kbps {
        Some(orig) => planned < orig,
        None => true,
    }
}