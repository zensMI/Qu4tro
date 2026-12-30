use crate::engine::executor::JobManager;
use crate::types::*;
use crate::{checksum, journal, perf};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub async fn analyze(inputs: Vec<PathBuf>) -> Result<Analysis, String> {
    tokio::task::spawn_blocking(move || crate::engine::planner::analyze_paths(&inputs))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn start_job(
    app: AppHandle,
    manager: State<'_, JobManager>,
    req: JobRequest,
) -> Result<String, String> {
    manager.start(app, req).await
}

#[tauri::command]
pub async fn cancel_job(
    manager: State<'_, JobManager>,
    job_id: String,
) -> Result<(), String> {
    manager.cancel(&job_id).await
}

#[tauri::command]
pub fn load_history() -> Result<Vec<Value>, String> {
    crate::db::load_history(&crate::db::default_path()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_history(app: AppHandle, entry: Value) -> Result<(), String> {
    crate::db::save_history(&crate::db::default_path(), &entry).map_err(|e| e.to_string())?;
    // Item 93: other windows reload the SQLite history.
    let _ = app.emit("history-changed", ());
    Ok(())
}

#[tauri::command]
pub fn clear_history(app: AppHandle) -> Result<(), String> {
    crate::db::clear_history(&crate::db::default_path()).map_err(|e| e.to_string())?;
    let _ = app.emit("history-changed", ());
    Ok(())
}

#[tauri::command]
pub fn prune_history(app: AppHandle, days: u32) -> Result<usize, String> {
    if days == 0 {
        return Ok(0);
    }
    let before = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
        - (days as i64) * 86_400_000;
    let removed = crate::db::prune_history(&crate::db::default_path(), before)
        .map_err(|e| e.to_string())?;
    let _ = app.emit("history-changed", ());
    Ok(removed)
}

/// Generate a thumbnail for an image file, returning the path to the thumbnail.
#[tauri::command]
pub fn generate_thumbnail(path: String, max_size: u32) -> Result<String, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let img = image::open(&src).map_err(|e| format!("Não foi possível ler a imagem: {e}"))?;
    let thumb = img.thumbnail(max_size, max_size);
    let thumb_path = src.with_extension("thumb.jpg");
    thumb.save(&thumb_path).map_err(|e| format!("Não foi possível salvar o thumbnail: {e}"))?;
    Ok(thumb_path.to_string_lossy().to_string())
}

/// Resize an image by width, height, or longest side, maintaining aspect ratio.
/// Output path defaults to <stem>_resized.<ext>.
#[tauri::command]
pub fn resize_image(
    path: String,
    width: Option<u32>,
    height: Option<u32>,
    longest_side: Option<u32>,
    output_path: Option<String>,
) -> Result<String, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let img = image::open(&src).map_err(|e| format!("Não foi possível ler a imagem: {e}"))?;
    let (orig_w, orig_h) = (img.width(), img.height());
    let (new_w, new_h) = if let Some(ls) = longest_side {
        if orig_w >= orig_h {
            let scale = ls as f64 / orig_w as f64;
            ((orig_w as f64 * scale) as u32, (orig_h as f64 * scale) as u32)
        } else {
            let scale = ls as f64 / orig_h as f64;
            ((orig_w as f64 * scale) as u32, (orig_h as f64 * scale) as u32)
        }
    } else if let (Some(w), Some(h)) = (width, height) {
        (w.max(1), h.max(1))
    } else if let Some(w) = width {
        let scale = w as f64 / orig_w as f64;
        (w, (orig_h as f64 * scale) as u32)
    } else if let Some(h) = height {
        let scale = h as f64 / orig_h as f64;
        ((orig_w as f64 * scale) as u32, h)
    } else {
        return Err("Informe width, height ou longest_side.".to_string());
    };
    let resized = img.resize_exact(new_w.max(1), new_h.max(1), image::imageops::FilterType::Lanczos3);
    let out = if let Some(op) = output_path {
        expand_home(&op)
    } else {
        let stem = src.file_stem().unwrap_or_default().to_string_lossy();
        let ext = src.extension().unwrap_or_default().to_string_lossy();
        src.with_file_name(format!("{}_resized.{}", stem, ext))
    };
    resized.save(&out).map_err(|e| format!("Não foi possível salvar: {e}"))?;
    Ok(out.to_string_lossy().to_string())
}

/// Read basic image metadata (dimensions, format, file size).
#[tauri::command]
pub fn read_image_metadata(path: String) -> Result<serde_json::Value, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let img = image::open(&src).map_err(|e| format!("Não foi possível ler a imagem: {e}"))?;
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "width": img.width(),
        "height": img.height(),
        "format": src.extension().unwrap_or_default().to_string_lossy(),
        "size_bytes": meta.len(),
        "has_alpha": img.color().has_alpha(),
    }))
}

