import type { AnalyzerInsights, StatusLevel, TelemetrySnapshot } from '../types';
import {
  ChristmasTreeArt,
  CpuIcon,
  GiftBoxArt,
  HollyArt,
  LockIcon,
  MemoryIcon,
  SnowCapTrim,
  SnowflakeWatermark,
  StockingArt,
  WarningTriangleIcon,
} from './FestiveArt';

interface CardsProps {
  telemetry: TelemetrySnapshot | null;
  insights: AnalyzerInsights;
}

const STATUS_STYLES: Record<StatusLevel, { pill: string; card: string; bar: string }> = {
  OK: {
    pill: 'bg-[#087A4B] text-[#F4FFF9] shadow-[0_2px_6px_rgba(8,122,75,0.3)]',
    card: 'aura-parchment-card',
    bar: 'bg-gradient-to-r from-[#0A6C43] to-[#1FA368]',
  },
  WARNING: {
    pill: 'bg-[#FFAA22] text-[#17213A] shadow-[0_2px_6px_rgba(255,170,34,0.35)]',
    card: 'aura-parchment-card-warning',
    bar: 'bg-gradient-to-r from-[#E08A00] to-[#FFBA3D]',
  },
  CRITICAL: {
    pill: 'bg-[#D92332] text-[#FFF5F5] shadow-[0_2px_8px_rgba(217,35,50,0.4)]',
    card: 'aura-parchment-card-critical',
    bar: 'bg-gradient-to-r from-[#B81624] to-[#EE3B4B]',
  },
};

function StatusPill({ status }: { status: StatusLevel }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${STATUS_STYLES[status].pill}`}
    >
      {status}
    </span>
  );
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function formatMb(mb: number): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(1)} GB`;
  }
  return `${mb.toFixed(0)} MB`;
}

function getCpuStatus(telemetry: TelemetrySnapshot | null, insights: AnalyzerInsights): StatusLevel {
  if (insights.scheduling && insights.scheduling.count > 0) {
    return 'WARNING';
  }
  if (!telemetry) return 'OK';
  if (telemetry.cpu.percent >= 90) return 'CRITICAL';
  if (telemetry.cpu.percent >= 70) return 'WARNING';
  return 'OK';
}

function getLocksStatus(telemetry: TelemetrySnapshot | null, insights: AnalyzerInsights): StatusLevel {
  const count = telemetry?.locks.contended_flocks ?? insights.locks?.count ?? 0;
  if (count >= 2) return 'CRITICAL';
  if (count === 1) return 'WARNING';
  return 'OK';
}

function getDeadlockStatus(
  telemetry: TelemetrySnapshot | null,
  insights: AnalyzerInsights
): StatusLevel {
  const dl = insights.deadlock;
  if (dl) {
    if (dl.has_cycle) return 'CRITICAL';
    if (dl.banker && !dl.banker.safe) return 'WARNING';
    return 'OK';
  }
  if (telemetry && telemetry.locks.contended_flocks >= 2) {
    return 'WARNING';
  }
  return 'OK';
}

function getMemoryStatus(
  telemetry: TelemetrySnapshot | null,
  insights: AnalyzerInsights
): StatusLevel {
  if (insights.memory) {
    return insights.memory.level;
  }
  if (!telemetry) return 'OK';
  const availPct =
    telemetry.memory.total_mb > 0
      ? (telemetry.memory.available_mb / telemetry.memory.total_mb) * 100
      : 100 - telemetry.memory.percent;

  if (availPct < 10 || telemetry.memory.swap_percent > 50) return 'CRITICAL';
  if (availPct < 25 || telemetry.memory.swap_percent > 10) return 'WARNING';
  return 'OK';
}

function CardWatermarks({ variant }: { variant: 1 | 2 | 3 | 4 }) {
  const positions =
    variant === 1
      ? [
          { className: 'right-14 top-7 h-7 w-7 opacity-25' },
          { className: 'right-4 top-12 h-5 w-5 opacity-18' },
        ]
      : variant === 2
        ? [
            { className: 'right-16 top-7 h-8 w-8 opacity-25' },
            { className: 'right-5 top-14 h-5 w-5 opacity-18' },
          ]
        : variant === 3
          ? [
              { className: 'right-24 top-16 h-8 w-8 opacity-25' },
              { className: 'right-14 top-8 h-5 w-5 opacity-15' },
            ]
          : [
              { className: 'right-16 top-7 h-8 w-8 opacity-25' },
              { className: 'right-5 top-12 h-5 w-5 opacity-18' },
            ];

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl" aria-hidden="true">
      {positions.map((pos, idx) => (
        <SnowflakeWatermark key={idx} className={`absolute ${pos.className}`} />
      ))}
    </div>
  );
}

