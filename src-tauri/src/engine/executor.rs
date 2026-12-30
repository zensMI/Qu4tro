use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Command, Stdio};
use tauri::Emitter;
use uuid::Uuid;
use crate::types::{
    JobRequest, Progress, JobResult, Mode, Format, Preset, SplitStrategy, SubtitleMode,
    VideoSplit, TARGET_BYTES,
};
use crate::checksum;
use crate::journal;
use crate::perf;
use crate::archive::{zip::create_zip_split, tar_zst::create_tar_zst_split, sevenz::create_sevenz_split};
use crate::media::{
    probe::{keyframe_times, probe, Probe},
    video::plan_video,
};

pub struct JobManager {
    cancels: std::sync::Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>,
}

impl JobManager {
    pub fn new() -> Self {
        Self {
            cancels: std::sync::Mutex::new(std::collections::HashMap::new()),
        }
    }

    pub async fn start(&self, app: tauri::AppHandle, req: JobRequest) -> Result<String, String> {
        self.start_inner(app, req, None, false).await
    }

    /// Restarts an interrupted job with the same id and request.
    pub async fn resume(
        &self,
        app: tauri::AppHandle,
        req: JobRequest,
        job_id: String,
    ) -> Result<String, String> {
        self.start_inner(app, req, Some(job_id), true).await
    }

    async fn start_inner(
        &self,
        app: tauri::AppHandle,
        req: JobRequest,
        existing_id: Option<String>,
        resume: bool,
    ) -> Result<String, String> {
        let job_id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let cancel = Arc::new(AtomicBool::new(false));

        let mut req = req;
        req.output_dir = expand_tilde(&req.output_dir);
        preflight(&req)?;

        if let Err(e) = journal::start(&job_id, &req) {
            job_log(&job_id, &format!("não foi possível gravar o diário do job: {e}"));
        }

        {
            let mut c = self.cancels.lock().unwrap();
            c.insert(job_id.clone(), cancel.clone());
        }

        let app_clone = app.clone();
        let job_id_clone = job_id.clone();
        tauri::async_runtime::spawn(async move {
            let task = JobTask {
                req,
                job_id: job_id_clone.clone(),
                cancel,
                app: app_clone.clone(),
                resume,
            };
            let result = task.execute().await;
            let _ = app_clone.emit("job-result", result);
        });

        Ok(job_id)
    }

    pub async fn cancel(&self, job_id: &str) -> Result<(), String> {
        let cancel = {
            let c = self.cancels.lock().unwrap();
            c.get(job_id).cloned()
        };
        if let Some(cancel) = cancel {
            cancel.store(true, Ordering::SeqCst);
            Ok(())
        } else {
            Err("Job not found".to_string())
        }
    }
}

fn expand_tilde(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    p.to_path_buf()
}

pub(crate) fn ffmpeg_bin() -> &'static str {
    if Path::new("/usr/bin/ffmpeg").exists() { "/usr/bin/ffmpeg" } else { "ffmpeg" }
}
pub(crate) fn ffprobe_bin() -> &'static str {
    if Path::new("/usr/bin/ffprobe").exists() { "/usr/bin/ffprobe" } else { "ffprobe" }
}

