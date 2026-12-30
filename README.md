# Vakum

App de mesa (Tauri 2 + React + Rust) para arquivos e mídia:
dividir, compactar, recomprimir e converter antes de compartilhar, enviar ou guardar.

## O que faz

- Divide pastas e arquivos em partes pequenas: ZIP64, 7z, tar.zst.
- Ajusta vídeo (H.264, H.265, AV1) e áudio (Opus, M4A) com um tamanho alvo.
- Converte imagens para WebP, AVIF ou JPEG.
- Divide vídeo sem recodificar, por keyframes ou por duração.
- Gera SHA-256 por parte e um manifesto `.manifest.json`.
- Retoma jobs interrompidos e registra o estado no SQLite.
- Envia as partes ao Telegram por Bot API ou conta (MTProto).

## Requisitos

- Node.js 20 ou mais novo.
- Rust estável.
- FFmpeg e FFprobe no PATH (o modo Ajustar precisa deles).
- Linux: `webkit2gtk-4.1`, `libappindicator3`, `librsvg2-dev`, `patchelf`.

## Desenvolvimento

```bash
npm install
npm run tauri dev
```

## Build

```bash
npm run tauri build
```

O build gera os pacotes da plataforma atual:

- Linux: `.deb`, `.AppImage` e `.rpm` em `src-tauri/target/release/bundle/`.
- Windows: `.msi` e `.exe` (NSIS).
- macOS: `.dmg` e `.app`.

Para gerar só um formato no Linux:

```bash
npm run tauri build -- --bundles deb
npm run tauri build -- --bundles appimage,rpm
```

## Instalar o .deb

```bash
sudo dpkg -i vakum_0.1.0_amd64.deb
```

## Primeira execução

1. Abra **Configurações** e confira a pasta de saída padrão.
2. Em **Desempenho e hardware**, clique em **Medir desempenho** e depois em
   **Usar sugestão** para ajustar threads e buffer.
3. Em **Telegram**, salve o token do bot e o chat de destino, ou entre com a
   conta para arquivos acima de 50 MB.
4. Arraste arquivos ou pastas para a janela.

## Estado dos jobs

Cada job grava um diário no SQLite. Se o app fechar no meio, a próxima abertura
mostra um aviso com **Retomar**. Lotes de imagens e segmentos de vídeo pulam as
partes já prontas; arquivamento recomeça do zero.

## Logs

O log de execução fica em `vakum.log`, na pasta onde o app roda.
