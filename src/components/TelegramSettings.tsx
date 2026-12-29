import { useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import {
  mtprotoLoginCode,
  mtprotoLoginPassword,
  mtprotoLoginStart,
  mtprotoStatus,
  telegramCheck,
  telegramClearUploads,
  telegramConfig,
  telegramSaveConfig,
  telegramUploads,
  type TelegramCheck,
  type TelegramConfig,
  type TelegramUpload,
} from '../lib/tauri';
import { errorText, formatDecimal, localizeBackend, useT } from '../i18n';

const EMPTY: TelegramConfig = {
  bot_token: '',
  chat_id: '',
  api_base: 'https://api.telegram.org',
  use_mtproto: false,
  mt_api_id: '',
  mt_api_hash: '',
  mt_phone: '',
  mt_target: '',
  caption_template: '{name} · {size}',
};

function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${formatDecimal(bytes / 1e9, 2)} GB`;
  return `${formatDecimal(bytes / 1e6, 0)} MB`;
}

export function TelegramSettings() {
  const [config, setConfig] = useState<TelegramConfig>(EMPTY);
  const [check, setCheck] = useState<TelegramCheck | null>(null);
  const [uploads, setUploads] = useState<TelegramUpload[]>([]);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [passwordHint, setPasswordHint] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useT();

  const refreshUploads = () => {
    telegramUploads()
      .then(setUploads)
      .catch(() => setUploads([]));
  };

  useEffect(() => {
    telegramConfig()
      .then((value) => setConfig({ ...EMPTY, ...value }))
      .catch(() => setConfig(EMPTY));
    refreshUploads();
  }, []);

  const patch = (value: Partial<TelegramConfig>) => setConfig((c) => ({ ...c, ...value }));

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      await telegramSaveConfig(config);
      setStatus(t('tg.saved'));
    });

  const verify = () =>
    run(async () => {
      await telegramSaveConfig(config);
      const result = await telegramCheck();
      setCheck(result);
      setStatus(
        t('tg.check', { name: result.name, size: formatBytes(result.limit_bytes) })
      );
    });

  const loginStart = () =>
    run(async () => {
      await telegramSaveConfig(config);
      await mtprotoLoginStart(config.mt_api_id, config.mt_api_hash, config.mt_phone);
      setStatus(t('tg.codeSent'));
    });

  const loginCode = () =>
    run(async () => {
      const result = await mtprotoLoginCode(code);
      if (result.password_required) {
        setPasswordHint(result.hint);
        setStatus(t('tg.twoFactor'));
      } else {
        setPasswordHint(null);
        const me = await mtprotoStatus();
        setStatus(t('tg.connected', { name: me.name ?? t('tg.account') }));
      }
    });

  const loginPassword = () =>
    run(async () => {
      await mtprotoLoginPassword(password);
      const me = await mtprotoStatus();
      setStatus(t('tg.connected', { name: me.name ?? t('tg.account') }));
      setPasswordHint(null);
    });

  const fieldClass =
    'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20';

  return (
    <section className="space-y-3 border-t border-slate-100 pt-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{t('tg.title')}</h3>
        <p className="mt-0.5 text-xs text-slate-500">{t('tg.desc')}</p>
      </div>

      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
        <input
          type="checkbox"
          checked={config.use_mtproto}
          onChange={(e) => patch({ use_mtproto: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300"
        />
        {t('tg.useMtproto')}
      </label>

      {!config.use_mtproto ? (
        <>
          <div>
            <label htmlFor="tg-token" className="block text-xs font-medium text-slate-600">
              {t('tg.botToken')}
            </label>
            <input
              id="tg-token"
              type="password"
              value={config.bot_token}
              onChange={(e) => patch({ bot_token: e.target.value })}
              placeholder="123456:ABC..."
              autoComplete="off"
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="tg-chat" className="block text-xs font-medium text-slate-600">
              {t('tg.chat')}
            </label>
            <input
              id="tg-chat"
              type="text"
              value={config.chat_id}
              onChange={(e) => patch({ chat_id: e.target.value })}
              placeholder="@meu_canal ou -1001234567890"
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="tg-base" className="block text-xs font-medium text-slate-600">
              {t('tg.apiBase')}
            </label>
            <input
              id="tg-base"
              type="text"
              value={config.api_base}
              onChange={(e) => patch({ api_base: e.target.value })}
              placeholder="https://api.telegram.org"
              className={fieldClass}
            />
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="tg-api-id" className="block text-xs font-medium text-slate-600">
                {t('tg.apiId')}
              </label>
              <input
                id="tg-api-id"
                type="text"
                value={config.mt_api_id}
                onChange={(e) => patch({ mt_api_id: e.target.value })}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="tg-api-hash" className="block text-xs font-medium text-slate-600">
                {t('tg.apiHash')}
              </label>
              <input
                id="tg-api-hash"
                type="password"
                value={config.mt_api_hash}
                onChange={(e) => patch({ mt_api_hash: e.target.value })}
                autoComplete="off"
                className={fieldClass}
              />
            </div>
          </div>
          <div>
            <label htmlFor="tg-phone" className="block text-xs font-medium text-slate-600">
              {t('tg.phone')}
            </label>
            <input
              id="tg-phone"
              type="tel"
              value={config.mt_phone}
              onChange={(e) => patch({ mt_phone: e.target.value })}
              placeholder="+55 11 99999-0000"
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="tg-target" className="block text-xs font-medium text-slate-600">
              {t('tg.target')}
            </label>
            <input
              id="tg-target"
              type="text"
              value={config.mt_target}
              onChange={(e) => patch({ mt_target: e.target.value })}
              placeholder="@meu_canal"
              className={fieldClass}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loginStart()}
              disabled={busy}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              {t('tg.requestCode')}
            </button>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('tg.codePlaceholder')}
              aria-label={t('tg.codeAria')}
              className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0284C7] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void loginCode()}
              disabled={busy || code.trim().length === 0}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
            >
              {t('tg.login')}
            </button>
          </div>
          {passwordHint !== null && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('tg.password')}
                aria-label={t('tg.passwordAria')}
                className="w-40 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0284C7] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void loginPassword()}
                disabled={busy || password.length === 0}
                className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
              >
                {t('tg.confirmPassword')}
              </button>
              {passwordHint && (
                <span className="text-[11px] text-slate-500">
                  {t('tg.hint', { hint: passwordHint })}
                </span>
              )}
            </div>
          )}
        </>
      )}

      <div>
        <label htmlFor="tg-caption" className="block text-xs font-medium text-slate-600">
          {t('tg.caption')}
        </label>
        <input
          id="tg-caption"
          type="text"
          value={config.caption_template}
          onChange={(e) => patch({ caption_template: e.target.value })}
          className={fieldClass}
        />
        <p className="mt-1 text-[11px] text-slate-500">
          {t('tg.captionTokens')}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="inline-flex min-h-[36px] items-center rounded-lg bg-[#0284C7] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0369A1] disabled:opacity-50 cursor-pointer"
        >
          {t('tg.save')}
        </button>
        <button
          type="button"
          onClick={() => void verify()}
          disabled={busy}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('tg.verify')}
        </button>
      </div>

      {check && (
        <p className="text-[11px] leading-relaxed text-slate-600">
          <span className="font-medium text-slate-800">{localizeBackend(check.name)}</span>{' '}
          ·{' '}
          {t('tg.checkDetail', {
            size: formatBytes(check.limit_bytes),
            detail: localizeBackend(check.detail),
          })}
        </p>
      )}
      {status && <p className="text-[11px] leading-relaxed text-emerald-700">{status}</p>}
      {error && (
        <p role="alert" className="text-[11px] leading-relaxed text-red-600">
          {error}
        </p>
      )}

      <div className="border-t border-slate-100 pt-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-700">{t('tg.uploads')}</p>
          {uploads.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void telegramClearUploads()
                  .then(refreshUploads)
                  .catch(() => {});
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              {t('tg.clear')}
            </button>
          )}
        </div>
        {uploads.length === 0 ? (
          <p className="mt-1 text-[11px] text-slate-500">{t('tg.noUploads')}</p>
        ) : (
          <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
            {uploads.slice(0, 12).map((upload) => (
              <li key={upload.id} className="flex items-start justify-between gap-2 text-[11px]">
                <span className="min-w-0 truncate font-mono text-slate-700" title={upload.file_name}>
                  {upload.file_name}
                </span>
                <span
                  className={
                    upload.status === 'sent'
                      ? 'shrink-0 font-medium text-emerald-700'
                      : 'shrink-0 font-medium text-red-600'
                  }
                  title={upload.error ? localizeBackend(upload.error) : undefined}
                >
                  {upload.status === 'sent' ? t('tg.sent') : t('tg.failed')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