fn tool_available(bin: &str) -> bool {
    Command::new(bin)
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn friendly_io(e: &std::io::Error) -> String {
    match e.raw_os_error() {
        Some(28) | Some(122) => "o disco está cheio".to_string(),
        _ => match e.kind() {
            std::io::ErrorKind::PermissionDenied => "sem permissão de acesso".to_string(),
            std::io::ErrorKind::NotFound => "caminho não encontrado".to_string(),
            _ => e.to_string(),
        },
    }
}

fn fmt_gb(bytes: u64) -> String {
    format!("{:.2}", bytes as f64 / 1e9)
}

fn available_bytes(dir: &Path) -> Option<u64> {
    #[cfg(unix)]
    {
        let out = Command::new("df")
            .args(["-B1", "--output=avail"])
            .arg(dir)
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        text.lines().nth(1)?.trim().parse().ok()
    }
    #[cfg(not(unix))]
    {
        let _ = dir;
        None
    }
}

fn preflight(req: &JobRequest) -> Result<(), String> {
    let name = req.output_name.trim();
    if name.is_empty() {
        return Err("Informe um nome para o arquivo de saída.".to_string());
    }
    if name == "." || name == ".." || name.chars().any(|c| c == '/' || c == '\\' || c == ':' || c.is_control()) {
        return Err("O nome de saída tem caracteres inválidos. Use letras, números, ponto, hífen ou sublinhado.".to_string());
    }

    let dir = &req.output_dir;
    if let Err(e) = std::fs::create_dir_all(dir) {
        return Err(format!("Não foi possível criar a pasta de saída: {}", friendly_io(&e)));
    }
    if !dir.is_dir() {
        return Err(format!("O caminho de saída não é uma pasta: {}", dir.display()));
    }

    let probe = dir.join(format!(".vakum-write-{}.tmp", Uuid::new_v4()));
    if let Err(e) = std::fs::write(&probe, b"ok") { // Vakum write probe
        return Err(format!(
            "Sem permissão de escrita em {}: {}",
            dir.display(),
            friendly_io(&e)
        ));
    }
    let _ = std::fs::remove_file(&probe);

    if matches!(&req.mode, Mode::Fit) {
        if !tool_available(ffmpeg_bin()) {
            return Err("FFmpeg não encontrado. Instale o FFmpeg para usar o modo Ajustar.".to_string());
        }
        if !tool_available(ffprobe_bin()) {
            return Err("FFprobe não encontrado. Instale o FFprobe para usar o modo Ajustar.".to_string());
        }
    }

    let inputs = crate::archive::expand_inputs(&req.inputs);
    if inputs.is_empty() {
        return Err("Nenhum arquivo válido na seleção.".to_string());
    }
    let total: u64 = inputs
        .iter()
        .filter_map(|(p, _)| std::fs::metadata(p).ok().map(|m| m.len()))
        .sum();
    let factor = match (&req.mode, &req.format) {
        (Mode::Split, Format::Zip) | (Mode::Split, Format::SevenZ) => 2.05,
        (Mode::Split, _) => 1.15,
        (Mode::Fit, _) => 1.3,
    };
    let required = (total as f64 * factor) as u64 + 256 * 1024 * 1024;
    if let Some(avail) = available_bytes(dir) {
        if avail < required {
            return Err(format!(
                "Espaço insuficiente em {}: o job precisa de cerca de {} GB livres e há {} GB.\nLibere espaço ou escolha outra pasta de saída.",
                dir.display(),
                fmt_gb(required),
                fmt_gb(avail)
            ));
        }
    }

    Ok(())
}

struct JobTask {
    req: JobRequest,
    job_id: String,
    cancel: Arc<AtomicBool>,
    app: tauri::AppHandle,
    resume: bool,
}

impl JobTask {
    async fn execute(self) -> JobResult {
        let JobTask { req, job_id, cancel, app, resume } = self;
        job_log(
            &job_id,
            &format!(
                "inicio mode={:?} format={:?} preset={:?} entradas={}",
                req.mode,
                req.format,
                req.preset,
                req.inputs.len()
            ),
        );

        let file_list: Vec<(String, u64)> = crate::archive::expand_inputs(&req.inputs)
            .iter()
            .map(|(p, _)| {
                let name = p
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| p.to_string_lossy().into_owned());
                let size = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
                (name, size)
            })
            .collect();
        let total_input: u64 = file_list.iter().map(|(_, size)| *size).sum();
        let total_input = total_input.max(1);

        let mode = req.mode.clone();
        let format = req.format.clone();
        let preset = req.preset.clone();
        let ext = match format {
            Format::Zip => ".zip",
            Format::SevenZ => ".7z",
            Format::TarZst => ".tar.zst",
            Format::Mp4 => ".mp4",
            Format::Mkv => ".mkv",
            Format::Opus => ".opus",
            Format::M4a => ".m4a",
            Format::WebP => ".webp",
            Format::Avif => ".avif",
            Format::Jpeg => ".jpg",
        };
        let output_base = req.output_dir.join(format!("{}{}", req.output_name, ext));

        let mut pe = ProgressEmitter::new(app.clone(), job_id.clone(), total_input, file_list);

        let max_retries = perf::settings().retries.min(5);
        let mut attempt = 0u32;
        let mut last_error: Option<String> = None;

        let raw = loop {
            let step = match mode {
                Mode::Split => {
                    if resume {
                        crate::archive::cleanup_outputs(&output_base);
                    }
                    pe.emit_raw(2.0, "Indexando arquivos", "Mapeando estrutura de diretórios...".to_string());
                    let level = match preset {
                        Preset::Fast => 1,
                        Preset::Balanced => 5,
                        Preset::Max => 9,
                    };
                    pe.set_phase("Compactando volumes");
                    let buffer = perf::buffer_bytes();
                    match format {
                        Format::Zip => create_zip_split(&req.inputs, &output_base, level as i64, buffer, cancel.clone(), |d| pe.send(d)),
                        Format::TarZst => create_tar_zst_split(&req.inputs, &output_base, level as i32, buffer, cancel.clone(), |d| pe.send(d)),
                        Format::SevenZ => create_sevenz_split(&req.inputs, &output_base, level as i32, buffer, cancel.clone(), |d| pe.send(d)),
                        _ => Ok(Vec::new()),
                    }
                }
                Mode::Fit => {
                    if matches!(format, Format::WebP | Format::Avif | Format::Jpeg) {
                        encode_images(&req.inputs, &output_base, &format, &preset, &mut pe, &cancel, resume)
                    } else {
                        ffmpeg_fit_encode(&req.inputs, &output_base, &format, &preset, &job_id, &req, &mut pe, &cancel, resume).await
                    }
                }
            };
            match step {
                Err(e)
                    if !cancel.load(Ordering::SeqCst)
                        && attempt < max_retries
                        && is_transient(&e) =>
                {
                    attempt += 1;
                    job_log(
                        &job_id,
                        &format!("falha transitória, tentativa extra {attempt}: {e}"),
                    );
                    pe.emit_raw(
                        3.0,
                        "Nova tentativa",
                        format!(
                            "Falha transitória. Tentativa extra {attempt} de {max_retries}."
                        ),
                    );
                    continue;
                }
                other => break other,
            }
        };

        let mut outputs = match raw {
            Ok(v) => {
                pe.emit_raw(99.0, "Finalizando saída", "Gravando metadados e liberando arquivos...".to_string());
                v
            }
            Err(e) => {
                let msg = friendly_io(&e);
                job_log(&job_id, &format!("erro no processamento: {msg}"));
                pe.emit_error(&msg);
                last_error = Some(msg);
                Vec::new()
            }
        };

        if !cancel.load(Ordering::SeqCst) && !outputs.is_empty() {
            pe.emit_raw(98.0, "Validando integridade", "Conferindo cabeçalho e tamanho das saídas...".to_string());
            if let Err(msg) = validate_outputs(&format, &outputs) {
                job_log(&job_id, &format!("falha na validação: {msg}"));
                pe.emit_error(&msg);
                last_error = Some(msg);
                outputs.clear();
            }
        }

        if !cancel.load(Ordering::SeqCst) && !outputs.is_empty() && perf::settings().checksums {
            pe.emit_raw(99.0, "Somando checksums", "Calculando SHA-256 de cada parte...".to_string());
            match checksum::write_manifest(&outputs, &job_id, &req.output_name) {
                Ok(manifest) => match checksum::verify_written(&outputs, &manifest) {
                    Ok(()) => job_log(
                        &job_id,
                        &format!("checksums ok para {} partes", manifest.parts.len()),
                    ),
                    Err(msg) => {
                        job_log(&job_id, &format!("verificação pós-job falhou: {msg}"));
                        pe.emit_error(&msg);
                        last_error = Some(msg);
                        outputs.clear();
                    }
                },
                Err(msg) => {
                    job_log(&job_id, &format!("falha nos checksums: {msg}"));
                    pe.emit_error(&msg);
                    last_error = Some(msg);
                    outputs.clear();
                }
            }
        }

        let total_output_bytes: u64 = outputs
            .iter()
            .filter_map(|p| std::fs::metadata(p).ok().map(|m| m.len()))
            .sum();

        let ssim = if outputs.len() == 1
            && matches!(req.mode, Mode::Fit)
            && matches!(req.format, Format::Mp4 | Format::Mkv)
        {
            req.inputs
                .first()
                .and_then(|input| compute_ssim(input, &outputs[0]))
        } else {
            None
        };

        if cancel.load(Ordering::SeqCst) {
            job_log(&job_id, "cancelado pelo usuário");
            pe.emit_raw(100.0, "Cancelado", "Job cancelado".to_string());
        } else if outputs.is_empty() {
            job_log(&job_id, "finalizado sem saídas");
            pe.finish();
        } else {
            job_log(
                &job_id,
                &format!("concluído com {} saídas e {} bytes", outputs.len(), total_output_bytes),
            );
            pe.finish();
        }

        let status = if cancel.load(Ordering::SeqCst) {
            "cancelled"
        } else if outputs.is_empty() {
            "failed"
        } else {
            "done"
        };
        let journal_outputs: Vec<String> = outputs
            .iter()
            .map(|p| p.display().to_string())
            .collect();
        journal::finish(&job_id, status, &journal_outputs, last_error.clone());

        JobResult {
            job_id,
            outputs,
            total_output_bytes,
            ssim,
            error: last_error.clone(),
        }
    }
}

