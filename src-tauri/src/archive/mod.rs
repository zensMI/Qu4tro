pub mod sevenz;
pub mod split;
pub mod tar_zst;
pub mod zip;

use rayon::prelude::*;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use walkdir::WalkDir;

/// Expands folders into files. Each input is walked in parallel with Rayon;
/// the result keeps the input order.
pub fn expand_inputs(inputs: &[PathBuf]) -> Vec<(PathBuf, PathBuf)> {
    let per_input: Vec<Vec<(PathBuf, PathBuf)>> = inputs
        .par_iter()
        .map(|input| {
            let mut out = Vec::new();
            if input.is_dir() {
                let parent = input.parent().unwrap_or(Path::new(""));
                for entry in WalkDir::new(input).into_iter().filter_map(|e| e.ok()) {
                    if entry.file_type().is_file() {
                        let rel = entry
                            .path()
                            .strip_prefix(parent)
                            .unwrap_or(entry.path())
                            .to_path_buf();
                        out.push((entry.path().to_path_buf(), rel));
                    }
                }
            } else if input.is_file() {
                if let Some(name) = input.file_name() {
                    out.push((input.clone(), PathBuf::from(name)));
                }
            }
            out
        })
        .collect();
    per_input.into_iter().flatten().collect()
}

/// Reads from a file and reports progress. Fails with `Interrupted` when the
/// cancel flag is set, so compressors stop in the middle of a large file.
pub struct ProgressReader<'a, R> {
    inner: R,
    cancel: Arc<AtomicBool>,
    done: &'a mut u64,
    on_progress: &'a mut dyn FnMut(u64),
}

impl<'a, R> ProgressReader<'a, R> {
    pub fn new(
        inner: R,
        cancel: Arc<AtomicBool>,
        done: &'a mut u64,
        on_progress: &'a mut dyn FnMut(u64),
    ) -> Self {
        Self {
            inner,
            cancel,
            done,
            on_progress,
        }
    }
}

impl<R: Read> Read for ProgressReader<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.cancel.load(Ordering::SeqCst) {
            // Not Interrupted: std::io::copy retries that kind forever.
            return Err(io::Error::other("cancelado"));
        }
        let n = self.inner.read(buf)?;
        if n > 0 {
            *self.done += n as u64;
            (self.on_progress)(*self.done);
        }
        Ok(n)
    }
}

/// Removes the final output and every part/temp file that starts with its name.
pub fn cleanup_outputs(output_base: &Path) {
    let dir = output_base.parent().unwrap_or(Path::new("."));
    let Some(base_name) = output_base.file_name().map(|s| s.to_string_lossy().into_owned()) else {
        return;
    };
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let is_output = name == base_name
                || (name.starts_with(&base_name)
                    && name[base_name.len()..].starts_with('.'));
            if is_output {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}
