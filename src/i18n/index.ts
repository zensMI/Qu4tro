import { create } from 'zustand';
import { ptBR, type TranslationKey } from './pt-BR';
import { en } from './en';
import { es } from './es';

export type Language = 'pt-BR' | 'en' | 'es';
export type { TranslationKey } from './pt-BR';
export type TranslationParams = Record<string, string | number>;

const DICTIONARIES: Record<Language, Record<TranslationKey, string>> = {
  'pt-BR': ptBR,
  en,
  es,
};

const LOCALES: Record<Language, string> = {
  'pt-BR': 'pt-BR',
  en: 'en-US',
  es: 'es-ES',
};

const STORAGE_KEY = 'fit4gb_language_v1';

export const LANGUAGE_OPTIONS: { id: Language; label: string }[] = [
  { id: 'pt-BR', label: 'Português (BR)' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
];

function isLanguage(value: unknown): value is Language {
  return value === 'pt-BR' || value === 'en' || value === 'es';
}

function detectLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isLanguage(stored)) return stored;
    const nav = window.navigator.language.toLowerCase();
    if (nav.startsWith('pt')) return 'pt-BR';
    if (nav.startsWith('es')) return 'es';
  } catch {
    // Storage can be blocked. Fall through to the default.
  }
  return 'en';
}

interface I18nState {
  language: Language;
  setLanguage: (language: Language) => void;
}

export const useI18n = create<I18nState>((set) => ({
  language: typeof window !== 'undefined' ? detectLanguage() : 'pt-BR',
  setLanguage: (language) => {
    set({ language });
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // The choice still applies for this session when storage is blocked.
    }
  },
}));

export function getLanguage(): Language {
  return useI18n.getState().language;
}

export function localeFor(language: Language = getLanguage()): string {
  return LOCALES[language];
}

export function translate(
  language: Language,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const template = DICTIONARIES[language][key] ?? ptBR[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match
  );
}

/** Translates with the current language. Does not subscribe; use useT in components. */
export function t(key: TranslationKey, params?: TranslationParams): string {
  return translate(getLanguage(), key, params);
}

export function useT() {
  const language = useI18n((state) => state.language);
  return (key: TranslationKey, params?: TranslationParams) =>
    translate(language, key, params);
}

export function formatNumber(value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(localeFor(), { maximumFractionDigits }).format(value);
}