pub(crate) trait ProgressSink: Send {
    fn emit_raw(&mut self, pct: f64, phase: &str, msg: String);
}

struct ProgressEmitter {
    app: tauri::AppHandle,
    job_id: String,
    total: u64,
    started: Instant,
    last: Instant,
    phase: String,
    last_done: u64,
    files: Vec<(String, u64)>,
    current_file: Option<String>,
    file_index: u64,
    file_total: u64,
}

impl ProgressEmitter {
    fn new(app: tauri::AppHandle, job_id: String, total: u64, files: Vec<(String, u64)>) -> Self {
        let now = Instant::now();
        let file_total = files.len() as u64;
        let current_file = files.first().map(|(name, _)| name.clone());
        Self {
            app,
            job_id,
            total,
            started: now,
            last: now - Duration::from_millis(300),
            phase: "Iniciando".to_string(),
            last_done: 0,
            files,
            current_file,
            file_index: if file_total > 0 { 1 } else { 0 },
            file_total,
        }
    }

    fn refresh_current(&mut self, done: u64) {
        if self.files.is_empty() {
            return;
        }
        let mut acc = 0u64;
        for (idx, (name, size)) in self.files.iter().enumerate() {
            acc = acc.saturating_add(*size);
            if done < acc || idx + 1 == self.files.len() {
                self.current_file = Some(name.clone());
                self.file_index = (idx + 1) as u64;
                return;
            }
        }
    }

    fn set_phase(&mut self, p: &str) {
        self.phase = p.to_string();
    }

    fn send(&mut self, done: u64) {
        let now = Instant::now();
        if now.duration_since(self.last) < Duration::from_millis(180) && done < self.total {
            return;
        }
        self.last = now;
        let pct = ((done as f64 / self.total as f64) * 100.0).min(98.5);
        let elapsed = self.started.elapsed().as_secs_f64().max(0.001);
        let speed = done as f64 / elapsed;
        let eta = if speed > 0.0 {
            ((self.total.saturating_sub(done)) as f64 / speed).round() as u64
        } else {
            0
        };
        self.last_done = done;
        self.refresh_current(done);
        let phase = self.phase.clone();
        let msg = format!("{} de {} processados", fmt_mb(done), fmt_mb(self.total));
        self.emit(pct, &phase, msg, done, Some(eta));
    }

    fn emit_raw(&mut self, pct: f64, phase: &str, msg: String) {
        self.phase = phase.to_string();
        self.emit(pct, phase, msg, self.last_done, None);
    }

    fn emit(&mut self, pct: f64, phase: &str, msg: String, done: u64, eta: Option<u64>) {
        let _ = self.app.emit(
            "job-progress",
            Progress {
                job_id: self.job_id.clone(),
                phase: phase.to_string(),
                done_bytes: done,
                total_bytes: self.total,
                percent: pct,
                eta_secs: eta,
                message: msg,
                current_file: self.current_file.clone(),
                file_index: self.file_index,
                file_total: self.file_total,
            },
        );
    }

    fn emit_error(&mut self, msg: &str) {
        self.emit(100.0, "erro", msg.to_string(), self.last_done, Some(0));
    }

    fn finish(&mut self) {
        self.emit(100.0, "done", "Job completed".to_string(), self.total, Some(0));
    }
}

impl ProgressSink for ProgressEmitter {
    fn emit_raw(&mut self, pct: f64, phase: &str, msg: String) {
        ProgressEmitter::emit_raw(self, pct, phase, msg);
    }
}

fn fmt_mb(b: u64) -> String {
    if b as f64 / 1e9 >= 1.0 {
        format!("{:.2} GB", b as f64 / 1e9)
    } else {
        format!("{:.0} MB", b as f64 / 1e6)
    }
}

