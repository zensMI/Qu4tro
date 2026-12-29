use super::{cleanup_outputs, expand_inputs, split::SplitWriter, ProgressReader};
use crate::types::TARGET_BYTES;
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub fn create_tar_zst_split(
    inputs: &[PathBuf],
    output_base: &Path,
    level: i32,
    _buffer: usize,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(u64),
) -> io::Result<Vec<PathBuf>> {
    let res = (|| -> io::Result<Vec<PathBuf>> {
        let files = expand_inputs(inputs);
        let split = SplitWriter::new(output_base.to_path_buf(), TARGET_BYTES)?;
        let encoder = zstd::Encoder::new(split, level)?;
        let mut tar = tar::Builder::new(encoder);
        let mut done: u64 = 0;

        for (real, rel) in &files {
            if cancel.load(Ordering::SeqCst) {
                drop(tar);
                cleanup_outputs(output_base);
                return Ok(Vec::new());
            }
            let f = File::open(real)?;
            let meta = f.metadata()?;
            let mut header = tar::Header::new_gnu();
            header.set_size(meta.len());
            header.set_mode(0o644);
            header.set_cksum();
            let mut reader = ProgressReader::new(f, cancel.clone(), &mut done, &mut on_progress);
            if let Err(e) = tar.append_data(&mut header, rel, &mut reader) {
                if cancel.load(Ordering::SeqCst) {
                    drop(tar);
                    cleanup_outputs(output_base);
                    return Ok(Vec::new());
                }
                return Err(e);
            }
        }

        if cancel.load(Ordering::SeqCst) {
            drop(tar);
            cleanup_outputs(output_base);
            return Ok(Vec::new());
        }

        let encoder = tar.into_inner()?;
        let split = encoder.finish()?;
        split.finish()
    })();

    if res.is_err() {
        cleanup_outputs(output_base);
    }
    res
}
