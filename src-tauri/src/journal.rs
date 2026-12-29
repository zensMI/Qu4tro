use crate::db;
use crate::types::JobRequest;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalEntry {
    pub id: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub status: String,
    pub output_name: String,
    pub mode: String,
    pub format: String,
    pub inputs: Vec<String>,
    pub output_dir: String,
    #[serde(default)]
    pub outputs: Vec<String>,
    #[serde(default)]
    pub error: Option<String>,
    pub request: JobRequest,
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn save(entry: &JournalEntry) -> Result<(), String> {
    let payload = serde_json::to_string(entry).map_err(|e| e.to_string())?;
    db::save_journal(
        &db::default_path(),
        &entry.id,
        entry.created_at,
        entry.updated_at,
        &entry.status,
        &payload,
    )
    .map_err(|e| e.to_string())
}

pub fn start(id: &str, req: &JobRequest) -> Result<(), String> {
    let entry = JournalEntry {
        id: id.to_string(),
        created_at: now(),
        updated_at: now(),
        status: "running".to_string(),
        output_name: req.output_name.clone(),
        mode: format!("{:?}", req.mode).to_lowercase(),
        format: format!("{:?}", req.format).to_lowercase(),
        inputs: req.inputs.iter().map(|p| p.display().to_string()).collect(),
        output_dir: req.output_dir.display().to_string(),
        outputs: Vec::new(),
        error: None,
        request: req.clone(),
    };
    save(&entry)
}

pub fn finish(id: &str, status: &str, outputs: &[String], error: Option<String>) {
    let Ok(Some(mut entry)) = get(id) else {
        return;
    };
    entry.status = status.to_string();
    entry.updated_at = now();
    entry.outputs = outputs.to_vec();
    entry.error = error.filter(|e| !e.is_empty());
    let _ = save(&entry);
}

pub fn get(id: &str) -> Result<Option<JournalEntry>, String> {
    let rows = db::journal_list(&db::default_path()).map_err(|e| e.to_string())?;
    for (_, payload) in rows {
        if let Ok(entry) = serde_json::from_str::<JournalEntry>(&payload) {
            if entry.id == id {
                return Ok(Some(entry));
            }
        }
    }
    Ok(None)
}

pub fn list() -> Result<Vec<JournalEntry>, String> {
    let rows = db::journal_list(&db::default_path()).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for (status, payload) in rows {
        if let Ok(mut entry) = serde_json::from_str::<JournalEntry>(&payload) {
            entry.status = status;
            out.push(entry);
        }
    }
    Ok(out)
}

pub fn interrupted() -> Result<Vec<JournalEntry>, String> {
    Ok(list()?
        .into_iter()
        .filter(|e| e.status == "interrupted")
        .collect())
}

pub fn delete(id: &str) -> Result<(), String> {
    db::journal_delete(&db::default_path(), id).map_err(|e| e.to_string())
}

pub fn clear_finished() -> Result<usize, String> {
    db::journal_clear_finished(&db::default_path()).map_err(|e| e.to_string())
}

/// Called at startup: every job left as `running` did not finish.
pub fn mark_interrupted() -> usize {
    db::mark_interrupted(&db::default_path()).unwrap_or(0)
}

/// Outputs already written by an interrupted job, so a resume can skip them.
pub fn existing_outputs(entry: &JournalEntry) -> Vec<String> {
    entry
        .outputs
        .iter()
        .filter(|p| Path::new(p).is_file())
        .cloned()
        .collect()
}