async fn ffmpeg_fit_encode(
    inputs: &[PathBuf],
    output_base: &PathBuf,
    format: &Format,
    preset: &Preset,
    job_id: &str,
    opts: &JobRequest,
    pe: &mut dyn ProgressSink,
    cancel: &AtomicBool,
    resume: bool,
) -> std::io::Result<Vec<PathBuf>> {
    let input = inputs.first().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();

    pe.emit_raw(4.0, "Sondando mídia (FFprobe)", "Inspecionando fluxos de vídeo e áudio...".to_string());

    let p = probe(Path::new(ffprobe_bin()), Path::new(&input)).map_err(std::io::Error::other)?;
    let source_duration = p.duration_secs().max(1.0);
    let start = opts.trim_start_secs.unwrap_or(0.0).max(0.0).min(source_duration);
    let mut end = opts.trim_end_secs.unwrap_or(source_duration).min(source_duration);
    if end <= start + 0.1 {
        end = (start + 0.1).min(source_duration);
    }
    let duration = (end - start).max(0.1);
    let vstream = p.video_stream();
    let orig_br = vstream
        .and_then(|s| s.bit_rate.as_deref())
        .and_then(|b| b.parse::<u64>().ok());
    let height = vstream.and_then(|s| s.height).unwrap_or(720);

    if matches!(format, Format::Opus | Format::M4a) {
        return encode_audio(
            input.as_str(),
            output_base,
            format,
            preset,
            start,
            duration,
            pe,
            cancel,
            job_id,
            opts,
        );
    }

    // Item 38: fit by fixed maximum-duration segments.
    // Items 36 and 37: split at keyframes without re-encoding.
    if let Some(split) = opts.video_split.clone() {
        if matches!(format, Format::Mp4 | Format::Mkv) {
            return match split.strategy {
                SplitStrategy::Duration => {
                    encode_duration_segments(
                        &input,
                        output_base,
                        format,
                        preset,
                        job_id,
                        opts,
                        &split,
                        pe,
                        cancel,
                        p.duration_secs(),
                        resume,
                    )
                    .await
                }
                _ => split_video_copy(&input, output_base, format, job_id, &split, &p, pe, cancel),
            };
        }
    }

    let wants_hdr = opts.preserve_hdr && (p.is_hdr() || p.bit_depth() > 8);
    let plan = plan_video(duration, orig_br, height, preset);
    let preferred: &'static str = match opts.codec_override.as_deref() {
        Some("h264") => "libx264",
        Some("h265") => "libx265",
        Some("av1") => "libsvtav1",
        _ => plan.codec,
    };
    let software = if wants_hdr && opts.codec_override.is_none() {
        pick_codec("libx265")
    } else {
        pick_codec(preferred)
    };
    // Item 116: hardware encoder when the user enabled GPU and it exists.
    let family = if software == "libx265" {
        "h265"
    } else if software == "libsvtav1" {
        "av1"
    } else {
        "h264"
    };
    let hw = if perf::settings().gpu {
        perf::gpu_encoder(family)
    } else {
        None
    };
    let mut codec = hw.unwrap_or(software);
    if let Some(name) = hw {
        job_log(job_id, &format!("aceleração por hardware ativa: {name}"));
    }
    let mut color_args: Vec<String> = Vec::new();
    if wants_hdr {
        color_args.extend(["-pix_fmt".into(), "yuv420p10le".into()]);
        for (flag, value) in p.color_tags() {
            color_args.push(flag.into());
            color_args.push(value);
        }
    }
    let burn_ord: Option<u32> = if matches!(opts.subtitles, Some(SubtitleMode::Burn)) {
        match subtitle_ordinal(&p, opts.subtitle_track) {
            Some(ord) => Some(ord),
            None => {
                return Err(std::io::Error::other(
                    "Este vídeo não tem faixa de legenda para queimar.",
                ))
            }
        }
    } else {
        None
    };

    let mut map_args: Vec<String> = vec!["-map".into(), "0:v:0".into()];
    match opts.audio_tracks.as_ref() {
        Some(tracks) if !tracks.is_empty() => {
            for idx in tracks {
                map_args.push("-map".into());
                map_args.push(format!("0:{idx}"));
            }
        }
        _ => map_args.extend(["-map".into(), "0:a?".into()]),
    }
    let mut sub_args: Vec<String> = Vec::new();
    if matches!(opts.subtitles, Some(SubtitleMode::Embed)) {
        if let Some(idx) = opts.subtitle_track {
            sub_args.push("-map".into());
            sub_args.push(format!("0:{idx}"));
            if matches!(format, Format::Mkv) {
                sub_args.extend(["-c:s".into(), "copy".into()]);
            } else {
                sub_args.extend(["-c:s".into(), "mov_text".into()]);
            }
        } else {
            sub_args.push("-sn".into());
        }
    } else {
        sub_args.push("-sn".into());
    }
    let crf = opts.crf_override.map(|v| v.min(51));
    let two_pass = plan.two_pass && crf.is_none();
    let source_fps = vstream
        .and_then(|s| s.r_frame_rate.as_deref())
        .and_then(parse_rate);

    let out_ext = match format {
        Format::Mkv => "mkv",
        _ => "mp4",
    };
    let out_path = output_base.with_extension(out_ext);
    let log_file = output_base.with_extension("pass");
    let max_attempts = 3u32;
    let mut target_kbps = plan.video_bitrate_kbps;

    for attempt in 1..=max_attempts {
        if cancel.load(Ordering::SeqCst) {
            let _ = std::fs::remove_file(&out_path);
            return Ok(Vec::new());
        }

        pe.emit_raw(
            10.0,
            "Calculando bitrate alvo",
            format!(
                "Tentativa {}/{}: {} kbps de vídeo, {} kbps de áudio",
                attempt, max_attempts, target_kbps, plan.audio_bitrate_kbps
            ),
        );

        let band_start = 12.0 + (attempt as f64 - 1.0) * 26.6;
        let band_end = if attempt == max_attempts {
            92.0
        } else {
            band_start + 26.6
        };
        let mid = band_start + (band_end - band_start) * 0.5;

        let mut filters: Vec<String> = Vec::new();
        if let Some(ord) = burn_ord {
            filters.push(format!(
                "subtitles=filename='{}':si={}",
                escape_filter_path(&input),
                ord
            ));
        }
        if let Some(h) = plan.scale_height {
            filters.push(format!("scale=-2:{}", h));
        }
        if source_fps.map(|f| f > 50.0).unwrap_or(false) && target_kbps < 2500 {
            filters.push("fps=30".to_string());
        }
        let vf = if filters.is_empty() {
            None
        } else {
            Some(filters.join(","))
        };

        if two_pass {
            let mut a1 = ffmpeg_input_args(&input, start, duration);
            if let Some(s) = &vf {
                a1.push("-vf".into());
                a1.push(s.clone());
            }
            a1.extend([
                "-c:v".into(),
                codec.into(),
                "-b:v".into(),
                format!("{}k", target_kbps),
                "-maxrate".into(),
                format!("{}k", target_kbps * 2),
                "-bufsize".into(),
                format!("{}k", target_kbps * 4),
                "-pass".into(),
                "1".into(),
                "-passlogfile".into(),
                log_file.to_string_lossy().to_string(),
                "-an".into(),
                "-sn".into(),
                "-f".into(),
                "null".into(),
            ]);
            a1.extend(perf::thread_args());
            a1.extend([
                "-progress".into(),
                "pipe:1".into(),
                "-nostats".into(),
                "/dev/null".into(),
            ]);

            pe.emit_raw(
                band_start,
                "Recompressão FFmpeg",
                format!("Tentativa {attempt}, pass 1/2: analisando vídeo..."),
            );
            if let Err(e) = run_ffmpeg(&a1, duration, band_start, mid, pe, cancel) {
                if codec != software && !cancel.load(Ordering::SeqCst) {
                    job_log(
                        job_id,
                        &format!("encoder de hardware falhou ({e}), usando software"),
                    );
                    codec = software;
                    continue;
                }
                return Err(e);
            }
            if cancel.load(Ordering::SeqCst) {
                let _ = std::fs::remove_file(&out_path);
                return Ok(Vec::new());
            }
        }

        let mut a2 = ffmpeg_input_args(&input, start, duration);
        a2.extend(map_args.clone());
        a2.extend(sub_args.clone());
        if let Some(s) = &vf {
            a2.push("-vf".into());
            a2.push(s.clone());
        }
        a2.extend(["-c:v".into(), codec.into()]);
        a2.extend(color_args.clone());
        match crf {
            Some(c) => a2.extend(["-crf".into(), c.to_string()]),
            None => a2.extend(["-b:v".into(), format!("{}k", target_kbps)]),
        }
        a2.extend([
            "-maxrate".into(),
            format!("{}k", target_kbps * 2),
            "-bufsize".into(),
            format!("{}k", target_kbps * 4),
        ]);
        if two_pass {
            a2.extend([
                "-pass".into(),
                "2".into(),
                "-passlogfile".into(),
                log_file.to_string_lossy().to_string(),
            ]);
        }
        a2.extend([
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            format!("{}k", plan.audio_bitrate_kbps),
            "-movflags".into(),
            "+faststart".into(),
        ]);
        a2.extend(perf::thread_args());
        a2.extend([
            "-progress".into(),
            "pipe:1".into(),
            "-nostats".into(),
            out_path.to_string_lossy().to_string(),
        ]);

        let pct_start = if two_pass { mid } else { band_start };
        pe.emit_raw(
            pct_start,
            "Recompressão FFmpeg",
            if two_pass {
                format!("Tentativa {attempt}, pass 2/2: codificando saída...")
            } else {
                format!("Tentativa {attempt}: codificando em 1 passada...")
            },
        );
        if let Err(e) = run_ffmpeg(&a2, duration, pct_start, band_end, pe, cancel) {
            if codec != software && !cancel.load(Ordering::SeqCst) {
                job_log(
                    job_id,
                    &format!("encoder de hardware falhou ({e}), usando software"),
                );
                codec = software;
                continue;
            }
            return Err(e);
        }
        if cancel.load(Ordering::SeqCst) {
            let _ = std::fs::remove_file(&out_path);
            return Ok(Vec::new());
        }

        let size = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
        if size == 0 {
            return Err(std::io::Error::other("FFmpeg não gerou arquivo de saída."));
        }
        if size <= TARGET_BYTES {
            remove_passlogs(&log_file);
            job_log(
                job_id,
                &format!(
                    "recompressão ok: {:.2} GB na tentativa {}",
                    size as f64 / 1e9,
                    attempt
                ),
            );
            return Ok(vec![out_path]);
        }

        let _ = std::fs::remove_file(&out_path);
        job_log(
            job_id,
            &format!(
                "recompressão acima do teto: {:.2} GB na tentativa {}",
                size as f64 / 1e9,
                attempt
            ),
        );
        if attempt == max_attempts {
            remove_passlogs(&log_file);
            return Err(std::io::Error::other(format!(
                "A saída não coube em 3,98 GB após {max_attempts} tentativas. Último tamanho: {:.2} GB.",
                size as f64 / 1e9
            )));
        }
        target_kbps = ((target_kbps as f64 * 0.85) as u64).max(200);
        pe.emit_raw(
            band_end,
            "Ajustando bitrate",
            format!("Saída acima de 3,98 GB. Reencode com {target_kbps} kbps."),
        );
    }

    Err(std::io::Error::other("Não foi possível gerar a saída."))
}

