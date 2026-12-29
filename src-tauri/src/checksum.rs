use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PartChecksum {
    pub name: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub app: String,
    pub version: String,
    pub job_id: String,
    pub output_name: String,
    pub created_at: u64,
    pub total_bytes: u64,
    pub parts: Vec<PartChecksum>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VerifyPart {
    pub name: String,
    pub expected: String,
    pub actual: String,
    pub ok: bool,
}

fn buffer_len() -> usize {
    crate::perf::buffer_bytes().clamp(64 * 1024, 8 * 1024 * 1024)
}

pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; buffer_len()];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn hashed_part(path: &Path) -> io::Result<PartChecksum> {
    let size = std::fs::metadata(path)?.len();
    let sha256 = sha256_file(path)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(PartChecksum { name, size, sha256 })
}

/// Hashes all parts in parallel and returns them in the input order.
pub fn hash_parts(paths: &[PathBuf]) -> io::Result<Vec<PartChecksum>> {
    paths.par_iter().map(|p| hashed_part(p)).collect()
}

/// `backup.zip.001` -> `backup.zip.manifest.json`.
pub fn manifest_path(first: &Path) -> PathBuf {
    let name = first
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "saida".to_string());
    let base = match name.rsplit_once('.') {
        Some((stem, ext)) if ext.len() == 3 && ext.chars().all(|c| c.is_ascii_digit()) => {
            stem.to_string()
        }
        _ => name,
    };
    let dir = first.parent().unwrap_or(Path::new("."));
    dir.join(format!("{base}.manifest.json"))
}

pub fn write_manifest(
    outputs: &[PathBuf],
    job_id: &str,
    output_name: &str,
) -> Result<Manifest, String> {
    if outputs.is_empty() {
        return Err("Nenhuma saída para somar checksums.".to_string());
    }
    let parts = hash_parts(outputs).map_err(|e| format!("Falha ao calcular SHA-256: {e}"))?;
    let total_bytes = parts.iter().map(|p| p.size).sum();
    let created_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let manifest = Manifest {
        app: "fit4gb".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        job_id: job_id.to_string(),
        output_name: output_name.to_string(),
        created_at,
        total_bytes,
        parts,
    };
    let text = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    let path = manifest_path(&outputs[0]);
    std::fs::write(&path, text)
        .map_err(|e| format!("Não foi possível gravar {}: {e}", path.display()))?;
    Ok(manifest)
}

/// Reads the parts again and compares them with the manifest just written.
pub fn verify_written(outputs: &[PathBuf], manifest: &Manifest) -> Result<(), String> {
    let again = hash_parts(outputs).map_err(|e| format!("Falha ao reler as partes: {e}"))?;
    for (index, expected) in manifest.parts.iter().enumerate() {
        let Some(actual) = again.get(index) else {
            return Err(format!("Parte ausente na releitura: {}", expected.name));
        };
        if actual.sha256 != expected.sha256 || actual.size != expected.size {
            return Err(format!(
                "A parte {} não confere na releitura. O arquivo pode estar corrompido.",
                expected.name
            ));
        }
    }
    Ok(())
}

/// Checks the outputs against the manifest saved next to them.
pub fn verify_existing(paths: &[PathBuf]) -> Result<Vec<VerifyPart>, String> {
    if paths.is_empty() {
        return Err("Informe pelo menos uma parte.".to_string());
    }
    let manifest_file = manifest_path(&paths[0]);
    let text = std::fs::read_to_string(&manifest_file).map_err(|_| {
        format!(
            "Manifesto não encontrado em {}. Gere os checksums ao concluir um job.",
            manifest_file.display()
        )
    })?;
    let manifest: Manifest =
        serde_json::from_str(&text).map_err(|e| format!("Manifesto inválido: {e}"))?;

    let mut out = Vec::new();
    for part in &manifest.parts {
        let path = paths
            .iter()
            .find(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()) == Some(part.name.clone()));
        let actual = match path {
            Some(p) => sha256_file(p).unwrap_or_else(|e| format!("erro: {e}")),
            None => "arquivo não encontrado".to_string(),
        };
        out.push(VerifyPart {
            name: part.name.clone(),
            expected: part.sha256.clone(),
            ok: actual == part.sha256,
            actual,
        });
    }
    Ok(out)
}
