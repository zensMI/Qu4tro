import { useEffect, useState } from 'react';
import { Cpu, Gauge, ShieldCheck } from 'lucide-react';
import {
  hardwareInfo,
  perfSaveSettings,
  perfSettings,
  probeCacheClear,
  probeCacheCount,
  runBenchmark,
  type BenchmarkResult,
  type HardwareInfo,
  type PerfSettings,
} from '../lib/tauri';
import { errorText, formatDecimal, localizeBackend, useT } from '../i18n';
import { useFitStore } from '../store/useFitStore';

const DEFAULTS: PerfSettings = {
  buffer_mb: 8,
  cpu_threads: 0,
  nice_level: 0,
  gpu: false,
  retries: 2,
  checksums: true,
};

export function PerformanceSettings() {
  const outputDir = useFitStore((s) => s.defaultOutputDir);
  const [settings, setSettings] = useState<PerfSettings>(DEFAULTS);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [cacheCount, setCacheCount] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useT();

  useEffect(() => {
    let active = true;
    perfSettings()
      .then((value) => {
        if (active) setSettings(value);
      })
      .catch(() => {});
    hardwareInfo()
      .then((value) => {
        if (active) setHardware(value);
      })
      .catch(() => {});
    probeCacheCount()
      .then((value) => {
        if (active) setCacheCount(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const update = <K extends keyof PerfSettings>(key: K, value: PerfSettings[K]) =>
    setSettings((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const saved = await perfSaveSettings(settings);
      setSettings(saved);
      setStatus(t('perf.saved'));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const bench = async () => {
    setBusy(true);
    setError(null);
    setStatus(t('perf.measuring'));
    try {
      const result = await runBenchmark(outputDir);
      setBenchmark(result);
      setStatus(null);
    } catch (e) {
      setStatus(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const clearCache = async () => {
    setError(null);
    try {
      const removed = await probeCacheClear();
      setCacheCount(0);
      setStatus(t('perf.cacheCleared', { count: removed }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const useSuggested = () => {
    if (!hardware) return;
    setSettings((prev) => ({
      ...prev,
      cpu_threads: hardware.suggested_threads,
      buffer_mb: hardware.suggested_buffer_mb,
    }));
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-center gap-2">
        <Cpu className="h-4 w-4 text-slate-500" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-slate-900">{t('perf.title')}</h3>
      </div>

      {hardware ? (
        <div className="mt-3 space-y-1 text-[11px] leading-relaxed text-slate-600">
          <p>
            {t('perf.hardware', {
              cpu: hardware.cpu_model,
              threads: hardware.logical_cores,
              cores: hardware.physical_cores,
              ram:
                hardware.ram_mb > 0
                  ? t('perf.ramSuffix', { size: Math.round(hardware.ram_mb / 1024) })
                  : '',
            })}
          </p>
          <p>
            {t('perf.gpu', {
              gpu:
                hardware.gpus.length > 0
                  ? hardware.gpus.join(', ')
                  : t('perf.notDetected'),
              encoders:
                hardware.hw_encoders.length > 0
                  ? hardware.hw_encoders.join(', ')
                  : t('debug.none'),
            })}
          </p>
          <p>
            {t('perf.suggestion', {
              preset: hardware.suggested_preset,
              threads: hardware.suggested_threads,
              buffer: hardware.suggested_buffer_mb,
            })}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-[11px] text-slate-500">{t('perf.reading')}</p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="text-[11px] font-medium text-slate-700">
          {t('perf.buffer')}
          <input
            type="number"
            min={1}
            max={64}
            value={settings.buffer_mb}
            onChange={(event) => update('buffer_mb', Number(event.target.value) || 1)}
            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0284C7] focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-medium text-slate-700">
          {t('perf.threads')}
          <input
            type="number"
            min={0}
            max={hardware?.logical_cores ?? 64}
            value={settings.cpu_threads}
            onChange={(event) => update('cpu_threads', Number(event.target.value) || 0)}
            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0284C7] focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-medium text-slate-700">
          {t('perf.nice')}
          <input
            type="number"
            min={0}
            max={19}
            value={settings.nice_level}
            onChange={(event) => update('nice_level', Number(event.target.value) || 0)}
            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0284C7] focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-medium text-slate-700">
          {t('perf.retries')}
          <input
            type="number"
            min={0}
            max={5}
            value={settings.retries}
            onChange={(event) => update('retries', Number(event.target.value) || 0)}
            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-[#0284C7] focus:outline-none"
          />
        </label>
      </div>

      <div className="mt-3 space-y-2">
        <label className="flex items-start gap-2 text-[11px] text-slate-700">
          <input
            type="checkbox"
            checked={settings.gpu}
            onChange={(event) => update('gpu', event.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 accent-[#0284C7]"
          />
          <span>{t('perf.gpuToggle')}</span>
        </label>
        <label className="flex items-start gap-2 text-[11px] text-slate-700">
          <input
            type="checkbox"
            checked={settings.checksums}
            onChange={(event) => update('checksums', event.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 accent-[#0284C7]"
          />
          <span>{t('perf.checksumsToggle')}</span>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0369A1] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {t('perf.save')}
        </button>
        <button
          type="button"
          onClick={() => void bench()}
          disabled={busy}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
          {t('perf.bench')}
        </button>
        <button
          type="button"
          onClick={useSuggested}
          disabled={!hardware}
          className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          {t('perf.useSuggested')}
        </button>
        <button
          type="button"
          onClick={() => void clearCache()}
          className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
        >
          {t('perf.clearCache')}
          {cacheCount != null ? ` (${cacheCount})` : ''}
        </button>
      </div>

      {benchmark && (
        <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
          {t('perf.benchResult', {
            write: formatDecimal(benchmark.disk_write_mbps, 0),
            read: formatDecimal(benchmark.disk_read_mbps, 0),
            ffmpeg:
              benchmark.ffmpeg_fps != null
                ? t('perf.benchFfmpeg', { fps: formatDecimal(benchmark.ffmpeg_fps, 1) })
                : t('perf.benchFfmpegFailed'),
            score: benchmark.score,
            suggestion: localizeBackend(benchmark.suggestion),
          })}
        </p>
      )}
      {status && (
        <p role="status" className="mt-2 text-[11px] text-slate-600">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-[11px] text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
