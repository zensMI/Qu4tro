use super::{cleanup_outputs, expand_inputs, split::SplitWriter};
use crate::types::TARGET_BYTES;
use std::fs::File;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use zip::write::SimpleFileOptions;

pub fn create_zip_split(
    inputs: &[PathBuf],
    output_base: &Path,
    level: i64,
    buffer: usize,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(u64),
) -> io::Result<Vec<PathBuf>> {
    let tmp = output_base.with_extension("zip.tmp");

    let res = (|| -> io::Result<Vec<PathBuf>> {
        let files = expand_inputs(inputs);
        let mut done: u64 = 0;

        {
            let file = File::create(&tmp)?;
            let mut zip = zip::ZipWriter::new(file);
            let opts = SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated)
                .compression_level(Some(level))
                .large_file(true);

            let mut buf = vec![0u8; buffer.max(64 * 1024)];
            for (real, rel) in &files {
                if cancel.load(Ordering::SeqCst) {
                    drop(zip);
                    let _ = std::fs::remove_file(&tmp);
                    return Ok(Vec::new());
                }
                zip.start_file(rel.to_string_lossy(), opts)
                    .map_err(io::Error::other)?;
                let mut f = File::open(real)?;
                loop {
                    if cancel.load(Ordering::SeqCst) {
                        drop(zip);
                        let _ = std::fs::remove_file(&tmp);
                        return Ok(Vec::new());
                    }
                    let n = f.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    zip.write_all(&buf[..n])?;
                    done += n as u64;
                    on_progress(done);
                }
            }
            if cancel.load(Ordering::SeqCst) {
                drop(zip);
                let _ = std::fs::remove_file(&tmp);
                return Ok(Vec::new());
            }
            zip.finish().map_err(io::Error::other)?;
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
