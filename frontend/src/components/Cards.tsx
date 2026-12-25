import type { AnalyzerInsights, StatusLevel, TelemetrySnapshot } from '../types';

interface CardsProps {
  telemetry: TelemetrySnapshot | null;
  insights: AnalyzerInsights;
}

const STATUS_STYLES: Record<StatusLevel, { pill: string; border: string; bar: string }> = {
  OK: {
    pill: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300',
    border: 'border-slate-700/90',
    bar: 'bg-emerald-400',
  },
  WARNING: {
    pill: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
    border: 'border-amber-500/50',
    bar: 'bg-amber-400',
  },
  CRITICAL: {
    pill: 'border-rose-400/70 bg-rose-500/25 text-rose-200',
    border: 'border-rose-500/70',
    bar: 'bg-rose-400',
  },
};

function StatusPill({ status }: { status: StatusLevel }) {
  return (
    <span
      className={`rounded border px-2 py-0.5 font-mono text-[11px] font-bold tracking-wider ${STATUS_STYLES[status].pill}`}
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
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* CPU / Scheduling */}
      <article
        className={`flex flex-col justify-between rounded-xl border bg-slate-900/85 p-4 ${STATUS_STYLES[cpuStatus].border}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            CPU / Scheduling
          </h2>
          <StatusPill status={cpuStatus} />
        </div>

        <div className="mt-3">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-3xl font-extrabold tabular-nums text-white">
              {telemetry ? `${telemetry.cpu.percent.toFixed(1)}%` : '--'}
            </span>
            <span className="text-xs text-slate-400">
              {telemetry ? `${telemetry.cpu.cores} cores` : 'sampling'}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${STATUS_STYLES[cpuStatus].bar}`}
              style={{ width: `${clampPct(telemetry?.cpu.percent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-xs">
          <span className="truncate font-mono text-slate-300">
            {firstPair
              ? `Starved PID ${firstPair.starved_pid} vs ${firstPair.hog_pid}`
              : insights.scheduling
                ? 'No starvation pairs'
                : 'Awaiting scan'}
          </span>
          <span className="shrink-0 font-mono tabular-nums text-slate-400">
            {telemetry ? `${telemetry.processes.count} procs` : '--'}
          </span>
        </div>
      </article>

      {/* File Locks */}
      <article
        className={`flex flex-col justify-between rounded-xl border bg-slate-900/85 p-4 ${STATUS_STYLES[locksStatus].border}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            File Locks
          </h2>
          <StatusPill status={locksStatus} />
        </div>

        <div className="mt-3">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-3xl font-extrabold tabular-nums text-white">
              {telemetry ? telemetry.locks.contended_flocks : '--'}
            </span>
            <span className="text-xs text-slate-400">contended FLOCKs</span>
          </div>
          <p className="mt-2 truncate font-mono text-xs text-slate-400">
            {firstLock
              ? firstLock.path ?? firstLock.lock_key
              : '/proc/locks live poll (2s)'}
          </p>
        </div>

        <div className="mt-3 border-t border-slate-800 pt-2.5 text-xs font-mono text-slate-300">
          {firstLock ? (
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">
                H: {firstLock.holders.map((h) => h.pid).join(',') || 'none'}
              </span>
              <span className="truncate text-amber-300">
                W: {firstLock.waiters.map((w) => w.pid).join(',') || 'none'}
              </span>
            </div>
          ) : telemetry && telemetry.locks.contended_flocks > 0 ? (
            <span className="text-amber-300">Run lock scan for PIDs</span>
          ) : (
            <span className="text-slate-400">No blocked waiters</span>
          )}
        </div>
      </article>

      {/* Deadlock / Banker */}
      <article
        className={`flex flex-col justify-between rounded-xl border bg-slate-900/85 p-4 ${STATUS_STYLES[deadlockStatus].border}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Deadlock / Banker
          </h2>
          <StatusPill status={deadlockStatus} />
        </div>

        <div className="mt-3">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-2xl font-extrabold tracking-tight text-white">
              {deadlock
                ? deadlock.has_cycle
                  ? 'CYCLE FOUND'
                  : 'NO CYCLE'
                : 'STANDBY'}
            </span>
          </div>
          <p className="mt-2 truncate font-mono text-xs text-slate-400">
            {deadlock?.victim_pid != null
              ? `Victim PID: ${deadlock.victim_pid}`
              : deadlock?.has_cycle
                ? 'No eligible victim'
                : telemetry && telemetry.locks.contended_flocks >= 2
                  ? `${telemetry.locks.contended_flocks} FLOCKs contending`
                  : 'RAG DFS + declared Banker'}
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-xs font-mono">
          <span className="text-slate-400">Banker (declared)</span>
          <span
            className={
              bankerDemo
                ? bankerDemo.safe
                  ? 'font-bold text-emerald-300'
                  : 'font-bold text-amber-300'
                : 'text-slate-400'
            }
          >
            {bankerDemo ? (bankerDemo.safe ? 'SAFE' : 'UNSAFE') : 'UNSCANNED'}
          </span>
        </div>
      </article>

      {/* Memory / Swap */}
      <article
        className={`flex flex-col justify-between rounded-xl border bg-slate-900/85 p-4 ${STATUS_STYLES[memoryStatus].border}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Memory / Swap
          </h2>
          <StatusPill status={memoryStatus} />
        </div>

        <div className="mt-3">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-3xl font-extrabold tabular-nums text-white">
              {telemetry ? `${telemetry.memory.percent.toFixed(1)}%` : '--'}
            </span>
            <span className="font-mono text-xs text-slate-400">
              {availPct !== null ? `${availPct.toFixed(0)}% free` : 'sampling'}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${STATUS_STYLES[memoryStatus].bar}`}
              style={{ width: `${clampPct(telemetry?.memory.percent ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-xs font-mono">
          <span className="truncate text-slate-300">
            {telemetry
              ? `${formatMb(telemetry.memory.available_mb)} / ${formatMb(telemetry.memory.total_mb)}`
              : topRss
                ? `Top: ${topRss.name} (${topRss.rss_mb.toFixed(0)} MB)`
                : '--'}
          </span>
          <span className="shrink-0 tabular-nums text-slate-400">
            {telemetry
              ? `Swap ${telemetry.memory.swap_percent.toFixed(1)}%`
              : '--'}
          </span>
        </div>
      </article>
    </section>
  );
}
