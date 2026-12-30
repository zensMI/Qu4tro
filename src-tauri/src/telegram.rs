use crate::db;
use grammers_client::client::{LoginToken, PasswordToken};
use grammers_client::message::InputMessage;
use grammers_client::sender::SenderPool;
use grammers_client::session::storages::SqliteSession;
use grammers_client::{Client, SignInError};
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

const CLOUD_LIMIT_BYTES: u64 = 50_000_000;
const LOCAL_SERVER_LIMIT_BYTES: u64 = 2_000_000_000;
const MTPROTO_LIMIT_BYTES: u64 = 4_000_000_000;
const OFFICIAL_API: &str = "https://api.telegram.org";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct TelegramConfig {
    pub bot_token: String,
    pub chat_id: String,
    pub api_base: String,
    pub use_mtproto: bool,
    pub mt_api_id: String,
    pub mt_api_hash: String,
    pub mt_phone: String,
    pub mt_target: String,
    pub caption_template: String,
}

impl Default for TelegramConfig {
    fn default() -> Self {
        Self {
            bot_token: String::new(),
            chat_id: String::new(),
            api_base: OFFICIAL_API.to_string(),
            use_mtproto: false,
            mt_api_id: String::new(),
            mt_api_hash: String::new(),
            mt_phone: String::new(),
            mt_target: String::new(),
            caption_template: "{name} · {size}".to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct TelegramCheck {
    pub transport: String,
    pub name: String,
    pub limit_bytes: u64,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelegramProgress {
    pub upload_id: String,
    pub job_id: String,
    pub transport: String,
    pub file_index: u32,
    pub file_total: u32,
    pub file_name: String,
    pub percent: f64,
    pub status: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UploadRecord {
    pub id: String,
    pub batch: String,
    pub job_id: String,
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub transport: String,
    pub target: String,
    pub status: String,
    pub error: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct MtLoginResult {
    pub password_required: bool,
    pub hint: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct MtStatus {
    pub authorized: bool,
    pub name: Option<String>,
    pub limit_bytes: u64,
}

struct MtInner {
    client: Option<Client>,
    login_token: Option<LoginToken>,
    password_token: Option<PasswordToken>,
}

pub struct TelegramState {
    inner: Mutex<MtInner>,
}

impl TelegramState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(MtInner {
                client: None,
                login_token: None,
                password_token: None,
            }),
        }
    }
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn base_url(cfg: &TelegramConfig) -> String {
    let raw = cfg.api_base.trim();
    if raw.is_empty() {
        OFFICIAL_API.to_string()
    } else {
        raw.trim_end_matches('/').to_string()
    }
}

fn bot_limit(cfg: &TelegramConfig) -> u64 {
    if base_url(cfg) == OFFICIAL_API {
        CLOUD_LIMIT_BYTES
    } else {
        LOCAL_SERVER_LIMIT_BYTES
    }
}

fn fmt_gb(bytes: u64) -> String {
    format!("{:.2}", bytes as f64 / 1e9)
}

fn caption_for(template: &str, name: &str, size: u64, index: u32, total: u32) -> String {
    let text = template
        .replace("{name}", name)
        .replace("{size}", &fmt_gb(size))
        .replace("{index}", &index.to_string())
        .replace("{total}", &total.to_string());
    let text = if text.trim().is_empty() {
        format!("{name} · {} GB", fmt_gb(size))
    } else {
        text
    };
    text.chars().take(1024).collect()
}

fn record_upload(app: &AppHandle, record: &UploadRecord) {
    let value = serde_json::to_value(record).unwrap_or(Value::Null);
    let _ = db::save_telegram_upload(&db::default_path(), &record.batch, record.created_at, &value);
    let _ = app.emit(
        "telegram-progress",
        TelegramProgress {
            upload_id: record.id.clone(),
            job_id: record.job_id.clone(),
            transport: record.transport.clone(),
            file_index: 0,
            file_total: 0,
            file_name: record.file_name.clone(),
            percent: if record.status == "sent" { 100.0 } else { 0.0 },
            status: record.status.clone(),
            message: record
                .error
                .clone()
                .unwrap_or_else(|| format!("{} enviado", record.file_name)),
        },
    );
}

fn already_sent(batch: &str, path: &str, size: u64) -> bool {
    let Ok(entries) = db::load_telegram_uploads(&db::default_path()) else {
        return false;
    };
    entries.iter().any(|v| {
        v.get("batch").and_then(|b| b.as_str()) == Some(batch)
            && v.get("path").and_then(|p| p.as_str()) == Some(path)
            && v.get("size_bytes").and_then(|s| s.as_u64()) == Some(size)
            && v.get("status").and_then(|s| s.as_str()) == Some("sent")
    })
}

fn load_config() -> TelegramConfig {
    db::load_telegram_config(&db::default_path())
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str::<TelegramConfig>(&raw).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub fn telegram_config() -> TelegramConfig {
    load_config()
}

#[tauri::command]
pub fn telegram_save_config(config: TelegramConfig) -> Result<(), String> {
    let raw = serde_json::to_string(&config).map_err(|e| e.to_string())?;
    db::save_telegram_config(&db::default_path(), &raw).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn telegram_uploads() -> Result<Vec<Value>, String> {
    db::load_telegram_uploads(&db::default_path()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn telegram_clear_uploads() -> Result<(), String> {
    db::clear_telegram_uploads(&db::default_path()).map_err(|e| e.to_string())
}

async fn bot_me(cfg: &TelegramConfig) -> Result<String, String> {
    if cfg.bot_token.trim().is_empty() {
        return Err("Informe o token do bot.".to_string());
    }
    let url = format!("{}/bot{}/getMe", base_url(cfg), cfg.bot_token.trim());
    let client = reqwest::Client::new();
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Falha de rede ao falar com o Telegram: {e}"))?;
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida do Telegram: {e}"))?;
    if body.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(telegram_error(&body));
    }
    let username = body
        .pointer("/result/username")
        .and_then(|v| v.as_str())
        .unwrap_or("bot");
    Ok(format!("@{username}"))
}

fn telegram_error(body: &Value) -> String {
    let desc = body
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("o Telegram recusou a requisição");
    format!("Telegram: {desc}")
}

#[tauri::command]
pub async fn telegram_check(state: State<'_, TelegramState>) -> Result<TelegramCheck, String> {
    let cfg = load_config();
    if cfg.use_mtproto {
        let client = mt_client(&state, &cfg).await?;
        if !client.is_authorized().await.map_err(|e| e.to_string())? {
            return Ok(TelegramCheck {
                transport: "mtproto".to_string(),
                name: "Conta não conectada".to_string(),
                limit_bytes: MTPROTO_LIMIT_BYTES,
                detail: "Entre com telefone e código para liberar o envio por conta.".to_string(),
            });
        }
        let me = client.get_me().await.map_err(|e| e.to_string())?;
        return Ok(TelegramCheck {
            transport: "mtproto".to_string(),
            name: me.full_name(),
            limit_bytes: MTPROTO_LIMIT_BYTES,
            detail: "Conta de usuário: 4 GB com Premium e 2 GB sem Premium. O Telegram recusa acima disso."
                .to_string(),
        });
    }

    let name = bot_me(&cfg).await?;
    let limit = bot_limit(&cfg);
    let detail = if limit == CLOUD_LIMIT_BYTES {
        "Bot API oficial aceita até 50 MB por arquivo. Acima disso use MTProto ou um servidor Bot API local."
    } else {
        "Servidor Bot API local aceita até 2 GB por arquivo."
    };
    Ok(TelegramCheck {
        transport: "bot".to_string(),
        name,
        limit_bytes: limit,
        detail: detail.to_string(),
    })
}

fn build_manifest(files: &[PathBuf], job_id: &str, output_name: &str) -> Result<PathBuf, String> {
    if files.is_empty() {
        return Err("Nenhum arquivo para listar no manifesto.".to_string());
    }
    let dir = files[0]
        .parent()
        .ok_or("Não foi possível ler a pasta dos arquivos.")?;
    let name = if output_name.trim().is_empty() {
        "vakum"
    } else {
        output_name.trim()
    };
    let path = dir.join(format!("{name}-manifesto.txt"));
    let mut text = String::new();
    text.push_str("Vakum - manifesto de envio\n");
    text.push_str(&format!("Job: {job_id}\n"));
    text.push_str(&format!("Gerado: {} s (epoch)\n", now_secs()));
    text.push_str(&format!("Arquivos: {}\n\n", files.len())); // Vakum manifest
    let mut total = 0u64;
    for (i, file) in files.iter().enumerate() {
        let size = std::fs::metadata(file).map(|m| m.len()).unwrap_or(0);
        total += size;
        let file_name = file
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        text.push_str(&format!(
            "{:02}. {} - {} GB - {}\n",
            i + 1,
            file_name,
            fmt_gb(size),
            file.display()
        ));
    }
    text.push_str(&format!("\nTotal: {} GB\n", fmt_gb(total)));
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(path)
}

#[tauri::command]
pub fn telegram_manifest(
    files: Vec<String>,
    job_id: String,
    output_name: String,
) -> Result<String, String> {
    let paths: Vec<PathBuf> = files.into_iter().map(PathBuf::from).collect();
    build_manifest(&paths, &job_id, &output_name).map(|p| p.to_string_lossy().into_owned())
}

async fn bot_send_one(
    client: &reqwest::Client,
    cfg: &TelegramConfig,
    path: &Path,
    caption: &str,
) -> Result<(), String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("Arquivo não encontrado: {e}"))?;
    let size = meta.len();
    let limit = bot_limit(cfg);
    if size > limit {
        return Err(format!(
            "O arquivo tem {} GB e o Bot API aceita até {} GB. Ative o MTProto ou use um servidor Bot API local.",
            fmt_gb(size),
            fmt_gb(limit)
        ));
    }
    if cfg.chat_id.trim().is_empty() {
        return Err("Informe o chat de destino (ID ou @canal).".to_string());
    }

    let file = tokio::fs::File::open(path)
        .await
        .map_err(|e| format!("Não foi possível abrir o arquivo: {e}"))?;
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "arquivo".to_string());
    let body = reqwest::Body::wrap_stream(ReaderStream::new(file));
    let part = Part::stream_with_length(body, size).file_name(file_name);
    let form = Form::new()
        .text("chat_id", cfg.chat_id.trim().to_string())
        .text("caption", caption.to_string())
        .part("document", part);

    let url = format!(
        "{}/bot{}/sendDocument",
        base_url(cfg),
        cfg.bot_token.trim()
    );
    let resp = client
        .post(url)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Falha de rede ao enviar: {e}"))?;
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida do Telegram: {e}"))?;
    if body.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(telegram_error(&body));
    }
    Ok(())
}

async fn mt_client(state: &TelegramState, cfg: &TelegramConfig) -> Result<Client, String> {
    let mut inner = state.inner.lock().await;
    if let Some(client) = &inner.client {
        return Ok(client.clone());
    }
    let api_id: i32 = cfg
        .mt_api_id
        .trim()
        .parse()
        .map_err(|_| "API ID inválido. Use o número do my.telegram.org.".to_string())?;
    if cfg.mt_api_hash.trim().is_empty() {
        return Err("Informe o API hash da conta.".to_string());
    }
    let session = Arc::new(
        SqliteSession::open("vakum.session")
            .await
            .map_err(|e| format!("Não foi possível abrir a sessão do Telegram: {e}"))?,
    );
    let SenderPool { runner, handle, .. } = SenderPool::new(Arc::clone(&session), api_id);
    tokio::spawn(runner.run());
    let client = Client::new(handle);
    inner.client = Some(client.clone());
    Ok(client)
}

#[tauri::command]
pub async fn mtproto_login_start(
    state: State<'_, TelegramState>,
    api_id: String,
    api_hash: String,
    phone: String,
) -> Result<(), String> {
    let mut cfg = load_config();
    cfg.mt_api_id = api_id;
    cfg.mt_api_hash = api_hash;
    cfg.mt_phone = phone;
    let raw = serde_json::to_string(&cfg).map_err(|e| e.to_string())?;
    db::save_telegram_config(&db::default_path(), &raw).map_err(|e| e.to_string())?;

    let client = mt_client(&state, &cfg).await?;
    let token = client
        .request_login_code(cfg.mt_phone.trim(), cfg.mt_api_hash.trim())
        .await
        .map_err(|e| format!("Telegram: {e}"))?;
    let mut inner = state.inner.lock().await;
    inner.login_token = Some(token);
    Ok(())
}

#[tauri::command]
pub async fn mtproto_login_code(
    state: State<'_, TelegramState>,
    code: String,
) -> Result<MtLoginResult, String> {
    let (client, token) = {
        let mut inner = state.inner.lock().await;
        let client = inner
            .client
            .clone()
            .ok_or("Inicie o login primeiro.")?;
        let token = inner.login_token.take().ok_or("Solicite um código primeiro.")?;
        (client, token)
    };

    match client.sign_in(&token, code.trim()).await {
        Ok(_) => Ok(MtLoginResult {
            password_required: false,
            hint: None,
        }),
        Err(SignInError::PasswordRequired(password_token)) => {
            let hint = password_token.hint().map(|h| h.to_string());
            let mut inner = state.inner.lock().await;
            inner.password_token = Some(password_token);
            Ok(MtLoginResult {
                password_required: true,
                hint,
            })
        }
        Err(err) => Err(format!("Telegram: {err}")),
    }
}

#[tauri::command]
pub async fn mtproto_login_password(
    state: State<'_, TelegramState>,
    password: String,
) -> Result<(), String> {
    let (client, token) = {
        let mut inner = state.inner.lock().await;
        let client = inner.client.clone().ok_or("Inicie o login primeiro.")?;
        let token = inner
            .password_token
            .take()
            .ok_or("Nenhuma senha pendente.")?;
        (client, token)
    };
    client
        .check_password(token, password.trim())
        .await
        .map_err(|e| format!("Telegram: {e}"))?;
    Ok(())
}

#[tauri::command]
pub async fn mtproto_status(state: State<'_, TelegramState>) -> Result<MtStatus, String> {
    let cfg = load_config();
    if cfg.mt_api_id.trim().is_empty() {
        return Ok(MtStatus {
            authorized: false,
            name: None,
            limit_bytes: MTPROTO_LIMIT_BYTES,
        });
    }
    let client = mt_client(&state, &cfg).await?;
    let authorized = client.is_authorized().await.map_err(|e| e.to_string())?;
    let name = if authorized {
        client.get_me().await.ok().map(|u| u.full_name())
    } else {
        None
    };
    Ok(MtStatus {
        authorized,
        name,
        limit_bytes: MTPROTO_LIMIT_BYTES,
    })
}

#[tauri::command]
pub async fn telegram_send(
    app: AppHandle,
    state: State<'_, TelegramState>,
    files: Vec<String>,
    job_id: String,
    output_name: String,
) -> Result<Vec<UploadRecord>, String> {
    let cfg = load_config();
    let paths: Vec<PathBuf> = files.into_iter().map(PathBuf::from).collect();
    if paths.is_empty() {
        return Err("Nenhum arquivo para enviar.".to_string());
    }
    let transport = if cfg.use_mtproto { "mtproto" } else { "bot" };
    let target = if cfg.use_mtproto {
        cfg.mt_target.trim().to_string()
    } else {
        cfg.chat_id.trim().to_string()
    };
    if target.is_empty() {
        return Err("Informe o destino no Telegram.".to_string());
    }
    let batch = format!("{job_id}:{transport}:{target}");
    let total = paths.len() as u32;
    let upload_id = Uuid::new_v4().to_string();

    let mut records: Vec<UploadRecord> = Vec::new();
    let started: i64 = now_secs();

    if cfg.use_mtproto {
        let client = mt_client(&state, &cfg).await?;
        if !client.is_authorized().await.map_err(|e| e.to_string())? {
            return Err("Conta MTProto não conectada. Faça o login nas configurações.".to_string());
        }
        let username = target.trim_start_matches('@').to_string();
        let peer = client
            .resolve_username(&username)
            .await
            .map_err(|e| format!("Telegram: {e}"))?
            .ok_or_else(|| format!("Destino @{username} não encontrado."))?;
        let peer_ref = peer
            .to_ref()
            .await
            .map_err(|e| e.to_string())?
            .ok_or("Sem acesso ao destino escolhido.")?;

        for (i, path) in paths.iter().enumerate() {
            let index = (i + 1) as u32;
            let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let path_str = path.to_string_lossy().into_owned();

            if already_sent(&batch, &path_str, size) {
                let _ = app.emit(
                    "telegram-progress",
                    TelegramProgress {
                        upload_id: upload_id.clone(),
                        job_id: job_id.clone(),
                        transport: transport.to_string(),
                        file_index: index,
                        file_total: total,
                        file_name: name.clone(),
                        percent: 100.0,
                        status: "skipped".to_string(),
                        message: format!("{name} já foi enviado neste lote."),
                    },
                );
                continue;
            }
            if size > MTPROTO_LIMIT_BYTES {
                return Err(format!(
                    "{} tem {} GB e passa do limite de 4 GB por arquivo.",
                    name,
                    fmt_gb(size)
                ));
            }

            let _ = app.emit(
                "telegram-progress",
                TelegramProgress {
                    upload_id: upload_id.clone(),
                    job_id: job_id.clone(),
                    transport: transport.to_string(),
                    file_index: index,
                    file_total: total,
                    file_name: name.clone(),
                    percent: 0.0,
                    status: "uploading".to_string(),
                    message: format!("Enviando {index}/{total}: {name}"),
                },
            );

            let my_caption = caption_for(&cfg.caption_template, &name, size, index, total);
            let result = async {
                let uploaded = client
                    .upload_file(path)
                    .await
                    .map_err(|e| format!("Falha no envio de {name}: {e}"))?;
                client
                    .send_message(
                        peer_ref.clone(),
                        InputMessage::new().text(my_caption).document(uploaded),
                    )
                    .await
                    .map_err(|e| format!("Telegram: {e}"))?;
                Ok::<(), String>(())
            }
            .await;

            let record = UploadRecord {
                id: Uuid::new_v4().to_string(),
                batch: batch.clone(),
                job_id: job_id.clone(),
                path: path_str,
                file_name: name.clone(),
                size_bytes: size,
                transport: transport.to_string(),
                target: target.clone(),
                status: if result.is_ok() { "sent" } else { "error" }.to_string(),
                error: result.err(),
                created_at: now_secs(),
            };
            record_upload(&app, &record);
            let failed = record.status == "error";
            records.push(record);
            if failed {
                return Err(records
                    .last()
                    .and_then(|r| r.error.clone())
                    .unwrap_or_else(|| "Falha no envio.".to_string()));
            }
        }
    } else {
        let client = reqwest::Client::new();
        for (i, path) in paths.iter().enumerate() {
            let index = (i + 1) as u32;
            let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let path_str = path.to_string_lossy().into_owned();

            if already_sent(&batch, &path_str, size) {
                let _ = app.emit(
                    "telegram-progress",
                    TelegramProgress {
                        upload_id: upload_id.clone(),
                        job_id: job_id.clone(),
                        transport: transport.to_string(),
                        file_index: index,
                        file_total: total,
                        file_name: name.clone(),
                        percent: 100.0,
                        status: "skipped".to_string(),
                        message: format!("{name} já foi enviado neste lote."),
                    },
                );
                continue;
            }

            let _ = app.emit(
                "telegram-progress",
                TelegramProgress {
                    upload_id: upload_id.clone(),
                    job_id: job_id.clone(),
                    transport: transport.to_string(),
                    file_index: index,
                    file_total: total,
                    file_name: name.clone(),
                    percent: 0.0,
                    status: "uploading".to_string(),
                    message: format!("Enviando {index}/{total}: {name}"),
                },
            );

            let caption = caption_for(&cfg.caption_template, &name, size, index, total);
            let result = bot_send_one(&client, &cfg, path, &caption).await;
            let record = UploadRecord {
                id: Uuid::new_v4().to_string(),
                batch: batch.clone(),
                job_id: job_id.clone(),
                path: path_str,
                file_name: name.clone(),
                size_bytes: size,
                transport: transport.to_string(),
                target: target.clone(),
                status: if result.is_ok() { "sent" } else { "error" }.to_string(),
                error: result.err(),
                created_at: now_secs(),
            };
            record_upload(&app, &record);
            let failed = record.status == "error";
            records.push(record);

            let _ = app.emit(
                "telegram-progress",
                TelegramProgress {
                    upload_id: upload_id.clone(),
                    job_id: job_id.clone(),
                    transport: transport.to_string(),
                    file_index: index,
                    file_total: total,
                    file_name: name.clone(),
                    percent: if failed { 0.0 } else { 100.0 },
                    status: if failed { "error".to_string() } else { "uploading".to_string() },
                    message: if failed {
                        "Falha no envio. Veja o histórico de envios.".to_string()
                    } else {
                        format!("{index}/{total} enviado")
                    },
                },
            );
            if failed {
                return Err(records
                    .last()
                    .and_then(|r| r.error.clone())
                    .unwrap_or_else(|| "Falha no envio.".to_string()));
            }
        }
    }

    let _ = app.emit(
        "telegram-progress",
        TelegramProgress {
            upload_id,
            job_id,
            transport: transport.to_string(),
            file_index: total,
            file_total: total,
            file_name: String::new(),
            percent: 100.0,
            status: "done".to_string(),
            message: format!(
                "{} de {} arquivos enviados em {:.1}s.",
                records.iter().filter(|r| r.status == "sent").count(),
                total,
                (now_secs() - started).max(0)
            ),
        },
    );

    let _ = output_name;
    Ok(records)
}

