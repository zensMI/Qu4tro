use super::{cleanup_outputs, split::SplitWriter, ProgressReader};
use crate::types::TARGET_BYTES;
use sevenz_rust2::{ArchiveEntry, ArchiveWriter};
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub fn create_sevenz_split(
    inputs: &[PathBuf],
    output_base: &Path,
    _level: i32,
    buffer: usize,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(u64),
) -> io::Result<Vec<PathBuf>> {
    let tmp = output_base.with_extension("7z.tmp");

    let res = (|| -> io::Result<Vec<PathBuf>> {
        let files = super::expand_inputs(inputs);
        let mut done: u64 = 0;

        {
            let mut sz =
                ArchiveWriter::create(&tmp).map_err(|e| io::Error::other(e.to_string()))?;

            for (real, rel) in &files {
                if cancel.load(Ordering::SeqCst) {
                    drop(sz);
                    let _ = std::fs::remove_file(&tmp);
                    return Ok(Vec::new());
                }
                let entry = ArchiveEntry::from_path(real, rel.to_string_lossy().into_owned());
                let file = File::open(real)?;
                let mut reader =
                    ProgressReader::new(file, cancel.clone(), &mut done, &mut on_progress);
                if let Err(e) = sz.push_archive_entry(entry, Some(&mut reader)) {
                    drop(sz);
                    if cancel.load(Ordering::SeqCst) {
                        let _ = std::fs::remove_file(&tmp);
                        return Ok(Vec::new());
                    }
                    return Err(io::Error::other(e.to_string()));
                }
            }

            if cancel.load(Ordering::SeqCst) {
                drop(sz);
                let _ = std::fs::remove_file(&tmp);
                return Ok(Vec::new());
            }
            sz.finish().map_err(|e| io::Error::other(e.to_string()))?;
        }

        let mut src = File::open(&tmp)?;
        let mut writer = SplitWriter::new(output_base.to_path_buf(), TARGET_BYTES)?;
        let mut buf = vec![0u8; buffer.max(64 * 1024)];
        loop {
            if cancel.load(Ordering::SeqCst) {
                drop(src);
                drop(writer);
                cleanup_outputs(output_base);
                let _ = std::fs::remove_file(&tmp);
                return Ok(Vec::new());
            }
            let n = src.read(&mut buf)?;
            if n == 0 {
                break;
            }
            writer.write_all(&buf[..n])?;
        }
        drop(src);
        std::fs::remove_file(&tmp)?;
        writer.finish()
    })();

    if res.is_err() {
        let _ = std::fs::remove_file(&tmp);
        cleanup_outputs(output_base);
    }
    res
}