/// Strip metadata from an image by re-saving it (removes EXIF).
#[tauri::command]
pub fn strip_image_metadata(path: String, output_path: Option<String>) -> Result<String, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let img = image::open(&src).map_err(|e| format!("Não foi possível ler a imagem: {e}"))?;
    let out = if let Some(op) = output_path {
        expand_home(&op)
    } else {
        let stem = src.file_stem().unwrap_or_default().to_string_lossy();
        let ext = src.extension().unwrap_or_default().to_string_lossy();
        src.with_file_name(format!("{}_clean.{}", stem, ext))
    };
    img.save(&out).map_err(|e| format!("Não foi possível salvar: {e}"))?;
    Ok(out.to_string_lossy().to_string())
}

/// Cache directory for previews and processed-file tracking.
fn cache_dir() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join(".cache").join("vakum")
}

/// Generate a cached preview thumbnail for a file. Returns the cached path.
#[tauri::command]
pub fn cache_preview(path: String, max_size: u32) -> Result<String, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let key = format!("{}-{}-{}", src.to_string_lossy(), meta.len(), mtime);
    let mut hash: u64 = 5381;
    for b in key.bytes() {
        hash = hash.wrapping_mul(33).wrapping_add(b as u64);
    }
    let cache = cache_dir().join("previews");
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let cached = cache.join(format!("{:x}.jpg", hash));
    if cached.exists() {
        return Ok(cached.to_string_lossy().to_string());
    }
    let img = image::open(&src).map_err(|e| format!("Não foi possível ler a imagem: {e}"))?;
    let thumb = img.thumbnail(max_size, max_size);
    thumb.save(&cached).map_err(|e| format!("Não foi possível salvar cache: {e}"))?;
    Ok(cached.to_string_lossy().to_string())
}

/// Check if a file was already processed (by path + size + mtime).
#[tauri::command]
pub fn is_file_processed(path: String) -> Result<bool, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Ok(false);
    }
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let key = format!("{}|{}|{}", src.to_string_lossy(), meta.len(), mtime);
    let cache = cache_dir();
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let db = cache.join("processed.json");
    if !db.exists() {
        return Ok(false);
    }
    let content = std::fs::read_to_string(&db).unwrap_or_default();
    Ok(content.contains(&key))
}

/// Mark a file as processed (append to processed cache).
#[tauri::command]
pub fn mark_file_processed(path: String) -> Result<(), String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err("Arquivo não encontrado.".to_string());
    }
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let key = format!("{}|{}|{}", src.to_string_lossy(), meta.len(), mtime);
    let cache = cache_dir();
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let db = cache.join("processed.json");
    let mut content = std::fs::read_to_string(&db).unwrap_or_default();
    if !content.contains(&key) {
        content.push_str(&key);
        content.push('\n');
        std::fs::write(&db, content).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Transfer a file from src to dst and verify by size.
#[tauri::command]
pub fn transfer_with_verify(src: String, dst: String) -> Result<String, String> {
    let s = expand_home(&src);
    let d = expand_home(&dst);
    if !s.exists() {
        return Err(format!("Origem não encontrada: {}", s.display()));
    }
    if let Some(parent) = d.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::copy(&s, &d).map_err(|e| format!("Falha ao copiar: {e}"))?;
    let src_meta = std::fs::metadata(&s).map_err(|e| e.to_string())?;
    let dst_meta = std::fs::metadata(&d).map_err(|e| e.to_string())?;
    if src_meta.len() != dst_meta.len() {
        let _ = std::fs::remove_file(&d);
        return Err("Verificação falhou: tamanhos diferem.".to_string());
    }
    Ok(format!("Transferido e verificado: {}", d.display()))
}

/// Extract a single frame from a video at a given timestamp (seconds).
#[tauri::command]
pub fn extract_frame(path: String, timestamp: f64, output_path: Option<String>) -> Result<String, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let out = if let Some(op) = output_path {
        expand_home(&op)
    } else {
        let stem = src.file_stem().unwrap_or_default().to_string_lossy();
        src.with_file_name(format!("{}_frame.jpg", stem))
    };
    let status = std::process::Command::new("ffmpeg")
        .args([
            "-y", "-v", "error",
            "-ss", &format!("{:.3}", timestamp),
            "-i", &src.to_string_lossy(),
            "-frames:v", "1",
            "-q:v", "2",
        ])
        .arg(&out)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|e| format!("ffmpeg não encontrado: {e}"))?;
    if !status.success() {
        return Err(format!("Não foi possível extrair frame em {:.1}s.", timestamp));
    }
    Ok(out.to_string_lossy().to_string())
}