export function Cards({ telemetry, insights }: CardsProps) {
  const cpuStatus = getCpuStatus(telemetry, insights);
  const locksStatus = getLocksStatus(telemetry, insights);
  const deadlockStatus = getDeadlockStatus(telemetry, insights);
  const memoryStatus = getMemoryStatus(telemetry, insights);

  const availPct =
    telemetry && telemetry.memory.total_mb > 0
      ? (telemetry.memory.available_mb / telemetry.memory.total_mb) * 100
      : null;

  const deadlock = insights.deadlock;
  const bankerDemo = deadlock?.banker ?? null;
  const firstPair = insights.scheduling?.pairs[0] ?? null;
  const firstLock = insights.locks?.contentions[0] ?? null;
  const topRss = insights.memory?.top_rss[0] ?? null;

  return (
    <section
      aria-label="Live OS telemetry"
      className="relative z-10 grid shrink-0 grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* Card 1: CPU SCHEDULING */}
      <article
        className={`relative flex min-h-[144px] flex-col justify-between rounded-2xl px-4 py-3 text-[#17213A] ${STATUS_STYLES[cpuStatus].card}`}
      >
        <SnowCapTrim side="left" size="card" />
        <SnowCapTrim side="right" size="card" />
        <CardWatermarks variant={1} />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold uppercase tracking-wide text-[#17213A]">
            <CpuIcon className="h-4.5 w-4.5 text-[#17213A]" />
            <span>CPU Scheduling</span>
          </h2>
          <StatusPill status={cpuStatus} />
        </div>

        <div className="relative z-10 mt-1.5 pr-16">
          <div className="flex items-baseline gap-2">
            <span className="text-[31px] font-black leading-none tracking-tight tabular-nums text-[#17213A]">
              {telemetry ? `${telemetry.cpu.percent.toFixed(1)}%` : '--'}
            </span>
            <span className="text-xs font-semibold text-[#3C4A68]">
              {telemetry ? `${telemetry.cpu.cores} cores` : 'sampling'}
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#24324D]/22">
            <div
              className={`h-full rounded-full transition-all duration-300 ${STATUS_STYLES[cpuStatus].bar}`}
              style={{ width: `${Math.max(telemetry ? 4 : 0, clampPct(telemetry?.cpu.percent ?? 0))}%` }}
            />
          </div>
        </div>

        <div className="relative z-10 mt-2 flex items-center justify-between gap-2 pr-14 text-[12px] font-semibold text-[#2B3854]">
          <span className="truncate">
            {firstPair
              ? `Starved PID ${firstPair.starved_pid} vs ${firstPair.hog_pid}`
              : insights.scheduling
                ? 'No starvation pairs'
                : 'Awaiting scan'}
          </span>
          <span className="shrink-0 tabular-nums text-[#2B3854]">
            {telemetry ? `${telemetry.processes.count} procs` : '--'}
          </span>
        </div>

        <ChristmasTreeArt className="pointer-events-none absolute right-2 bottom-1 z-10 h-[76px] w-[62px] drop-shadow-[0_4px_6px_rgba(23,33,58,0.22)]" />
      </article>

      {/* Card 2: FILE LOCKS */}
      <article
        className={`relative flex min-h-[144px] flex-col justify-between rounded-2xl px-4 py-3 text-[#17213A] ${STATUS_STYLES[locksStatus].card}`}
      >
        <SnowCapTrim side="left" size="card" />
        <SnowCapTrim side="right" size="card" />
        <CardWatermarks variant={2} />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold uppercase tracking-wide text-[#17213A]">
            <LockIcon className="h-4.5 w-4.5 text-[#17213A]" />
            <span>File Locks</span>
          </h2>
          <StatusPill status={locksStatus} />
        </div>

        <div className="relative z-10 mt-1.5 pr-16">
          <div className="flex items-baseline gap-2">
            <span className="text-[31px] font-black leading-none tracking-tight tabular-nums text-[#17213A]">
              {telemetry ? telemetry.locks.contended_flocks : '--'}
            </span>
            <span className="text-xs font-semibold text-[#3C4A68]">contended FLOCKs</span>
          </div>
          <p className="mt-2 truncate font-mono text-[11.5px] font-medium text-[#3C4A68]">
            {firstLock ? (firstLock.path ?? firstLock.lock_key) : '/proc/locks live poll (2s)'}
          </p>
        </div>

        <div className="relative z-10 mt-2 pr-16 text-[12px] font-semibold text-[#2B3854]">
          {firstLock ? (
            <div className="flex items-center justify-between gap-2 font-mono text-[11.5px]">
              <span className="truncate">
                H: {firstLock.holders.map((h) => h.pid).join(',') || 'none'}
              </span>
              <span className="truncate font-bold text-[#9A4E00]">
                W: {firstLock.waiters.map((w) => w.pid).join(',') || 'none'}
              </span>
            </div>
          ) : telemetry && telemetry.locks.contended_flocks > 0 ? (
            <span className="font-bold text-[#9A4E00]">Run lock scan for PIDs</span>
          ) : (
            <span>No blocked waiters</span>
          )}
        </div>

        <GiftBoxArt
          variant="card"
          className="pointer-events-none absolute right-2 bottom-1 z-10 h-[62px] w-[62px] drop-shadow-[0_4px_6px_rgba(23,33,58,0.22)]"
        />
      </article>

      {/* Card 3: DEADLOCK / BANKER */}
      <article
        className={`relative flex min-h-[144px] flex-col justify-between rounded-2xl px-4 py-3 text-[#17213A] ${STATUS_STYLES[deadlockStatus].card}`}
      >
        <SnowCapTrim side="left" size="card" />
        <SnowCapTrim side="right" size="card" />
        <CardWatermarks variant={3} />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold uppercase tracking-wide text-[#17213A]">
            <WarningTriangleIcon className="h-4.5 w-4.5" />
            <span>Deadlock / Banker</span>
          </h2>
          <StatusPill status={deadlockStatus} />
        </div>

        <div className="relative z-10 mt-1.5 pr-18">
          <div className="flex items-baseline gap-2">
            <span className="text-[25px] font-black leading-none tracking-tight text-[#17213A]">
              {deadlock
                ? deadlock.has_cycle
                  ? 'CYCLE FOUND'
                  : 'NO CYCLE'
                : 'STANDBY'}
            </span>
          </div>
          <p className="mt-2 truncate text-[11.5px] font-semibold text-[#3C4A68]">
            {deadlock?.victim_pid != null
              ? `Victim PID: ${deadlock.victim_pid}`
              : deadlock?.has_cycle
                ? 'No eligible victim'
                : telemetry && telemetry.locks.contended_flocks >= 2
                  ? `${telemetry.locks.contended_flocks} FLOCKs contending`
                  : 'RAG DFS + declared Banker'}
          </p>
        </div>

        <div className="relative z-10 mt-2 flex items-center justify-between gap-2 text-[12px] font-semibold text-[#2B3854]">
          <span>Banker (declared)</span>
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${
              bankerDemo
                ? bankerDemo.safe
                  ? 'bg-[#087A4B] text-[#F4FFF9]'
                  : 'bg-[#FFAA22] text-[#17213A] shadow-[0_2px_6px_rgba(255,170,34,0.35)]'
                : 'bg-[#24324D]/15 text-[#3C4A68]'
            }`}
          >
            {bankerDemo ? (bankerDemo.safe ? 'SAFE' : 'UNSAFE') : 'UNSCANNED'}
          </span>
        </div>

        <HollyArt className="pointer-events-none absolute right-2 top-[44px] z-10 h-[52px] w-[66px] drop-shadow-[0_3px_5px_rgba(23,33,58,0.2)]" />
      </article>

      {/* Card 4: MEMORY / SWAP */}
      <article
        className={`relative flex min-h-[144px] flex-col justify-between rounded-2xl px-4 py-3 text-[#17213A] ${STATUS_STYLES[memoryStatus].card}`}
      >
        <SnowCapTrim side="left" size="card" />
        <SnowCapTrim side="right" size="card" />
        <CardWatermarks variant={4} />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold uppercase tracking-wide text-[#17213A]">
            <MemoryIcon className="h-4.5 w-4.5 text-[#17213A]" />
            <span>Memory / Swap</span>
          </h2>
          <StatusPill status={memoryStatus} />
        </div>

        <div className="relative z-10 mt-1.5 pr-16">
          <div className="flex items-baseline gap-2">
            <span className="text-[31px] font-black leading-none tracking-tight tabular-nums text-[#17213A]">
              {telemetry ? `${telemetry.memory.percent.toFixed(1)}%` : '--'}
            </span>
            <span className="text-xs font-semibold text-[#3C4A68]">
              {availPct !== null ? `${availPct.toFixed(0)}% free` : 'sampling'}
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#24324D]/22">
            <div
              className={`h-full rounded-full transition-all duration-300 ${STATUS_STYLES[memoryStatus].bar}`}
              style={{ width: `${clampPct(telemetry?.memory.percent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="relative z-10 mt-2 flex items-center justify-between gap-2 pr-14 text-[12px] font-semibold text-[#2B3854]">
          <span className="truncate tabular-nums">
            {telemetry
              ? `${formatMb(telemetry.memory.available_mb)} / ${formatMb(telemetry.memory.total_mb)}`
              : topRss
                ? `Top: ${topRss.name} (${topRss.rss_mb.toFixed(0)} MB)`
                : '--'}
          </span>
          <span className="shrink-0 tabular-nums">
            {telemetry ? `Swap ${telemetry.memory.swap_percent.toFixed(1)}%` : '--'}
          </span>
        </div>

        <StockingArt className="pointer-events-none absolute right-1.5 bottom-1 z-10 h-[76px] w-[60px] drop-shadow-[0_4px_6px_rgba(23,33,58,0.22)]" />
      </article>
    </section>
  );
}
