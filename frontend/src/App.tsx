import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from './components/Badge';
import { Cards } from './components/Cards';
import { CommandBar } from './components/CommandBar';
import { ConfirmModal } from './components/ConfirmModal';
import { Log } from './components/Log';
import type {
  AnalyzerInsights,
  AuraEventEnvelope,
  DeadlockResult,
  HudMode,
  LocksResult,
  LogEntry,
  MemoryAnalysisResult,
  PendingConfirmation,
  SchedulingResult,
  TelemetrySnapshot,
} from './types';

const CONFIRM_TIMEOUT_MS = 60_000;
const MAX_LOG_ENTRIES = 300;

const EMPTY_INSIGHTS: AnalyzerInsights = {
  scheduling: null,
  locks: null,
  deadlock: null,
  memory: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function updateInsightsFromObservation(
  prev: AnalyzerInsights,
  tool: string | null,
  result: Record<string, unknown> | string
): AnalyzerInsights {
  if (!tool || !isRecord(result)) return prev;

  if (tool === 'analyze_scheduling' && Array.isArray(result.pairs)) {
    return { ...prev, scheduling: result as unknown as SchedulingResult };
  }
  if (tool === 'inspect_locks' && Array.isArray(result.contentions)) {
    return { ...prev, locks: result as unknown as LocksResult };
  }
  if (tool === 'check_deadlock' && typeof result.has_cycle === 'boolean') {
    return { ...prev, deadlock: result as unknown as DeadlockResult };
  }
  if (
    tool === 'analyze_memory' &&
    (result.level === 'OK' || result.level === 'WARNING' || result.level === 'CRITICAL')
  ) {
    return { ...prev, memory: result as unknown as MemoryAnalysisResult };
  }
  return prev;
}

function formatUpdatedAt(timestampSec: number): string {
  return new Date(timestampSec * 1000).toLocaleTimeString('en-GB', { hour12: false });
}

export function App() {
  const bridge = window.aura;
  const bridgeAvailable = bridge !== undefined;

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [insights, setInsights] = useState<AnalyzerInsights>(EMPTY_INSIGHTS);
  const [mode, setMode] = useState<HudMode>('LIVE');
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);

  const nextEntryIdRef = useRef(1);
  const activeRunIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeRunIdRef.current = activeRunId;
  }, [activeRunId]);

  useEffect(() => {
    if (!bridge) return;

    const unsubscribeTelemetry = bridge.onTelemetry((snapshot: TelemetrySnapshot) => {
      setTelemetry(snapshot);
    });

    const unsubscribeEvent = bridge.onEvent((envelope: AuraEventEnvelope) => {
      const entry: LogEntry = {
        id: nextEntryIdRef.current++,
        receivedAt: Date.now(),
        envelope,
      };
      setEntries((prev) => {
        const next = [...prev, entry];
        return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next;
      });

      const currentRunId = activeRunIdRef.current;

      if (envelope.event === 'thought') {
        if (envelope.data.mode === 'offline') {
          setMode(
            envelope.data.message.includes('AURA_MODE=mock') ? 'MOCK' : 'OFFLINE'
          );
        } else if (envelope.data.mode === 'live') {
          setMode('LIVE');
        }
        return;
      }

      if (envelope.event === 'tool_call') {
        if (envelope.data.mode === 'live') {
          setMode('LIVE');
        }
        return;
      }

      if (envelope.event === 'observation') {
        if (envelope.data.mode === 'live') {
          setMode('LIVE');
        }
        if (envelope.data.ok) {
          setInsights((prev) =>
            updateInsightsFromObservation(prev, envelope.data.tool, envelope.data.result)
          );
        }
        setPendingConfirm((prev) => {
          if (!prev) return null;
          if (prev.tool === envelope.data.tool && (!envelope.runId || envelope.runId === prev.runId)) {
            return null;
          }
          return prev;
        });
        return;
      }

      if (envelope.event === 'confirm_required') {
        const runId = envelope.runId ?? currentRunId;
        if (runId) {
          setPendingConfirm({
            runId,
            actionId: envelope.data.action_id,
            tool: envelope.data.tool,
            pid: envelope.data.pid,
            name: envelope.data.name,
            reason: envelope.data.reason,
            expiresAt: Date.now() + CONFIRM_TIMEOUT_MS,
          });
        }
        return;
      }

      if (envelope.event === 'final') {
        if (envelope.data.mode === 'offline') {
          setMode(envelope.data.reason === 'AURA_MODE=mock' ? 'MOCK' : 'OFFLINE');
        } else if (envelope.data.mode === 'live') {
          setMode('LIVE');
        }
        if (!envelope.runId || !currentRunId || envelope.runId === currentRunId) {
          setIsRunning(false);
          setPendingConfirm(null);
        }
        return;
      }

      if (envelope.event === 'error') {
        if (!envelope.runId || !currentRunId || envelope.runId === currentRunId) {
          setIsRunning(false);
          setPendingConfirm(null);
        }
      }
    });

    return () => {
      unsubscribeTelemetry();
      unsubscribeEvent();
    };
  }, [bridge]);

  const handleSubmit = useCallback(
    async (goal: string) => {
      if (!bridge) {
        setSubmitError('Electron IPC bridge unavailable (window.aura missing).');
        return;
      }
      setSubmitError(null);
      setIsSubmitting(true);
      setPendingConfirm(null);
      try {
        const res = await bridge.submit(goal);
        activeRunIdRef.current = res.run_id;
        setActiveRunId(res.run_id);
        setIsRunning(true);
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : String(err));
        setIsRunning(false);
      } finally {
        setIsSubmitting(false);
      }
    },
    [bridge]
  );

  const handleRespond = useCallback(
    async (approve: boolean) => {
      if (!bridge || !pendingConfirm) return;
      await bridge.respond(pendingConfirm.runId, pendingConfirm.actionId, approve);
      setPendingConfirm(null);
    },
    [bridge, pendingConfirm]
  );

  const handleClear = useCallback(() => {
    setEntries([]);
    setSubmitError(null);
  }, []);

  return (
    <div className="flex h-screen flex-col gap-3.5 overflow-hidden bg-[#090d16] px-5 py-4 text-slate-100">
      {/* Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 pb-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-400/60 bg-cyan-500/15 font-mono text-sm font-black text-cyan-300">
            AU
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-white">
              AURA OS
            </h1>
            <p className="text-xs text-slate-400">
              Autonomous Resource &amp; Diagnostics HUD
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="hidden items-center gap-2 font-mono text-xs text-slate-400 md:flex">
            <span
              className={`h-2 w-2 rounded-full ${
                telemetry ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
              aria-hidden="true"
            />
            <span>
              {telemetry
                ? `Telemetry ${formatUpdatedAt(telemetry.timestamp)}`
                : 'Waiting for telemetry'}
            </span>
          </div>
          <Badge mode={mode} />
        </div>
      </header>

      {/* Telemetry Cards */}
      <Cards telemetry={telemetry} insights={insights} />

      {/* Event Stream */}
      <main className="flex min-h-0 flex-1 flex-col">
        <Log
          entries={entries}
          activeRunId={activeRunId}
          isRunning={isRunning}
          onClear={handleClear}
        />
      </main>

      {/* Command Bar & Viva Presets */}
      <CommandBar
        isRunning={isRunning}
        isSubmitting={isSubmitting}
        bridgeAvailable={bridgeAvailable}
        submitError={submitError}
        onSubmit={handleSubmit}
      />

      {/* Safety Gate Confirmation Modal */}
      {pendingConfirm && (
        <ConfirmModal pending={pendingConfirm} onRespond={handleRespond} />
      )}
    </div>
  );
}
