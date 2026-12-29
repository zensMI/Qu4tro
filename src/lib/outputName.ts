import { getBaseStem, type InputItem, type JobFormat } from '../core/engine';

const EXTENSIONS: Record<string, string> = {
  zip: 'zip',
  '7z': '7z',
  tar_zst: 'tar.zst',
  mp4: 'mp4',
  mkv: 'mkv',
  opus: 'opus',
  m4a: 'm4a',
  webp: 'webp',
  avif: 'avif',
  jpeg: 'jpg',
};

function today(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Applies the naming pattern. `{nome}` is the base name, `{data}` is today. */
export function buildOutputName(items: InputItem[], pattern: string): string {
  const stem = getBaseStem(items);
  const name = pattern
    .replace(/\{nome\}/g, stem)
    .replace(/\{data\}/g, today())
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim();
  return name.length > 0 ? name : stem;
}

export function outputExtension(format: JobFormat): string {
  return EXTENSIONS[format] ?? 'out';
}

export function previewOutputName(
  items: InputItem[],
  format: JobFormat,
  pattern: string
): string {
  return `${buildOutputName(items, pattern)}.${outputExtension(format)}`;
}
