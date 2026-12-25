import { useEffect, useRef } from 'react';
import type { AuraEventEnvelope, LogEntry } from '../types';

interface LogProps {
  entries: LogEntry[];
  activeRunId: string | null;
  isRunning: boolean;
  onClear: () => void;
}

const EVENT_BADGE_MAP: Record<string, string> = {
  thought: 'border-sky-400/50 bg-sky-500/15 text-sky-200',
  tool_call: 'border-violet-400/50 bg-violet-500/15 text-violet-200',
  observation: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  confirm_required: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  final: 'border-emerald-300/80 bg-emerald-500/25 text-emerald-100',
  error: 'border-rose-400/80 bg-rose-500/25 text-rose-100',
  message: 'border-slate-500 bg-slate-700/40 text-slate-200',
};

function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

function formatJson(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function renderBody(envelope: AuraEventEnvelope) {
  switch (envelope.event) {
    case 'thought':
      return (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
            {envelope.data.turn !== undefined && <span>turn {envelope.data.turn}</span>}
            {envelope.data.mode && (
              <span className="uppercase text-sky-300">{envelope.data.mode}</span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-slate-100 whitespace-pre-wrap">
            {envelope.data.message}
          </p>
        </div>
      );

    case 'tool_call':
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-violet-200">
              {envelope.data.tool}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-wider ${
                envelope.data.tier === 'CONFIRM'
                  ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                  : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
              }`}
            >
              {envelope.data.tier}
            </span>
            {envelope.data.turn !== undefined && (
              <span className="font-mono text-[11px] text-slate-400">
                turn {envelope.data.turn}
              </span>
            )}
          </div>
          <pre className="aura-scroll max-h-40 overflow-auto rounded-md border border-slate-800 bg-slate-950/90 p-2 font-mono text-xs text-slate-200">
            {formatJson(envelope.data.args)}
          </pre>
        </div>
      );

    case 'observation': {
      const ok = envelope.data.ok;
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-slate-100">
              {envelope.data.tool ?? 'tool'}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                ok
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-400/60 bg-rose-500/20 text-rose-200'
              }`}
            >
              {ok ? 'OK' : 'FAILED / DENIED'}
            </span>
            {envelope.data.turn !== undefined && (
              <span className="font-mono text-[11px] text-slate-400">
                turn {envelope.data.turn}
              </span>
            )}
          </div>
          <pre className="aura-scroll max-h-56 overflow-auto rounded-md border border-slate-800 bg-slate-950/90 p-2 font-mono text-xs leading-relaxed text-slate-200">
            {formatJson(envelope.data.result)}
          </pre>
        </div>
      );
    }

    case 'confirm_required':
      return (
        <div className="space-y-1 text-sm text-amber-100">
          <p className="font-semibold">
            Awaiting approval for{' '}
            <span className="font-mono text-amber-300">{envelope.data.tool}</span>
            {envelope.data.pid !== null ? (
              <>
                {' '}
                on PID <span className="font-mono text-white">{envelope.data.pid}</span> (
                <span className="font-mono">{envelope.data.name}</span>)
              </>
            ) : (
              <>
                {' '}
                (<span className="font-mono">{envelope.data.name}</span>)
              </>
            )}
          </p>
          <p className="text-xs text-amber-200/90">{envelope.data.reason}</p>
        </div>
      );

    case 'final':
      return (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold leading-relaxed text-emerald-100 whitespace-pre-wrap">
            {envelope.data.summary}
          </p>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-emerald-300/90">
            <span>mode: {envelope.data.mode.toUpperCase()}</span>
            {envelope.data.turns !== undefined && <span>turns: {envelope.data.turns}</span>}
            {envelope.data.route && <span>route: {envelope.data.route}</span>}
            {envelope.data.reason && <span>reason: {envelope.data.reason}</span>}
          </div>
        </div>
      );

    case 'error':
      return (
        <div className="space-y-1">
          {envelope.data.type && (
            <span className="font-mono text-xs font-bold text-rose-300">
              {envelope.data.type}
            </span>
          )}
          <p className="font-mono text-sm text-rose-100 whitespace-pre-wrap">
            {envelope.data.error}
          </p>
        </div>
      );

    default:
      return (
        <pre className="aura-scroll max-h-40 overflow-auto rounded-md border border-slate-800 bg-slate-950/90 p-2 font-mono text-xs text-slate-200">
          {formatJson(envelope.data)}
        </pre>
      );
  }
}

export function Log({ entries, activeRunId, isRunning, onClear }: LogProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries]);

  return (
    <section
      aria-label="ReAct event stream"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-slate-900/80"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900/95 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            ReAct Event Stream
          </h2>
          {isRunning && (
            <span className="inline-flex items-center gap-1.5 rounded border border-cyan-400/50 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300" />
              ACTIVE
            </span>
          )}
          {activeRunId && (
            <span className="hidden font-mono text-[11px] text-slate-400 md:inline">
              run {activeRunId.slice(0, 12)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] tabular-nums text-slate-400">
            {entries.length} {entries.length === 1 ? 'event' : 'events'}
          </span>
          <button
            type="button"
            disabled={entries.length === 0 || isRunning}
            onClick={onClear}
            className="rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear
          </button>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="aura-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto p-4"
      >
        {entries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-slate-300">
              Ready for diagnostic run
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Select a viva preset below or enter a goal. Harness events stream here in real time.
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            const { event } = entry.envelope;
            const badgeClass =
              EVENT_BADGE_MAP[event] ?? EVENT_BADGE_MAP.message;
            const isFinal = event === 'final';
            const isError = event === 'error';
            const isConfirm = event === 'confirm_required';
            const rowClass = isFinal
              ? 'border-emerald-500/60 bg-emerald-950/35'
              : isError
                ? 'border-rose-500/60 bg-rose-950/35'
                : isConfirm
                  ? 'border-amber-500/60 bg-amber-950/25'
                  : 'border-slate-800 bg-slate-950/55';

            return (
              <div
                key={entry.id}
                className={`rounded-lg border p-3 ${rowClass}`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider ${badgeClass}`}
                  >
                    {event}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {formatTime(entry.receivedAt)}
                  </span>
                </div>
                {renderBody(entry.envelope)}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