/// Get media preview metadata (duration, dimensions, codec, size).
#[tauri::command]
pub fn media_preview(path: String) -> Result<serde_json::Value, String> {
    let src = expand_home(&path);
    if !src.exists() {
        return Err(format!("Arquivo não encontrado: {}", src.display()));
    }
    let meta = std::fs::metadata(&src).map_err(|e| e.to_string())?;
    let out = std::process::Command::new("ffprobe")
        .args([
            "-v", "error",
            "-show_entries", "format=duration,size:stream=codec_name,width,height",
            "-of", "json",
        ])
        .arg(&src)
        .output()
        .map_err(|e| format!("ffprobe não encontrado: {e}"))?;
    if !out.status.success() {
        return Ok(serde_json::json!({
            "path": src.to_string_lossy(),
            "size_bytes": meta.len(),
            "duration_secs": null,
            "width": null,
            "height": null,
            "codec": null,
        }));
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let parsed: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let duration = parsed["format"]["duration"].as_str().and_then(|s| s.parse::<f64>().ok());
    let stream = parsed["streams"].as_array().and_then(|a| a.first());
    let width = stream.and_then(|s| s["width"].as_u64()).map(|v| v as u32);
    let height = stream.and_then(|s| s["height"].as_u64()).map(|v| v as u32);
    let codec = stream.and_then(|s| s["codec_name"].as_str()).map(|s| s.to_string());
    Ok(serde_json::json!({
        "path": src.to_string_lossy(),
        "size_bytes": meta.len(),
        "duration_secs": duration,
        "width": width,
        "height": height,
        "codec": codec,
    }))
}

/// Compute economy report: input vs output sizes and savings.
#[tauri::command]
pub fn savings_report(input_bytes: u64, output_bytes: u64) -> Result<serde_json::Value, String> {
    if input_bytes == 0 {
        return Err("Tamanho de entrada inválido.".to_string());
    }
    let saved = input_bytes.saturating_sub(output_bytes);
    let pct = (saved as f64 / input_bytes as f64) * 100.0;
    Ok(serde_json::json!({
        "input_bytes": input_bytes,
        "output_bytes": output_bytes,
        "saved_bytes": saved,
        "savings_percent": (pct * 10.0).round() / 10.0,
    }))
}

/// Recommended hardware profile based on CPU/RAM/GPU detection.
#[tauri::command]
pub fn recommended_profile() -> Result<serde_json::Value, String> {
    let hw = perf::detect();
    let preset = if hw.logical_cores >= 8 && hw.ram_mb >= 16384 {
        "max"
    } else if hw.logical_cores >= 4 && hw.ram_mb >= 8192 {
        "balanced"
    } else {
        "fast"
    };
    let threads = (hw.logical_cores / 2).max(1);
    let buffer_mb = if hw.ram_mb >= 16384 { 256 } else if hw.ram_mb >= 8192 { 128 } else { 64 };
    Ok(serde_json::json!({
        "preset": preset,
        "threads": threads,
        "buffer_mb": buffer_mb,
        "cpu_model": hw.cpu_model,
        "logical_cores": hw.logical_cores,
        "ram_mb": hw.ram_mb,
        "gpus": hw.gpus,
        "hw_encoders": hw.hw_encoders,
    }))
}

/// List plugin scripts in a directory (basic plugin discovery).
#[tauri::command]
pub fn list_plugins(dir: String) -> Result<Vec<String>, String> {
    let path = expand_home(&dir);
    if !path.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        if p.is_file() {
            let name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
            if name.ends_with(".sh") || name.ends_with(".py") || name.ends_with(".js") {
                out.push(p.to_string_lossy().to_string());
            }
        }
    }
    out.sort();
    Ok(out)
}

/// Run a plugin script with input/output args.
#[tauri::command]
pub fn run_plugin(script: String, input: String, output: String) -> Result<String, String> {
    let s = expand_home(&script);
    if !s.exists() {
        return Err(format!("Plugin não encontrado: {}", s.display()));
    }
    let inp = expand_home(&input);
    let out = expand_home(&output);
    let ext = s.extension().unwrap_or_default().to_string_lossy();
    let program = match ext.as_ref() {
        "py" => "python3",
        "js" => "node",
        _ => "bash",
    };
    let status = std::process::Command::new(program)
        .arg(&s)
        .arg(&inp)
        .arg(&out)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map_err(|e| format!("Não foi possível executar o plugin: {e}"))?;
    if !status.success() {
        return Err(format!("Plugin falhou: {}", s.display()));
    }
    Ok(format!("Plugin executado: {}", out.display()))
}

