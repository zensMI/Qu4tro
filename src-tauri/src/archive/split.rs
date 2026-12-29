use std::fs::File;
use std::io::{self, Write};
use std::path::PathBuf;

pub struct SplitWriter {
    base: PathBuf,
    limit: u64,
    written_in_part: u64,
    part: u32,
    current: File,
    pub parts: Vec<PathBuf>,
    pub total_written: u64,
}

impl SplitWriter {
    pub fn new(base: PathBuf, limit: u64) -> io::Result<Self> {
        let mut w = Self {
            base,
            limit,
            written_in_part: 0,
            part: 0,
            current: File::create("/dev/null")?,
            parts: Vec::new(),
            total_written: 0,
        };
        w.rotate()?;
        Ok(w)
    }

    fn part_path(&self, part: u32) -> PathBuf {
        let mut s = self.base.clone().into_os_string();
        s.push(format!(".{:03}", part));
        PathBuf::from(s)
    }

    fn rotate(&mut self) -> io::Result<()> {
        self.part += 1;
        let path = self.part_path(self.part);
        self.current = File::create(&path)?;
        self.parts.push(path);
        self.written_in_part = 0;
        Ok(())
    }

    /// If only 1 part was generated, rename backup.zip.001 -> backup.zip
    pub fn finish(mut self) -> io::Result<Vec<PathBuf>> {
        self.current.flush()?;
        drop(self.current);
        if self.parts.len() == 1 {
            let only = self.parts[0].clone();
            std::fs::rename(&only, &self.base)?;
            return Ok(vec![self.base.clone()]);
        }
        Ok(self.parts.clone())
    }
}

impl Write for SplitWriter {
    fn write(&mut self, mut buf: &[u8]) -> io::Result<usize> {
        let total = buf.len();
        while !buf.is_empty() {
            if self.written_in_part >= self.limit {
                self.rotate()?;
            }
            let room = (self.limit - self.written_in_part) as usize;
            let chunk = room.min(buf.len());
            self.current.write_all(&buf[..chunk])?;
            self.written_in_part += chunk as u64;
            self.total_written += chunk as u64;
            buf = &buf[chunk..];
        }
        Ok(total)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.current.flush()
    }
}
