import { useEffect, useRef } from 'react';
import cottageCornerUrl from '../assets/cottage-corner.png';
import type { AuraEventEnvelope, LogEntry } from '../types';
import { SnowCapTrim, SnowOverlay } from './FestiveArt';

interface LogProps {
  entries: LogEntry[];
  activeRunId: string | null;
  isRunning: boolean;
  onClear: () => void;
}

const EVENT_BADGE_MAP: Record<string, string> = {
  thought: 'bg-[#0284C7] text-[#F0F9FF] shadow-[0_2px_8px_rgba(2,132,199,0.4)]',
  tool_call: 'bg-[#7C3AED] text-[#F5F3FF] shadow-[0_2px_8px_rgba(124,58,237,0.45)]',
  observation: 'bg-[#087A4B] text-[#ECFDF5] shadow-[0_2px_8px_rgba(8,122,75,0.45)]',
  confirm_required: 'bg-[#FFAA22] text-[#17213A] shadow-[0_2px_8px_rgba(255,170,34,0.4)]',
  final: 'bg-[#0D9488] text-[#F0FDFA] shadow-[0_2px_10px_rgba(13,148,136,0.45)]',
  error: 'bg-[#D92332] text-[#FFF1F2] shadow-[0_2px_10px_rgba(217,35,50,0.45)]',
  message: 'bg-[#334155] text-[#F1F5F9]',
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
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#B8C7E2]">
            {envelope.data.turn !== undefined && <span>turn {envelope.data.turn}</span>}
            {envelope.data.mode && (
              <span className="uppercase text-[#7DD3FC]">{envelope.data.mode}</span>
            )}
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#FFF0D8]">
            {envelope.data.message}
          </p>
        </div>
      );

    case 'tool_call':
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-[#FFF5E1]">
              {envelope.data.tool}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider ${
                envelope.data.tier === 'CONFIRM'
                  ? 'bg-[#FFAA22] text-[#17213A]'
                  : 'bg-[#087A4B] text-[#ECFDF5]'
              }`}
            >
              {envelope.data.tier}
            </span>
            {envelope.data.turn !== undefined && (
              <span className="font-mono text-xs text-[#C7D4EC]">
                turn {envelope.data.turn}
              </span>
            )}
          </div>
          <pre className="aura-scroll max-h-40 overflow-auto rounded-lg border border-[#E8CFA3]/16 bg-[#050E24]/78 px-3 py-2 font-mono text-xs leading-relaxed text-[#E9F0FB]">
            {formatJson(envelope.data.args)}
          </pre>
        </div>
      );

    case 'observation': {
      const ok = envelope.data.ok;
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-[#FFF5E1]">
              {envelope.data.tool ?? 'tool'}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider ${
                ok
                  ? 'bg-[#087A4B] text-[#ECFDF5]'
                  : 'bg-[#D92332] text-[#FFF1F2]'
              }`}
            >
              {ok ? 'OK' : 'FAILED / DENIED'}
            </span>
            {envelope.data.turn !== undefined && (
              <span className="font-mono text-xs text-[#C7D4EC]">
                turn {envelope.data.turn}
              </span>
            )}
          </div>
          <pre className="aura-scroll max-h-56 overflow-auto rounded-lg border border-[#E8CFA3]/16 bg-[#050E24]/78 px-3 py-2 font-mono text-xs leading-relaxed text-[#E9F0FB]">
            {formatJson(envelope.data.result)}
          </pre>
        </div>
      );
    }

    case 'confirm_required':
      return (
        <div className="space-y-1 text-sm text-[#FFF0D8]">
          <p className="font-semibold">
            Awaiting approval for{' '}
            <span className="font-mono text-[#FFCA66]">{envelope.data.tool}</span>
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
          <p className="text-xs text-[#FFDFA6]">{envelope.data.reason}</p>
        </div>
      );

    case 'final':
      return (
        <div className="space-y-1.5">
          <p className="whitespace-pre-wrap text-sm font-semibold leading-relaxed text-[#E6FFF5]">
            {envelope.data.summary}
          </p>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#7BE3B6]">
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
            <span className="font-mono text-xs font-bold text-[#FF9BA3]">
              {envelope.data.type}
            </span>
          )}
          <p className="whitespace-pre-wrap font-mono text-sm text-[#FFE4E6]">
            {envelope.data.error}
          </p>
        </div>
      );

    default:
      return (
        <pre className="aura-scroll max-h-40 overflow-auto rounded-lg border border-[#E8CFA3]/16 bg-[#050E24]/78 px-3 py-2 font-mono text-xs text-[#E9F0FB]">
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
      className="aura-glass-panel relative z-10 flex min-h-0 flex-1 flex-col rounded-2xl"
    >
      <SnowCapTrim side="left" size="panel" />
      <SnowCapTrim side="right" size="panel" />

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[15px]">
        {/* Header bar */}
        <div className="relative z-20 flex shrink-0 items-center justify-between border-b border-[#E8CFA3]/25 bg-[#091633]/88 px-4 py-2">
          <div className="flex items-center gap-3">
            <span
              className={`h-3.5 w-3.5 rounded-full bg-[#D92332] shadow-[0_0_10px_rgba(217,35,50,0.85)] ${
                isRunning ? 'animate-pulse' : ''
              }`}
              aria-hidden="true"
            />
            <h2 className="text-[13px] font-extrabold uppercase tracking-wider text-[#FFF0D8]">
              ReAct Event Stream
            </h2>
            {isRunning && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2EE59D]/60 bg-[#087A4B]/40 px-2 py-0.5 font-mono text-[10px] font-bold text-[#A7F3D0]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2EE59D]" />
                ACTIVE
              </span>
            )}
            {activeRunId && (
              <>
                <span className="hidden h-3.5 w-px bg-[#E8CFA3]/35 md:inline-block" aria-hidden="true" />
                <span className="hidden font-mono text-xs text-[#C7D4EC] md:inline">
                  run {activeRunId.slice(0, 12)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-xs tabular-nums text-[#E7EEF9]">
              {entries.length} {entries.length === 1 ? 'event' : 'events'}
            </span>
            <button
              type="button"
              disabled={entries.length === 0 || isRunning}
              onClick={onClear}
              className="rounded-full border border-[#E8CFA3]/50 bg-[#12264F]/85 px-3.5 py-1 text-xs font-semibold text-[#FFF0D8] transition hover:border-[#FFAA22]/80 hover:bg-[#193368] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Stream viewport with masked cozy cottage background */}
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <img
            src={cottageCornerUrl}
            alt=""
            aria-hidden="true"
            className="aura-cottage-mask pointer-events-none absolute right-0 bottom-0 z-0 max-h-[340px] w-[420px] max-w-[60%] select-none object-contain object-right-bottom opacity-82 sm:w-[490px] lg:w-[560px]"
          />
          <SnowOverlay density="panel" />

          <div
            ref={scrollContainerRef}
            className="aura-scroll relative z-10 h-full space-y-2.5 overflow-y-auto p-3.5"
          >
            {entries.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center pr-0 text-center lg:pr-44">
                <p className="text-sm font-semibold text-[#FFF0D8]">
                  Ready for diagnostic run
                </p>
                <p className="mt-1 max-w-md text-xs text-[#B8C7E2]">
                  Select a viva preset below or enter a goal. Harness events stream here in real time.
                </p>
              </div>
            ) : (
              entries.map((entry) => {
                const { event } = entry.envelope;
                const badgeClass = EVENT_BADGE_MAP[event] ?? EVENT_BADGE_MAP.message;
                const isFinal = event === 'final';
                const isError = event === 'error';
                const isConfirm = event === 'confirm_required';
                const rowClass = isFinal
                  ? 'border-[#2EE59D]/45 bg-[#062622]/75'
                  : isError
                    ? 'border-[#D92332]/55 bg-[#2B0E18]/78'
                    : isConfirm
                      ? 'border-[#FFAA22]/55 bg-[#2A1D08]/75'
                      : 'border-[#E8CFA3]/20 bg-[#081533]/68';

                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl border px-3.5 py-2.5 backdrop-blur-[1px] ${rowClass}`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-extrabold uppercase tracking-wider ${badgeClass}`}
                      >
                        {event}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#DCE6F5]">
                        {formatTime(entry.receivedAt)}
                      </span>
                    </div>
                    {renderBody(entry.envelope)}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
