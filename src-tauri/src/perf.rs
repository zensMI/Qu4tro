use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{OnceLock, RwLock};
use std::time::Instant;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PerfSettings {
    /// Buffer size used by copy loops, in MiB.
    pub buffer_mb: u32,
    /// Threads for FFmpeg. 0 means all available cores.
    pub cpu_threads: u32,
    /// Process priority for FFmpeg. 0 disables `nice`.
    pub nice_level: i32,
    /// Use a hardware encoder when one is available.
    pub gpu: bool,
    /// Extra attempts for transient failures.
    pub retries: u32,
    /// Write SHA-256 checksums and a manifest after each job.
    pub checksums: bool,
}

const DEFAULT_SETTINGS: PerfSettings = PerfSettings {
    buffer_mb: 8,
    cpu_threads: 0,
    nice_level: 0,
    gpu: false,
    retries: 2,
    checksums: true,
};

static SETTINGS: RwLock<PerfSettings> = RwLock::new(DEFAULT_SETTINGS);

pub fn settings_path() -> PathBuf {
    PathBuf::from("fit4gb.perf.json")
}

pub fn settings() -> PerfSettings {
    *SETTINGS.read().unwrap()
}

pub fn load_settings() {
    let Ok(text) = std::fs::read_to_string(settings_path()) else {
        return;
    };
    if let Ok(value) = serde_json::from_str::<PerfSettings>(&text) {
        let clean = sanitize(value);
        *SETTINGS.write().unwrap() = clean;
    }
}

pub fn save_settings(value: PerfSettings) -> Result<PerfSettings, String> {
    let clean = sanitize(value);
    let text = serde_json::to_string_pretty(&clean).map_err(|e| e.to_string())?;
    std::fs::write(settings_path(), text)
        .map_err(|e| format!("Não foi possível gravar fit4gb.perf.json: {e}"))?;
    *SETTINGS.write().unwrap() = clean;
    Ok(clean)
}

fn sanitize(mut v: PerfSettings) -> PerfSettings {
    v.buffer_mb = v.buffer_mb.clamp(1, 64);
    let max_threads = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(1);
    v.cpu_threads = if v.cpu_threads == 0 {
        0
    } else {
        v.cpu_threads.clamp(1, max_threads)
    };
    v.nice_level = v.nice_level.clamp(0, 19);
    v.retries = v.retries.min(5);
    v
}

pub fn buffer_bytes() -> usize {
    (settings().buffer_mb.clamp(1, 64) as usize) * 1024 * 1024
}

/// FFmpeg thread arguments for the current settings. Empty when all cores are used.
pub fn thread_args() -> Vec<String> {
    let s = settings();
    if s.cpu_threads == 0 {
        Vec::new()
    } else {
        vec!["-threads".to_string(), s.cpu_threads.to_string()]
    }
}

/// Builds a command for an external tool, applying the process priority.
pub fn command(bin: &str) -> Command {
    let nice = settings().nice_level;
    if nice > 0 {
        let mut cmd = Command::new("nice");
        cmd.arg("-n").arg(nice.to_string()).arg(bin);
        return cmd;
    }
    Command::new(bin)
}

#[derive(Debug, Clone, Serialize)]
pub struct HardwareInfo {
    pub cpu_model: String,
    pub physical_cores: u32,
    pub logical_cores: u32,
    pub ram_mb: u64,
    pub gpus: Vec<String>,
    pub hw_encoders: Vec<String>,
    pub ffmpeg_available: bool,
    pub suggested_preset: String,
    pub suggested_threads: u32,
    pub suggested_buffer_mb: u32,
}

fn read_first_line(path: &str, prefix: &str) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix(prefix) {
            return Some(rest.trim().to_string());
        }
    }
    None
}

fn cpu_model() -> String {
    read_first_line("/proc/cpuinfo", "model name")
        .map(|v| v.split(" @ ").next().unwrap_or(&v).trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "CPU desconhecida".to_string())
}

