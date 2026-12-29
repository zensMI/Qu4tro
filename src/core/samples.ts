import { t } from '../i18n';
import { HistoryEntry, InputItem, inferFileKind } from './engine';

export interface SampleScenario {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  items: InputItem[];
}

export function getSampleScenarios(): SampleScenario[] {
  return [
  {
    id: 'video-4k-mkv',
    title: t('samples.video.title'),
    subtitle: t('samples.video.subtitle'),
    tag: 'Vídeo 4K',
    items: [
      {
        id: 'sample-vid-1',
        name: 'amazonia_expedicao_4k_master.mkv',
        path: '/Users/studio/Videos/amazonia_expedicao_4k_master.mkv',
        sizeMb: 9400,
        kind: 'video',
        fileCount: 1,
        durationSec: 5820, // 1h 37m
        codec: 'H.264 / PCM 24-bit',
        resolution: '3840×2160 · 30fps',
        bitrateKbps: 12920,
      },
    ],
  },
  {
    id: 'backup-folder-11gb',
    title: t('samples.folder.title'),
    subtitle: t('samples.folder.subtitle'),
    tag: 'Pasta mista',
    items: [
      {
        id: 'sample-dir-1',
        name: 'campanha_verao_2026_raw',
        path: '/Users/studio/Projetos/campanha_verao_2026_raw',
        sizeMb: 6840,
        kind: 'folder',
        isDirectory: true,
        fileCount: 22,
      },
      {
        id: 'sample-psd-2',
        name: 'key_visual_outdoor_300dpi.psd',
        path: '/Users/studio/Projetos/key_visual_outdoor_300dpi.psd',
        sizeMb: 3420,
        kind: 'other',
        fileCount: 1,
      },
      {
        id: 'sample-zip-3',
        name: 'fontes_e_briefing_final.zip',
        path: '/Users/studio/Projetos/fontes_e_briefing_final.zip',
        sizeMb: 1540,
        kind: 'archive',
        fileCount: 11,
      },
    ],
  },
  {
    id: 'podcast-wav-5gb',
    title: t('samples.podcast.title'),
    subtitle: t('samples.podcast.subtitle'),
    tag: 'Áudio WAV',
    items: [
      {
        id: 'sample-aud-1',
        name: 'episodio_084_master_96khz.wav',
        path: '/Users/studio/Audio/episodio_084_master_96khz.wav',
        sizeMb: 5120,
        kind: 'audio',
        fileCount: 1,
        durationSec: 11400, // 3h 10m
        codec: 'PCM WAV 24-bit · 96 kHz',
        bitrateKbps: 4608,
      },
    ],
  },
  ];
}

export const OUTPUT_FOLDER_PRESETS: string[] = [
  '~/Downloads/Fit4GB',
  '~/Desktop/Telegram-Ready',
  '~/Videos/Fit4GB-Export',
];

export const INITIAL_HISTORY_SEED: HistoryEntry[] = [
  {
    id: 'job_20261226_8c41',
    createdAt: Date.now() - 1000 * 60 * 60 * 5,
    completedAt: Date.now() - 1000 * 60 * 60 * 5 + 42000,
    status: 'completed',
    label: 'showreel_agencia_prores.mov',
    mode: 'fit',
    format: 'mp4',
    preset: 'balanced',
    outputDir: '~/Downloads/Fit4GB',
    inputMb: 7850,
    outputMb: 3820,
    partsCount: 1,
    finalPhase: 'Concluído',
    artifacts: [{ index: 1, filename: 'showreel_agencia_prores_fit4gb.mp4', estimatedMb: 3820 }],
  },
  {
    id: 'job_20261225_3e19',
    createdAt: Date.now() - 1000 * 60 * 60 * 22,
    completedAt: Date.now() - 1000 * 60 * 60 * 22 + 65000,
    status: 'completed',
    label: 'backup_fotos_casamento',
    mode: 'split',
    format: 'tar_zst',
    preset: 'fast',
    outputDir: '~/Desktop/Telegram-Ready',
    inputMb: 10240,
    outputMb: 9523,
    partsCount: 3,
    finalPhase: 'Concluído',
    artifacts: [
      { index: 1, filename: 'backup_fotos_casamento.tar.zst.001', estimatedMb: 3980 },
      { index: 2, filename: 'backup_fotos_casamento.tar.zst.002', estimatedMb: 3980 },
      { index: 3, filename: 'backup_fotos_casamento.tar.zst.003', estimatedMb: 1563 },
    ],
  },
];

export function filesToInputItems(fileList: FileList | File[]): InputItem[] {
  const arr = Array.from(fileList);
  return arr.map((file, idx) => {
    const kind = inferFileKind(file.name, false);
    // Preserve actual browser File byte size (minimum 0.1 MB for tiny test files)
    const sizeMb = Number(Math.max(0.1, file.size / (1000 * 1000)).toFixed(2));
    const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    return {
      id: `local-${Date.now()}-${idx}`,
      name: file.name,
      path: relativePath ? `~/${relativePath}` : `~/Selecionados/${file.name}`,
      sizeMb,
      kind,
      fileCount: 1,
      durationSec: kind === 'video' ? Math.max(120, Math.round(sizeMb * 0.6)) : kind === 'audio' ? Math.max(180, Math.round(sizeMb * 2.2)) : undefined,
      codec:
        kind === 'video'
          ? t('samples.codec.detected')
          : kind === 'audio'
          ? t('samples.codec.audio')
          : undefined,
    };
  });
}