fn ffmpeg_input_args(input: &str, start: f64, duration: f64) -> Vec<String> {
    let mut args: Vec<String> = vec!["-y".into()];
    if start > 0.001 {
        args.extend(["-ss".into(), format!("{start:.3}")]);
    }
    args.extend([
        "-i".into(),
        input.to_string(),
        "-t".into(),
        format!("{duration:.3}"),
    ]);
    args
}

fn encode_audio(
    input: &str,
    output_base: &PathBuf,
    format: &Format,
    preset: &Preset,
    start: f64,
    duration: f64,
    pe: &mut dyn ProgressSink,
    cancel: &AtomicBool,
    job_id: &str,
    opts: &JobRequest,
) -> std::io::Result<Vec<PathBuf>> {
    let is_opus = matches!(format, Format::Opus);
    let desired_kbps: u64 = match (format, preset) {
        (Format::Opus, Preset::Fast) => 192,
        (Format::Opus, Preset::Balanced) => 160,
        (Format::Opus, Preset::Max) => 128,
        (Format::M4a, Preset::Fast) => 256,
        (Format::M4a, Preset::Balanced) => 192,
        _ => 160,
    };
    let target_kbps = desired_kbps;
    let out_path = output_base.with_extension(if is_opus { "opus" } else { "m4a" });

    pe.emit_raw(
        10.0,
        "Calculando bitrate alvo",
        format!(
            "Áudio: {} kbps, normalização de volume ativa, alvo de 1 arquivo",
            target_kbps
        ),
    );

    let mut args = ffmpeg_input_args(input, start, duration);
    args.push("-vn".into());
    args.push("-sn".into());
    match opts.audio_tracks.as_ref().and_then(|t| t.first()) {
        Some(idx) => {
            args.push("-map".into());
            args.push(format!("0:{idx}"));
        }
        None => {
            args.push("-map".into());
            args.push("0:a:0".into());
        }
    }
    args.push("-af".into());
    args.push("loudnorm=I=-16:TP=-1.5:LRA=11".into());
    args.push("-c:a".into());
    args.push(if is_opus { "libopus".into() } else { "aac".into() });
    args.push("-b:a".into());
    args.push(format!("{}k", target_kbps));
    if is_opus {
        args.extend(["-vbr".into(), "on".into()]);
    } else {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    args.extend([
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        out_path.to_string_lossy().to_string(),
    ]);

    pe.emit_raw(14.0, "Recompressão FFmpeg", "Codificando áudio...".to_string());
    run_ffmpeg(&args, duration, 14.0, 92.0, pe, cancel)?;
    if cancel.load(Ordering::SeqCst) {
        let _ = std::fs::remove_file(&out_path);
        return Ok(Vec::new());
    }

    let size = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    if size == 0 {
        return Err(std::io::Error::other("FFmpeg não gerou arquivo de áudio."));
    }
    if size > TARGET_BYTES {
        let _ = std::fs::remove_file(&out_path);
        return Err(std::io::Error::other(
            "A saída de áudio passou de 3,98 GB. Tente o preset Máximo.",
        ));
    }
    job_log(job_id, &format!("áudio ok: {:.2} MB", size as f64 / 1e6));
    Ok(vec![out_path])
}

fn escape_filter_path(path: &str) -> String {
    path.replace('\\', "\\\\")
        .replace(':', "\\:")
        .replace('\'', "\\'")
}

fn subtitle_ordinal(p: &Probe, absolute: Option<u32>) -> Option<u32> {
    let subs = p.subtitle_streams();
    match absolute {
        Some(abs) => subs.iter().find(|(_, s)| s.index == abs).map(|(ord, _)| *ord),
        None => subs.first().map(|(ord, _)| *ord),
    }
}

/// Item 38: encode the video in fixed maximum-duration segments.
#[allow(clippy::too_many_arguments)]
async fn encode_duration_segments(
    input: &str,
    output_base: &PathBuf,
    format: &Format,
    preset: &Preset,
    job_id: &str,
    opts: &JobRequest,
    split: &VideoSplit,
    pe: &mut dyn ProgressSink,
    cancel: &AtomicBool,
    source_duration: f64,
    resume: bool,
) -> std::io::Result<Vec<PathBuf>> {
    let segment = split.segment_secs.unwrap_or(600.0).clamp(1.0, 6.0 * 3600.0);
    let start = opts.trim_start_secs.unwrap_or(0.0).max(0.0).min(source_duration);
    let end = opts.trim_end_secs.unwrap_or(source_duration).min(source_duration);
    let total = (end - start).max(0.1);
    let count = (total / segment).ceil().max(1.0) as u32;
    if count > 200 {
        return Err(std::io::Error::other(
            "Segmentos demais. Aumente a duração máxima por segmento.",
        ));
    }

    let mut outputs: Vec<PathBuf> = Vec::new();
    for index in 0..count {
        if cancel.load(Ordering::SeqCst) {
            for path in &outputs {
                let _ = std::fs::remove_file(path);
            }
            return Ok(Vec::new());
        }
        let seg_start = start + index as f64 * segment;
        let seg_end = (seg_start + segment).min(end);
        if seg_end <= seg_start + 0.05 {
            break;
        }
        let pct = 10.0 + (index as f64 / count as f64) * 80.0;
        pe.emit_raw(
            pct,
            "Recompressão FFmpeg",
            format!(
                "Segmento {}/{}: {:.1}s a {:.1}s",
                index + 1,
                count,
                seg_start,
                seg_end
            ),
        );

        let mut sub = opts.clone();
        sub.trim_start_secs = Some(seg_start);
        sub.trim_end_secs = Some(seg_end);
        sub.video_split = None;
        let stem = output_base
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "saida".to_string());
        let part_base = output_base.with_file_name(format!("{stem}-{:03}", index + 1));
        let part_ext = match format {
            Format::Mkv => "mkv",
            _ => "mp4",
        };
        let expected = part_base.with_extension(part_ext);
        let already_done = resume
            && std::fs::metadata(&expected)
                .map(|m| m.len() > 0)
                .unwrap_or(false);
        if already_done {
            outputs.push(expected);
            continue;
        }
        let inputs = vec![PathBuf::from(input)];
        let mut part = Box::pin(ffmpeg_fit_encode(
            &inputs, &part_base, format, preset, job_id, &sub, pe, cancel, false,
        ))
        .await?;
        outputs.append(&mut part);
    }
    Ok(outputs)
}