fn physical_cores() -> u32 {
    let Ok(text) = std::fs::read_to_string("/proc/cpuinfo") else {
        return 0;
    };
    let mut pairs: Vec<(String, u32)> = Vec::new();
    let mut phys = String::new();
    let mut cores = 0u32;
    for line in text.lines().chain(std::iter::once("")) {
        if line.is_empty() {
            if cores > 0 && !pairs.iter().any(|(p, _)| *p == phys) {
                pairs.push((phys.clone(), cores));
            }
            phys.clear();
            cores = 0;
            continue;
        }
        if let Some(v) = line.strip_prefix("physical id") {
            if let Some(value) = v.split(':').nth(1) {
                phys = value.trim().to_string();
            }
        } else if let Some(v) = line.strip_prefix("cpu cores") {
            if let Some(value) = v.split(':').nth(1) {
                cores = value.trim().parse().unwrap_or(0);
            }
        }
    }
    pairs.iter().map(|(_, c)| *c).sum()
}

fn ram_mb() -> u64 {
    let Some(raw) = read_first_line("/proc/meminfo", "MemTotal:") else {
        return 0;
    };
    let kb: u64 = raw
        .split_whitespace()
        .next()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    kb / 1024
}

fn gpus() -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let Ok(entries) = std::fs::read_dir("/sys/class/drm") else {
        return out;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with("card") || name.contains('-') {
            continue;
        }
        if let Some(driver) = read_first_line(
            &entry.path().join("device/uevent").to_string_lossy(),
            "DRIVER=",
        ) {
            if !out.contains(&driver) {
                out.push(driver);
            }
        }
    }
    out
}

fn encoder_list() -> &'static str {
    static LIST: OnceLock<String> = OnceLock::new();
    LIST.get_or_init(|| {
        let out = Command::new(crate::engine::executor::ffmpeg_bin())
            .args(["-hide_banner", "-encoders"])
            .stderr(Stdio::null())
            .output();
        match out {
            Ok(out) => String::from_utf8_lossy(&out.stdout).into_owned(),
            Err(_) => String::new(),
        }
    })
}

const HW_ENCODERS: [&str; 6] = [
    "h264_nvenc",
    "hevc_nvenc",
    "av1_nvenc",
    "h264_qsv",
    "hevc_qsv",
    "h264_vaapi",
];

pub fn hw_encoders() -> Vec<String> {
    let list = encoder_list();
    HW_ENCODERS
        .iter()
        .filter(|name| list.contains(*name))
        .map(|name| name.to_string())
        .collect()
}

/// Hardware encoder for a software family: h264, h265 or av1.
pub fn gpu_encoder(family: &str) -> Option<&'static str> {
    let list = encoder_list();
    let candidates: &[&'static str] = match family {
        "h265" => &["hevc_nvenc", "hevc_qsv"],
        "av1" => &["av1_nvenc"],
        _ => &["h264_nvenc", "h264_qsv"],
    };
    candidates.iter().copied().find(|name| list.contains(name))
}

pub fn detect() -> HardwareInfo {
    let logical = std::thread::available_parallelism()
        .map(|n| n.get() as u32)
        .unwrap_or(1);
    let physical = physical_cores();
    let ram = ram_mb();
    let cores = if physical > 0 { physical } else { logical.max(1) };
    let suggested_preset = if logical >= 12 && ram >= 8_000 {
        "max"
    } else if logical >= 6 {
        "balanced"
    } else {
        "fast"
    };
    let suggested_threads = if logical >= 8 { logical - 2 } else { logical };
    let suggested_buffer_mb = if ram >= 16_000 { 16 } else { 8 };
    HardwareInfo {
        cpu_model: cpu_model(),
        physical_cores: cores,
        logical_cores: logical,
        ram_mb: ram,
        gpus: gpus(),
        hw_encoders: hw_encoders(),
        ffmpeg_available: tool_ok(crate::engine::executor::ffmpeg_bin()),
        suggested_preset: suggested_preset.to_string(),
        suggested_threads,
        suggested_buffer_mb,
    }
}