/// Clear the processed-file cache.
#[tauri::command]
pub fn clear_processed_cache() -> Result<usize, String> {
    let db = cache_dir().join("processed.json");
    if !db.exists() {
        return Ok(0);
    }
    let count = std::fs::read_to_string(&db).unwrap_or_default().lines().count();
    let _ = std::fs::remove_file(&db);
    Ok(count)
}

/// Check if an output file already exists and matches the expected size.
#[tauri::command]
pub fn check_existing_output(path: String, expected_bytes: u64) -> Result<bool, String> {
    let p = expand_home(&path);
    if !p.exists() {
        return Ok(false);
    }
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    Ok(meta.len() == expected_bytes)
}

/// List output files in a directory (history of outputs by folder).
#[tauri::command]
pub fn list_output_files(dir: String) -> Result<Vec<String>, String> {
    let path = expand_home(&dir);
    if !path.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in std::fs::read_dir(&path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        if p.is_file() {
            out.push(p.to_string_lossy().to_string());
        }
    }
    out.sort();
    Ok(out)
}

/// Get basic file info: size, modified time, exists.
#[tauri::command]
pub fn file_info(path: String) -> Result<serde_json::Value, String> {
    let p = expand_home(&path);
    if !p.exists() {
        return Ok(serde_json::json!({ "exists": false }));
    }
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    Ok(serde_json::json!({
        "exists": true,
        "size": meta.len(),
        "is_file": meta.is_file(),
        "is_dir": meta.is_dir(),
        "modified": modified,
    }))
}

#[tauri::command]
pub fn import_history(app: AppHandle, entries: Vec<Value>) -> Result<usize, String> {
    let n = crate::db::import_history(&crate::db::default_path(), &entries)
        .map_err(|e| e.to_string())?;
    let _ = app.emit("history-changed", ());
    Ok(n)
}

