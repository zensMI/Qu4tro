use rusqlite::{params, Connection, Result};
use serde_json::Value;
use std::path::{Path, PathBuf};

pub fn default_path() -> PathBuf {
    PathBuf::from("fit4gb.db")
}

pub fn init_db(db_path: &Path) -> Result<Connection> {
    let conn = Connection::open(db_path)?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY,
            created_at INTEGER NOT NULL,
            mode TEXT NOT NULL,
            format TEXT NOT NULL,
            preset TEXT NOT NULL,
            input_bytes INTEGER NOT NULL,
            output_bytes INTEGER NOT NULL,
            outputs_json TEXT NOT NULL,
            status TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS history (
            id TEXT PRIMARY KEY,
            completed_at INTEGER NOT NULL,
            payload TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS history_completed_idx ON history(completed_at DESC)",
        [],
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS telegram_config (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            payload TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS telegram_uploads (
            id TEXT PRIMARY KEY,
            batch TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            payload TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE INDEX IF NOT EXISTS telegram_uploads_batch_idx ON telegram_uploads(batch)",
        [],
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS job_journal (
            id TEXT PRIMARY KEY,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            status TEXT NOT NULL,
            payload TEXT NOT NULL
        )",
        [],
    )?;
    conn.execute(
        "CREATE TABLE IF NOT EXISTS probe_cache (
            path TEXT PRIMARY KEY,
            size INTEGER NOT NULL,
            mtime INTEGER NOT NULL,
            payload TEXT NOT NULL
        )",
        [],
    )?;
    Ok(conn)
}

pub fn save_journal(
    db_path: &Path,
    id: &str,
    created_at: i64,
    updated_at: i64,
    status: &str,
    payload: &str,
) -> Result<()> {
    let conn = init_db(db_path)?;
    conn.execute(
        "INSERT INTO job_journal (id, created_at, updated_at, status, payload)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at,
             status = excluded.status, payload = excluded.payload",
        params![id, created_at, updated_at, status, payload],
    )?;
    Ok(())
}

pub fn journal_set_status(db_path: &Path, id: &str, status: &str, payload: Option<&str>) -> Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let conn = init_db(db_path)?;
    match payload {
        Some(payload) => {
            conn.execute(
                "UPDATE job_journal SET status = ?1, payload = ?2, updated_at = ?3 WHERE id = ?4",
                params![status, payload, now, id],
            )?;
        }
        None => {
            conn.execute(
                "UPDATE job_journal SET status = ?1, updated_at = ?2 WHERE id = ?3",
                params![status, now, id],
            )?;
        }
    }
    Ok(())
}