/// Items 36 and 37: cut the video into parts without re-encoding.
fn split_video_copy(
    input: &str,
    output_base: &PathBuf,
    format: &Format,
    job_id: &str,
    split: &VideoSplit,
    p: &Probe,
    pe: &mut dyn ProgressSink,
    cancel: &AtomicBool,
) -> std::io::Result<Vec<PathBuf>> {
    let duration = p.duration_secs();
    if duration <= 0.0 {
        return Err(std::io::Error::other(
            "Não foi possível ler a duração do vídeo para dividir.",
        ));
    }
    let bitrate = p.total_bitrate_bps().unwrap_or(0);
    if bitrate == 0 {
        return Err(std::io::Error::other(
            "Não foi possível ler o bitrate do vídeo para dividir.",
        ));
    }

    let ext = match format {
        Format::Mkv => "mkv",
        _ => "mp4",
    };
    let stem = output_base
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "saida".to_string());
    let pattern = output_base.with_file_name(format!("{stem}-%03d.{ext}"));

    // 0.9 keeps the byte target below the hard limit. An explicit segment
    // length wins, which lets the caller force shorter parts.
    let target_secs = match split.segment_secs {
        Some(v) if v >= 2.0 => v.min(duration),
        _ => (TARGET_BYTES as f64 * 8.0 / bitrate as f64 * 0.90)
            .max(10.0)
            .min(duration),
    };

    let mut args: Vec<String> = vec![
        "-y".into(),
        "-i".into(),
        input.to_string(),
        "-map".into(),
        "0".into(),
        "-c".into(),
        "copy".into(),
        "-f".into(),
        "segment".into(),
        "-segment_start_number".into(),
        "1".into(),
        "-reset_timestamps".into(),
        "1".into(),
        "-avoid_negative_ts".into(),
        "make_zero".into(),
    ];

    let mut cuts: Vec<f64> = Vec::new();
    if matches!(split.strategy, SplitStrategy::Keyframe) {
        let keyframes =
            keyframe_times(Path::new(ffprobe_bin()), Path::new(input)).unwrap_or_default();
        let boundaries = (duration / target_secs).floor() as usize;
        let mut last = 0.0f64;
        for k in 1..=boundaries {
            let target = k as f64 * target_secs;
            if let Some(t) = keyframes
                .iter()
                .rev()
                .find(|t| **t <= target && **t - last > 1.0)
            {
                cuts.push(*t);
                last = *t;
            }
        }
        if cuts.len() < boundaries {
            job_log(
                job_id,
                &format!(
                    "keyframes insuficientes: {} cortes para {} alvos",
                    cuts.len(),
                    boundaries
                ),
            );
        }
    }

    if cuts.is_empty() {
        args.push("-segment_time".into());
        args.push(format!("{target_secs:.3}"));
    } else {
        args.push("-segment_times".into());
        args.push(
            cuts.iter()
                .map(|t| format!("{t:.3}"))
                .collect::<Vec<_>>()
                .join(","),
        );
    }

    args.extend([
        "-progress".into(),
        "pipe:1".into(),
        "-nostats".into(),
        pattern.to_string_lossy().to_string(),
    ]);

    pe.emit_raw(
        10.0,
        "Dividindo sem recodificar",
        format!(
            "Cortando em keyframes a cada {:.0} s, sem recodificar.",
            target_secs
        ),
    );
    run_ffmpeg(&args, duration, 10.0, 92.0, pe, cancel)?;
    if cancel.load(Ordering::SeqCst) {
        return Ok(Vec::new());
    }

    let mut outputs: Vec<PathBuf> = Vec::new();
    for i in 1..=500 {
        let candidate = output_base.with_file_name(format!("{stem}-{i:03}.{ext}"));
        if candidate.exists() {
            outputs.push(candidate);
        } else {
            break;
        }
    }
    if outputs.is_empty() {
        return Err(std::io::Error::other(
            "FFmpeg não gerou as partes do vídeo dividido.",
        ));
    }

    for path in &outputs {
        let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if size > TARGET_BYTES {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            for out in &outputs {
                let _ = std::fs::remove_file(out);
            }
            return Err(std::io::Error::other(format!(
                "A parte {name} passou de 3,98 GB. Use a divisão por keyframes com alvo de tamanho ou o modo Ajustar."
            )));
        }
    }

    job_log(
        job_id,
        &format!("dividido sem recodificar em {} partes", outputs.len()),
    );
    Ok(outputs)
}

