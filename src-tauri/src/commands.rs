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
    let text = match std::fs::read_to_string("fit4gb.log") {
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
    std::fs::write("fit4gb.log", "").map_err(|e| format!("Não foi possível limpar o log: {e}"))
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