export function formatDecimal(value: number, digits = 2): string {
  return new Intl.NumberFormat(localeFor(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

const BACKEND_PHASES: Record<string, TranslationKey> = {
  Iniciando: 'phase.starting',
  'Indexando arquivos': 'phase.split.indexing',
  'Compactando volumes': 'phase.split.packing',
  'Validando integridade': 'phase.split.validating',
  'Finalizando saída': 'phase.split.finishing',
  'Somando checksums': 'phase.split.checksums',
  'Sondando mídia (FFprobe)': 'phase.fit.probing',
  'Calculando bitrate alvo': 'phase.fit.bitrate',
  'Recompressão FFmpeg': 'phase.fit.encoding',
  'Muxing e validação < 3,98 GB': 'phase.fit.muxing',
  Concluído: 'phase.done',
  done: 'phase.done',
  Cancelado: 'phase.cancelled',
  'Cancelado pelo usuário': 'phase.cancelledByUser',
  'Nova tentativa': 'phase.retry',
  'Preparando job...': 'progress.preparing',
  'Execução interrompida.': 'progress.cancelledMessage',
  'Convertendo imagens': 'b.phase.images',
  'Ajustando bitrate': 'b.phase.adjusting',
  'Dividindo sem recodificar': 'b.phase.videoSplit',
  Erro: 'b.phase.error',
  erro: 'b.phase.error',
};

const BACKEND_EXACT: Record<string, TranslationKey> = {
  'Não foi possível ler o espaço do disco.': 'b.diskReadFail',
  'Resposta do disco vazia.': 'b.diskEmpty',
  'Espaço livre inválido.': 'b.diskFreeInvalid',
  'Tamanho do disco inválido.': 'b.diskTotalInvalid',
  'Job não encontrado no histórico de retomada.': 'b.resumeMissing',
  'Este job não pode ser retomado.': 'b.resumeNotPossible',
  'Nenhuma saída para somar checksums.': 'b.noOutputsHash',
  'Informe pelo menos uma parte.': 'b.needOnePart',
  'FFprobe não listou os keyframes.': 'b.keyframesMissing',
  'Preset Máximo. O hardware aguenta compressão mais lenta.': 'b.benchMax',
  'Preset Equilibrado. Bom meio termo entre tempo e tamanho.': 'b.benchBalanced',
  'Preset Rápido. O hardware é limitado para compressão pesada.': 'b.benchFast',
  'CPU desconhecida': 'b.cpuUnknown',
  'Informe um nome para o arquivo de saída.': 'b.outputNameEmpty',
  'O nome de saída tem caracteres inválidos. Use letras, números, ponto, hífen ou sublinhado.':
    'b.outputNameInvalid',
  'FFmpeg não encontrado. Instale o FFmpeg para usar o modo Ajustar.': 'b.ffmpegMissing',
  'FFprobe não encontrado. Instale o FFprobe para usar o modo Ajustar.': 'b.ffprobeMissing',
  'Nenhum arquivo válido na seleção.': 'b.noValidFiles',
  'Este vídeo não tem faixa de legenda para queimar.': 'b.noSubtitleToBurn',
  'FFmpeg não gerou arquivo de saída.': 'b.ffmpegNoOutput',
  'Job not found': 'b.jobNotFound',
  'Job completed': 'b.jobCompleted',
  'Informe o token do bot.': 'b.tgToken',
  'Conta não conectada': 'b.tgNotConnected',
  'Entre com telefone e código para liberar o envio por conta.': 'b.tgNotConnectedDetail',
  'Conta de usuário: 4 GB com Premium e 2 GB sem Premium. O Telegram recusa acima disso.':
    'b.tgUserLimitDetail',
  'Bot API oficial aceita até 50 MB por arquivo. Acima disso use MTProto ou um servidor Bot API local.':
    'b.tgOfficialLimitDetail',
  'Servidor Bot API local aceita até 2 GB por arquivo.': 'b.tgLocalLimitDetail',
  'Nenhum arquivo para listar no manifesto.': 'b.tgNoFilesManifest',
  'Não foi possível ler a pasta dos arquivos.': 'b.tgReadFolder',
  'Informe o chat de destino (ID ou @canal).': 'b.tgChat',
  'Informe o destino no Telegram.': 'b.tgDestination',
  'Conta MTProto não conectada. Faça o login nas configurações.': 'b.tgMtprotoNotConnected',
  'Sem acesso ao destino escolhido.': 'b.tgNoAccess',
  'Falha no envio.': 'b.tgSendFailed',
  'Falha no envio. Veja o histórico de envios.': 'b.tgFailedShort',
  'A saída de áudio passou de 3,98 GB. Tente o preset Máximo.': 'b.audioTooBig',
  'Segmentos demais. Aumente a duração máxima por segmento.': 'b.tooManySegments',
  'Não foi possível ler a duração do vídeo para dividir.': 'b.videoDuration',
  'Não foi possível ler o bitrate do vídeo para dividir.': 'b.videoBitrate',
  'FFmpeg não gerou as partes do vídeo dividido.': 'b.videoSplitNoParts',
  'FFmpeg não gerou arquivo de imagem.': 'b.imageNoOutput',
  'O ZIP gerado tem cabeçalho inválido.': 'b.badZip',
  'O 7z gerado tem cabeçalho inválido.': 'b.bad7z',
  'O tar.zst gerado tem cabeçalho inválido.': 'b.badTarZst',
  'A saída de mídia não tem fluxos válidos.': 'b.invalidMediaOutput',
  'ffmpeg falhou': 'b.ffmpegFailed',
  'o disco está cheio': 'b.ioDiskFull',
  'sem permissão de acesso': 'b.ioPermission',
  'caminho não encontrado': 'b.ioNotFound',
  'arquivo não encontrado': 'b.fileNotFoundShort',
  'Job cancelado': 'progress.jobCancelled',
};

const BACKEND_PATTERNS: [RegExp, TranslationKey, (match: RegExpMatchArray) => TranslationParams][] = [
  [/^Mapeando estrutura de diretórios(?: e calculando cabeçalhos)?\.{0,3}$/, 'progress.split.indexing', () => ({})],
  [/^Gravando metadados(?: do job)? e liberando arquivos(?: na pasta de saída)?\.{0,3}$/, 'progress.split.finishingShort', () => ({})],
  [/^Conferindo cabeçalho e tamanho das saídas\.{0,3}$/, 'progress.split.validateShort', () => ({})],
  [/^Calculando SHA-256 de cada parte\.{0,3}$/, 'progress.split.checksumsShort', () => ({})],
  [/^(.+?) de (.+?) processados$/, 'progress.processed', (m) => ({ done: m[1], total: m[2] })],
  [/^Falha transitória\. Tentativa extra (\d+) de (\d+)\.$/, 'progress.retry', (m) => ({ attempt: m[1], max: m[2] })],
  [/^Enviando (\d+)\/(\d+): (.+)$/, 'tg.sendingItem', (m) => ({ index: m[1], total: m[2], name: m[3] })],
  [/^(.+) já foi enviado neste lote\.$/, 'tg.alreadySent', (m) => ({ name: m[1] })],
  [/^Tentativa (\d+): (\d+) kbps de vídeo, (\d+) kbps de áudio$/, 'b.attemptVideo', (m) => ({ attempt: m[1], video: m[2], audio: m[3] })],
  [/^Áudio: (\d+) kbps, normalização de volume ativa, alvo de 1 arquivo$/, 'b.audioPlan', (m) => ({ bitrate: m[1] })],
  [/^Segmento (\d+)\/(\d+): ([\d.,]+)s a ([\d.,]+)s$/, 'b.segment', (m) => ({ index: m[1], total: m[2], start: m[3], end: m[4] })],
  [/^Cortando em keyframes a cada ([\d.,]+) s, sem recodificar\.$/, 'b.cuttingKeyframes', (m) => ({ seconds: m[1] })],
  [/^Imagem (\d+)\/(\d+) já pronta: (.+)$/, 'b.imageReady', (m) => ({ index: m[1], total: m[2], name: m[3] })],
  [/^Imagem (\d+)\/(\d+): (.+)$/, 'b.imageProgress', (m) => ({ index: m[1], total: m[2], name: m[3] })],
  [/^Tentativa (\d+), pass 2\/2: codificando saída\.{0,3}$/, 'b.pass2', (m) => ({ attempt: m[1] })],
  [/^Tentativa (\d+): codificando em 1 passada\.{0,3}$/, 'b.pass1', (m) => ({ attempt: m[1] })],
  [/^(\d+)\/(\d+) enviado$/, 'b.tgSentOne', (m) => ({ index: m[1], total: m[2] })],
  [/^(\d+) de (\d+) arquivos enviados em ([\d.,]+)s\.$/, 'b.tgDone', (m) => ({ sent: m[1], total: m[2], seconds: m[3] })],
  [/^Pasta não encontrada: (.+)$/, 'b.folderNotFound', (m) => ({ path: m[1] })],
  [/^Não foi possível limpar o log: (.+)$/, 'b.logClear', (m) => ({ detail: m[1] })],
  [/^Não foi possível ler o disco: (.+)$/, 'b.diskRead', (m) => ({ detail: m[1] })],
  [/^Caminho não encontrado: (.+)$/, 'b.pathNotFound', (m) => ({ path: m[1] })],
  [/^Não foi possível abrir a pasta: (.+)$/, 'b.openFolder', (m) => ({ detail: m[1] })],
  [/^Falha ao calcular SHA-256: (.+)$/, 'b.hashFailed', (m) => ({ detail: m[1] })],
  [/^Não foi possível gravar (.+?): (.+)$/, 'b.writeFailed', (m) => ({ path: m[1], detail: m[2] })],
  [/^Falha ao reler as partes: (.+)$/, 'b.rereadFailed', (m) => ({ detail: m[1] })],
  [/^Parte ausente na releitura: (.+)$/, 'b.partMissing', (m) => ({ name: m[1] })],
  [/^A parte (.+) não confere na releitura\. O arquivo pode estar corrompido\.$/, 'b.partMismatch', (m) => ({ name: m[1] })],
  [/^Manifesto não encontrado em (.+)\. Gere os checksums ao concluir um job\.$/, 'b.manifestMissing', (m) => ({ path: m[1] })],
  [/^Manifesto inválido: (.+)$/, 'b.manifestInvalid', (m) => ({ detail: m[1] })],
  [/^Não foi possível gravar fit4gb\.perf\.json: (.+)$/, 'b.perfWrite', (m) => ({ detail: m[1] })],
  [/^Não foi possível criar o arquivo de teste: (.+)$/, 'b.perfTestCreate', (m) => ({ detail: m[1] })],
  [/^Falha ao escrever o arquivo de teste: (.+)$/, 'b.perfTestWrite', (m) => ({ detail: m[1] })],
  [/^Falha ao ler o arquivo de teste: (.+)$/, 'b.perfTestRead', (m) => ({ detail: m[1] })],
  [/^Não foi possível ler (.+?): (.+)$/, 'b.readFailed', (m) => ({ path: m[1], detail: m[2] })],
  [/^Não foi possível criar a pasta de saída: (.+)$/, 'b.outputDirCreate', (m) => ({ detail: m[1] })],
  [/^O caminho de saída não é uma pasta: (.+)$/, 'b.outputDirNotDir', (m) => ({ path: m[1] })],
  [/^Sem permissão de escrita em (.+?): (.+)$/, 'b.outputDirNoWrite', (m) => ({ path: m[1], detail: m[2] })],
  [/^Espaço insuficiente em (.+?): o job precisa de cerca de (.+?) GB livres e há (.+?) GB\.[\s\S]*$/, 'b.noSpace', (m) => ({ path: m[1], need: m[2], free: m[3] })],
  [/^Falha de rede ao falar com o Telegram: (.+)$/, 'b.tgNetwork', (m) => ({ detail: m[1] })],
  [/^Resposta inválida do Telegram: (.+)$/, 'b.tgInvalidResponse', (m) => ({ detail: m[1] })],
  [/^Telegram: (.+)$/, 'b.tgRefused', (m) => ({ detail: m[1] })],
  [/^Arquivo não encontrado: (.+)$/, 'b.fileMissing', (m) => ({ detail: m[1] })],
  [/^O arquivo tem (.+?) GB e o Bot API aceita até (.+?) GB\.[\s\S]*$/, 'b.tgFileTooBig', (m) => ({ file: m[1], limit: m[2] })],
  [/^Não foi possível abrir o arquivo: (.+)$/, 'b.tgOpenFile', (m) => ({ detail: m[1] })],
  [/^Destino @(.+) não encontrado\.$/, 'b.tgTargetNotFound', (m) => ({ username: m[1] })],
  [/^(.+) tem (.+?) GB e passa do limite de 4 GB por arquivo\.$/, 'b.tgMtprotoTooBig', (m) => ({ name: m[1], size: m[2] })],
  [/^Falha no envio de (.+?): (.+)$/, 'b.tgUploadFailed', (m) => ({ name: m[1], detail: m[2] })],
  [/^A saída não coube em 3,98 GB após (\d+) tentativas\. Último tamanho: (.+?) GB\.$/, 'b.outputTooBig', (m) => ({ attempts: m[1], size: m[2] })],
  [/^A parte (.+) passou de 3,98 GB\.[\s\S]*$/, 'b.partTooBig', (m) => ({ name: m[1] })],
  [/^FFmpeg não converteu a imagem (.+)\.$/, 'b.imageConvertFailed', (m) => ({ name: m[1] })],
  [/^Saída não encontrada: (.+)$/, 'b.outputMissing', (m) => ({ detail: m[1] })],
  [/^Saída vazia: (.+)$/, 'b.outputEmpty', (m) => ({ path: m[1] })],
  [/^Parte acima de 3,98 GB: (.+)$/, 'b.partOverCeiling', (m) => ({ path: m[1] })],
  [/^Não foi possível abrir (.+?): (.+)$/, 'b.openFailed', (m) => ({ path: m[1], detail: m[2] })],
  [/^FFprobe não abriu a saída: (.+)$/, 'b.probeOutput', (m) => ({ detail: m[1] })],
  [/^erro: (.+)$/, 'b.errorPrefix', (m) => ({ detail: m[1] })],
];

/** Matches a backend string and returns it translated, or null when unknown. */
function matchBackend(text: string): string | null {
  const trimmed = text.trim();
  const phaseKey = BACKEND_PHASES[trimmed];
  if (phaseKey) return t(phaseKey);
  const exactKey = BACKEND_EXACT[trimmed];
  if (exactKey) return t(exactKey);
  for (const [pattern, key, params] of BACKEND_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) return t(key, params(match));
  }
  return null;
}

const PORTUGUESE_HINT = /[ãõçáéíóúâêô]|\b(não|falha|erro|arquivo|pasta|caminho|permissão|saída|imagem|enviado)\b/i;

/**
 * Backend events carry free text in Portuguese. Known phases, messages and errors
 * are translated; unmatched Portuguese text becomes a generic line so the
 * interface never mixes languages.
 */
export function localizeBackend(text: string): string {
  return matchBackend(text) ?? (PORTUGUESE_HINT.test(text) ? t('progress.working') : text);
}

/** Translates an error raised by a backend command, with a safe generic fallback. */
export function translateBackendError(raw: string): string {
  return matchBackend(raw) ?? (PORTUGUESE_HINT.test(raw) ? t('error.unexpected') : raw);
}

export function errorText(error: unknown): string {
  return translateBackendError(String((error as Error)?.message ?? error));
}