pub fn journal_list(db_path: &Path) -> Result<Vec<(String, String)>> {
    let conn = init_db(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT status, payload FROM job_journal ORDER BY updated_at DESC LIMIT 50",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn journal_delete(db_path: &Path, id: &str) -> Result<()> {
    let conn = init_db(db_path)?;
    conn.execute("DELETE FROM job_journal WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn journal_clear_finished(db_path: &Path) -> Result<usize> {
    let conn = init_db(db_path)?;
    let n = conn.execute(
        "DELETE FROM job_journal WHERE status NOT IN ('running', 'interrupted')",
        [],
    )?;
    Ok(n)
}

/// A run that was still `running` when the app closed crashed.
pub fn mark_interrupted(db_path: &Path) -> Result<usize> {
    let conn = init_db(db_path)?;
    let n = conn.execute(
        "UPDATE job_journal SET status = 'interrupted' WHERE status = 'running'",
        [],
    )?;
    Ok(n)
}

pub fn probe_cache_get(db_path: &Path, path: &str) -> Result<Option<String>> {
    let conn = init_db(db_path)?;
    let mut stmt = conn.prepare("SELECT payload FROM probe_cache WHERE path = ?1")?;
    let mut rows = stmt.query(params![path])?;
    match rows.next()? {
        Some(row) => Ok(Some(row.get::<_, String>(0)?)),
        None => Ok(None),
    }
}

pub fn probe_cache_put(
    db_path: &Path,
    path: &str,
    size: i64,
    mtime: i64,
    payload: &str,
) -> Result<()> {
    let conn = init_db(db_path)?;
    conn.execute(
        "INSERT INTO probe_cache (path, size, mtime, payload) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(path) DO UPDATE SET size = excluded.size,
             mtime = excluded.mtime, payload = excluded.payload",
        params![path, size, mtime, payload],
    )?;
    Ok(())
}

pub fn probe_cache_clear(db_path: &Path) -> Result<usize> {
    let conn = init_db(db_path)?;
    let n = conn.execute("DELETE FROM probe_cache", [])?;
    Ok(n)
}

pub fn probe_cache_count(db_path: &Path) -> Result<u64> {
    let conn = init_db(db_path)?;
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM probe_cache", [], |row| row.get(0))?;
    Ok(n as u64)
}

pub fn save_telegram_config(db_path: &Path, payload: &str) -> Result<()> {
    let conn = init_db(db_path)?;
    conn.execute(
        "INSERT INTO telegram_config (id, payload) VALUES (1, ?1)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![payload],
    )?;
    Ok(())
}

pub fn load_telegram_config(db_path: &Path) -> Result<Option<String>> {
    let conn = init_db(db_path)?;
    let mut stmt = conn.prepare("SELECT payload FROM telegram_config WHERE id = 1")?;
    let mut rows = stmt.query([])?;
    match rows.next()? {
        Some(row) => Ok(Some(row.get::<_, String>(0)?)),
        None => Ok(None),
    }
}

pub fn save_telegram_upload(db_path: &Path, batch: &str, created_at: i64, payload: &Value) -> Result<()> {
    let id = payload
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let conn = init_db(db_path)?;
    conn.execute(
        "INSERT INTO telegram_uploads (id, batch, created_at, payload) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![id, batch, created_at, payload.to_string()],
    )?;
    Ok(())
}

pub fn load_telegram_uploads(db_path: &Path) -> Result<Vec<Value>> {
    let conn = init_db(db_path)?;
    let mut stmt = conn.prepare(
        "SELECT payload FROM telegram_uploads ORDER BY created_at DESC LIMIT 100",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for row in rows {
        if let Ok(value) = serde_json::from_str::<Value>(&row?) {
            out.push(value);
        }
    }
    Ok(out)
}

pub fn clear_telegram_uploads(db_path: &Path) -> Result<()> {
    let conn = init_db(db_path)?;
    conn.execute("DELETE FROM telegram_uploads", [])?;
    Ok(())
}

pub fn save_history(db_path: &Path, entry: &Value) -> Result<()> {
    let id = entry
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let completed_at = entry.get("completedAt").and_then(|v| v.as_i64()).unwrap_or(0);
    let payload = entry.to_string();
    let conn = init_db(db_path)?;
    conn.execute(
        "INSERT INTO history (id, completed_at, payload) VALUES (?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET completed_at = excluded.completed_at, payload = excluded.payload",
        params![id, completed_at, payload],
    )?;
    Ok(())
}

pub fn load_history(db_path: &Path) -> Result<Vec<Value>> {
    let conn = init_db(db_path)?;
    let mut stmt =
        conn.prepare("SELECT payload FROM history ORDER BY completed_at DESC LIMIT 200")?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for row in rows {
        if let Ok(value) = serde_json::from_str::<Value>(&row?) {
            out.push(value);
        }
    }
    Ok(out)
}

pub fn prune_history(db_path: &Path, before: i64) -> Result<usize> {
    let conn = init_db(db_path)?;
    let n = conn.execute(
        "DELETE FROM history WHERE completed_at < ?1",
        params![before],
    )?;
    Ok(n)
}

pub fn clear_history(db_path: &Path) -> Result<()> {
    let conn = init_db(db_path)?;
    conn.execute("DELETE FROM history", [])?;
    Ok(())
}

pub fn import_history(db_path: &Path, entries: &[Value]) -> Result<usize> {
    let mut conn = init_db(db_path)?;
    let tx = conn.transaction()?;
    let mut inserted = 0usize;
    for entry in entries {
        let Some(id) = entry.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let completed_at = entry.get("completedAt").and_then(|v| v.as_i64()).unwrap_or(0);
        tx.execute(
            "INSERT OR IGNORE INTO history (id, completed_at, payload) VALUES (?1, ?2, ?3)",
            params![id, completed_at, entry.to_string()],
        )?;
        inserted += tx.changes() as usize;
    }
    tx.commit()?;
    Ok(inserted)
}