fn tool_ok(bin: &str) -> bool {
    Command::new(bin)
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[derive(Debug, Clone, Serialize)]
pub struct BenchmarkResult {
    pub disk_write_mbps: f64,
    pub disk_read_mbps: f64,
    pub ffmpeg_fps: Option<f64>,
    pub score: u32,
    pub suggestion: String,
}

/// Measures disk throughput in the output folder and FFmpeg encode speed.
pub fn benchmark(dir: &Path) -> Result<BenchmarkResult, String> {
    if !dir.is_dir() {
        return Err(format!("Pasta não encontrada: {}", dir.display()));
    }
    let size = 256usize * 1024 * 1024;
    let tmp = dir.join(format!(".fit4gb-bench-{}.tmp", uuid::Uuid::new_v4()));
    let block = vec![0xA5u8; 1024 * 1024];

    let mut file = std::fs::File::create(&tmp)
        .map_err(|e| format!("Não foi possível criar o arquivo de teste: {e}"))?;
    let started = Instant::now();
    let write_result = (|| -> std::io::Result<()> {
        use std::io::Write;
        for _ in 0..(size / block.len()) {
            file.write_all(&block)?;
        }
        file.sync_all()?;
        Ok(())
    })();
    drop(file);
    if let Err(e) = write_result {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("Falha ao escrever o arquivo de teste: {e}"));
    }
    let write_secs = started.elapsed().as_secs_f64().max(0.001);

    let started = Instant::now();
    let read_result = std::fs::read(&tmp);
    let read_secs = started.elapsed().as_secs_f64().max(0.001);
    let _ = std::fs::remove_file(&tmp);
    read_result.map_err(|e| format!("Falha ao ler o arquivo de teste: {e}"))?;

    let mb = size as f64 / 1e6;
    let write_mbps = mb / write_secs;
    let read_mbps = mb / read_secs;

    let started = Instant::now();
    let encoded = Command::new(crate::engine::executor::ffmpeg_bin())
        .args([
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "nullsrc=s=1280x720:r=30:d=3",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-f",
            "null",
            "-",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    let ffmpeg_fps = if encoded {
        let secs = started.elapsed().as_secs_f64().max(0.001);
        Some(90.0 / secs)
    } else {
        None
    };

    let mut score = 0u32;
    score += (write_mbps / 50.0).min(1.0).mul_add(35.0, 0.0) as u32;
    score += (read_mbps / 100.0).min(1.0).mul_add(20.0, 0.0) as u32;
    if let Some(fps) = ffmpeg_fps {
        score += (fps / 300.0).min(1.0).mul_add(45.0, 0.0) as u32;
    }
    let score = score.min(100);

    let suggestion = if score >= 75 {
        "Preset Máximo. O hardware aguenta compressão mais lenta.".to_string()
    } else if score >= 45 {
        "Preset Equilibrado. Bom meio termo entre tempo e tamanho.".to_string()
    } else {
        "Preset Rápido. O hardware é limitado para compressão pesada.".to_string()
    };

    Ok(BenchmarkResult {
        disk_write_mbps: write_mbps,
        disk_read_mbps: read_mbps,
        ffmpeg_fps,
        score,
        suggestion,
    })
}

/// Loads FFmpeg pages into the OS cache before the first job.
pub fn prewarm() {
    std::thread::spawn(|| {
        for bin in [
            crate::engine::executor::ffmpeg_bin(),
            crate::engine::executor::ffprobe_bin(),
        ] {
            let _ = Command::new(bin)
                .arg("-version")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        let _ = Command::new(crate::engine::executor::ffmpeg_bin())
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "nullsrc=s=64x64:r=5:d=1",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-f",
                "null",
                "-",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    });
}