fn encode_images(
    inputs: &[PathBuf],
    output_base: &PathBuf,
    format: &Format,
    preset: &Preset,
    pe: &mut dyn ProgressSink,
    cancel: &AtomicBool,
    resume: bool,
) -> std::io::Result<Vec<PathBuf>> {
    let files = crate::archive::expand_inputs(inputs);
    if files.is_empty() {
        return Err(std::io::Error::other("Nenhuma imagem de entrada encontrada."));
    }
    let ext = match format {
        Format::WebP => "webp",
        Format::Avif => "avif",
        _ => "jpg",
    };
    let total = files.len();
    pe.emit_raw(
        6.0,
        "Convertendo imagens",
        format!("Convertendo {total} imagem(ns) para {ext}..."),
    );

    let mut outputs: Vec<PathBuf> = Vec::new();
    for (index, (real, rel)) in files.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            for path in &outputs {
                let _ = std::fs::remove_file(path);
            }
            return Ok(Vec::new());
        }
        let out_path = if total == 1 {
            output_base.with_extension(ext)
        } else {
            let stem = output_base.with_extension("");
            PathBuf::from(format!("{}-{:02}", stem.to_string_lossy(), index + 1))
                .with_extension(ext)
        };

        if resume
            && std::fs::metadata(&out_path)
                .map(|m| m.len() > 0)
                .unwrap_or(false)
        {
            outputs.push(out_path);
            let pct = 8.0 + ((index + 1) as f64 / total as f64) * 84.0;
            pe.emit_raw(
                pct,
                "Convertendo imagens",
                format!("Imagem {}/{} já pronta: {}", index + 1, total, rel.display()),
            );
            continue;
        }

        let mut args: Vec<String> = vec![
            "-y".into(),
            "-v".into(),
            "error".into(),
            "-i".into(),
            real.to_string_lossy().to_string(),
            "-frames:v".into(),
            "1".into(),
        ];
        match format {
            Format::WebP => {
                let quality = match preset {
                    Preset::Fast => 75,
                    Preset::Balanced => 85,
                    Preset::Max => 92,
                };
                args.extend([
                    "-c:v".into(),
                    "libwebp".into(),
                    "-quality".into(),
                    quality.to_string(),
                ]);
            }
            Format::Avif => {
                let crf = match preset {
                    Preset::Fast => 32,
                    Preset::Balanced => 28,
                    Preset::Max => 22,
                };
                args.extend([
                    "-c:v".into(),
                    "libaom-av1".into(),
                    "-still-picture".into(),
                    "1".into(),
                    "-crf".into(),
                    crf.to_string(),
                    "-cpu-used".into(),
                    "6".into(),
                    "-b:v".into(),
                    "0".into(),
                ]);
            }
            _ => {
                let q = match preset {
                    Preset::Fast => "5",
                    Preset::Balanced => "3",
                    Preset::Max => "2",
                };
                args.extend(["-q:v".into(), q.into()]);
            }
        }
        args.push(out_path.to_string_lossy().to_string());

        let status = perf::command(ffmpeg_bin())
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()?;
        if !status.success() {
            for path in &outputs {
                let _ = std::fs::remove_file(path);
            }
            return Err(std::io::Error::other(format!(
                "FFmpeg não converteu a imagem {}.",
                rel.display()
            )));
        }
        let size = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
        if size == 0 {
            return Err(std::io::Error::other("FFmpeg não gerou arquivo de imagem."));
        }
        outputs.push(out_path);
        let pct = 8.0 + ((index + 1) as f64 / total as f64) * 84.0;
        pe.emit_raw(
            pct,
            "Convertendo imagens",
            format!("Imagem {}/{}: {}", index + 1, total, rel.display()),
        );
    }
    Ok(outputs)
}