/// Structured log lines, newest last. Invalid lines come back as `text`.
#[tauri::command]
pub fn read_logs(limit: usize) -> Result<Vec<Value>, String> {
    let text = match std::fs::read_to_string("vakum.log") {
        Ok(text) => text,
        Err(_) => return Ok(Vec::new()),
    };
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(limit.clamp(1, 5000));
    let mut out = Vec::new();
    for line in &lines[start..] {
        match serde_json::from_str::<Value>(line) {
            Ok(value) => out.push(value),
            Err(_) => out.push(serde_json::json!({ "msg": line, "level": "raw" })),
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn clear_logs() -> Result<(), String> {
    std::fs::write("vakum.log", "").map_err(|e| format!("Não foi possível limpar o log: {e}"))
}

#[derive(Serialize)]
pub struct DiskSpace {
    pub available_bytes: u64,
    pub total_bytes: u64,
}

fn expand_home(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(raw)
}

#[tauri::command]
pub fn disk_space(path: String) -> Result<DiskSpace, String> {
    let dir = expand_home(&path);
    if !dir.is_dir() {
        return Err(format!("Pasta não encontrada: {}", dir.display()));
    }
    let out = Command::new("df")
        .args(["-B1", "--output=avail,size"])
        .arg(&dir)
        .output()
        .map_err(|e| format!("Não foi possível ler o disco: {e}"))?;
    if !out.status.success() {
        return Err("Não foi possível ler o espaço do disco.".to_string());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().nth(1).ok_or("Resposta do disco vazia.")?;
    let mut parts = line.split_whitespace();
    let available = parts
        .next()
        .and_then(|v| v.parse::<u64>().ok())
        .ok_or("Espaço livre inválido.")?;
    let total = parts
        .next()
        .and_then(|v| v.parse::<u64>().ok())
        .ok_or("Tamanho do disco inválido.")?;
    Ok(DiskSpace {
        available_bytes: available,
        total_bytes: total,
    })
}

#[tauri::command]
pub fn perf_settings() -> perf::PerfSettings {
    perf::settings()
}

#[tauri::command]
pub fn perf_save_settings(settings: perf::PerfSettings) -> Result<perf::PerfSettings, String> {
    perf::save_settings(settings)
}

#[tauri::command]
pub fn hardware_info() -> perf::HardwareInfo {
    perf::detect()
}

#[tauri::command]
pub async fn run_benchmark(path: String) -> Result<perf::BenchmarkResult, String> {
    let dir = expand_home(&path);
    tokio::task::spawn_blocking(move || perf::benchmark(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn probe_cache_clear() -> Result<usize, String> {
    crate::db::probe_cache_clear(&crate::db::default_path()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn probe_cache_count() -> Result<u64, String> {
    crate::db::probe_cache_count(&crate::db::default_path()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn verify_outputs(paths: Vec<String>) -> Result<Vec<checksum::VerifyPart>, String> {
    let list: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    checksum::verify_existing(&list)
}

#[tauri::command]
pub fn journal_list() -> Result<Vec<journal::JournalEntry>, String> {
    journal::list()
}

#[tauri::command]
pub fn journal_interrupted() -> Result<Vec<journal::JournalEntry>, String> {
    journal::interrupted()
}

#[tauri::command]
pub fn journal_discard(job_id: String) -> Result<(), String> {
    journal::delete(&job_id)
}

#[tauri::command]
pub fn journal_clear() -> Result<usize, String> {
    journal::clear_finished()
}

#[tauri::command]
pub async fn resume_job(
    app: AppHandle,
    manager: State<'_, JobManager>,
    job_id: String,
) -> Result<String, String> {
    let entry = journal::get(&job_id)?
        .ok_or_else(|| "Job não encontrado no histórico de retomada.".to_string())?;
    if entry.status != "interrupted" && entry.status != "failed" {
        return Err("Este job não pode ser retomado.".to_string());
    }
    manager.resume(app, entry.request, job_id).await
}

#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    let target = expand_home(&path);
    if !target.exists() {
        return Err(format!("Caminho não encontrado: {}", target.display()));
    }
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = "xdg-open";

    Command::new(program)
        .arg(&target)
        .spawn()
        .map_err(|e| format!("Não foi possível abrir a pasta: {e}"))?;
    Ok(())
}

/// Prepare a delivery folder: copy output files into a structured folder.
#[tauri::command]
pub fn prepare_delivery_folder(paths: Vec<String>, dest: String) -> Result<String, String> {
    let dest_path = expand_home(&dest);
    std::fs::create_dir_all(&dest_path)
        .map_err(|e| format!("Não foi possível criar a pasta de entrega: {e}"))?;
    let mut copied = 0usize;
    for p in &paths {
        let src = PathBuf::from(p);
        if !src.exists() {
            continue;
        }
        let name = src.file_name().unwrap_or_default();
        let target = dest_path.join(name);
        std::fs::copy(&src, &target)
            .map_err(|e| format!("Não foi possível copiar {}: {e}", src.display()))?;
        copied += 1;
    }
    Ok(format!("{} arquivo(s) copiado(s) para {}", copied, dest_path.display()))
}

/// Generate a delivery zip: zip all output files into a single archive.
#[tauri::command]
pub fn generate_delivery_zip(paths: Vec<String>, dest: String) -> Result<String, String> {
    use std::io::Write;
    let dest_path = expand_home(&dest);
    if let Some(parent) = dest_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Não foi possível criar a pasta: {e}"))?;
    }
    let file = std::fs::File::create(&dest_path)
        .map_err(|e| format!("Não foi possível criar o arquivo: {e}"))?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for p in &paths {
        let src = PathBuf::from(p);
        if !src.exists() || !src.is_file() {
            continue;
        }
        let name = src.file_name().unwrap_or_default().to_string_lossy().to_string();
        zip.start_file(&name, options)
            .map_err(|e| format!("Erro ao iniciar arquivo no zip: {e}"))?;
        let data = std::fs::read(&src)
            .map_err(|e| format!("Erro ao ler {}: {e}", src.display()))?;
        zip.write_all(&data)
            .map_err(|e| format!("Erro ao escrever {}: {e}", src.display()))?;
    }
    zip.finish().map_err(|e| format!("Erro ao finalizar zip: {e}"))?;
    Ok(format!("Zip de entrega criado: {}", dest_path.display()))
}

/// Clear temporary files created by the app.
#[tauri::command]
pub fn clear_temp_files(dir: String) -> Result<usize, String> {
    let path = expand_home(&dir);
    let mut removed = 0usize;
    if !path.is_dir() {
        return Ok(0);
    }
    for entry in std::fs::read_dir(&path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with(".vakum-") || name_str.starts_with(".fit4gb-") {
            let p = entry.path();
            if p.is_dir() {
                let _ = std::fs::remove_dir_all(&p);
            } else {
                let _ = std::fs::remove_file(&p);
            }
            removed += 1;
        }
    }
    Ok(removed)
}