fn compute_ssim(input: &Path, output: &Path) -> Option<f64> {
    let result = perf::command(ffmpeg_bin())
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(input)
        .arg("-i")
        .arg(output)
        .args(["-lavfi", "[0:v][1:v]ssim", "-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&result.stderr);
    let idx = text.rfind("All:")?;
    let value = text[idx + 4..].split_whitespace().next()?.parse::<f64>().ok()?;
    if value.is_finite() {
        Some(value)
    } else {
        None
    }
}

fn parse_rate(raw: &str) -> Option<f64> {
    let mut parts = raw.split('/');
    let num = parts.next()?.parse::<f64>().ok()?;
    let den = parts.next().and_then(|v| v.parse::<f64>().ok()).unwrap_or(1.0);
    if den <= 0.0 {
        return None;
    }
    Some(num / den)
}

fn pick_codec(preferred: &'static str) -> &'static str {
    let list = perf::command(ffmpeg_bin())
        .args(["-hide_banner", "-encoders"])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default();
    if list.contains(preferred) {
        preferred
    } else if list.contains("libx264") {
        "libx264"
    } else {
        "mpeg4"
    }
}

fn job_log(job_id: &str, message: &str) {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let level = if message.contains("erro") || message.contains("falha") {
        "error"
    } else {
        "info"
    };
    let line = format!(
        "{}\n",
        serde_json::json!({
            "ts": secs,
            "level": level,
            "job": job_id,
            "msg": message,
        })
    );
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open("vakum.log")
    {
        let _ = file.write_all(line.as_bytes());
    }
}

fn remove_passlogs(log_file: &Path) {
    let base = log_file.to_string_lossy().to_string();
    for suffix in ["-0.log", "-0.log.mbtree", "-1.log", "-1.log.mbtree"] {
        let _ = std::fs::remove_file(format!("{base}{suffix}"));
    }
}

fn validate_outputs(format: &Format, outputs: &[PathBuf]) -> Result<(), String> {
    for path in outputs {
        let meta = std::fs::metadata(path)
            .map_err(|e| format!("Saída não encontrada: {}", friendly_io(&e)))?;
        if meta.len() == 0 {
            return Err(format!("Saída vazia: {}", path.display()));
        }
        if meta.len() > TARGET_BYTES {
            return Err(format!("Parte acima de 3,98 GB: {}", path.display()));
        }
    }

    let first = &outputs[0];
    let mut file = std::fs::File::open(first)
        .map_err(|e| format!("Não foi possível abrir {}: {}", first.display(), friendly_io(&e)))?;
    let mut head = [0u8; 8];
    let n = file.read(&mut head).map_err(|e| friendly_io(&e))?;
    let head = &head[..n];

    match format {
        Format::Zip => {
            if !(head.starts_with(&[0x50, 0x4B, 0x03, 0x04])
                || head.starts_with(&[0x50, 0x4B, 0x05, 0x06]))
            {
                return Err("O ZIP gerado tem cabeçalho inválido.".to_string());
            }
        }
        Format::SevenZ => {
            if !head.starts_with(&[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]) {
                return Err("O 7z gerado tem cabeçalho inválido.".to_string());
            }
        }
        Format::TarZst => {
            if !head.starts_with(&[0x28, 0xB5, 0x2F, 0xFD]) {
                return Err("O tar.zst gerado tem cabeçalho inválido.".to_string());
            }
        }
        _ => {
            let p = probe(Path::new(ffprobe_bin()), first)
                .map_err(|e| format!("FFprobe não abriu a saída: {e}"))?;
            if p.duration_secs() <= 0.0 && p.streams.is_empty() {
                return Err("A saída de mídia não tem fluxos válidos.".to_string());
            }
        }
    }

    Ok(())
}

/// True when a retry can plausibly fix the failure.
fn is_transient(e: &std::io::Error) -> bool {
    use std::io::ErrorKind::*;
    matches!(
        e.kind(),
        Interrupted | WouldBlock | TimedOut | ConnectionReset | ConnectionAborted
    ) || matches!(e.raw_os_error(), Some(11) | Some(12) | Some(16))
        || e.to_string().contains("temporarily")
}

fn run_ffmpeg(
    args: &[String],
    duration: f64,
    pct_start: f64,
    pct_end: f64,
    pe: &mut dyn ProgressSink,
    cancel: &AtomicBool,
) -> std::io::Result<()> {
    let mut child = perf::command(ffmpeg_bin())
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;

    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            if cancel.load(Ordering::SeqCst) {
                let _ = child.kill();
                return Ok(());
            }
            if let Ok(l) = line {
                if let Some(v) = l.strip_prefix("out_time_us=") {
                    if let Ok(us) = v.trim().parse::<f64>() {
                        let t = (us / 1_000_000.0).min(duration);
                        let frac = (t / duration).clamp(0.0, 1.0);
                        let pct = pct_start + (pct_end - pct_start) * frac;
                        pe.emit_raw(
                            pct,
                            "Recompressão FFmpeg",
                            format!("Codificando... {:.0}% do vídeo", frac * 100.0),
                        );
                    }
                }
            }
        }
    }

    let status = child.wait()?;
    if !status.success() && !cancel.load(Ordering::SeqCst) {
        return Err(std::io::Error::other("ffmpeg falhou"));
    }
    Ok(())
}




