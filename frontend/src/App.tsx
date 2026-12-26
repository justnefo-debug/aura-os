import { useCallback, useEffect, useRef, useState } from 'react';
import skyBackdropUrl from './assets/sky-backdrop.png';
import { Badge } from './components/Badge';
import { Cards } from './components/Cards';
import { CommandBar } from './components/CommandBar';
import { ConfirmModal } from './components/ConfirmModal';
import {
  GiftBoxArt,
  PhoenixLogo,
  SnowDriftBottom,
  SnowOverlay,
} from './components/FestiveArt';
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

export function App() {
  const bridge = window.aura;
  const bridgeAvailable = bridge !== undefined;

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [insights, setInsights] = useState<AnalyzerInsights>(EMPTY_INSIGHTS);
  const [mode, setMode] = useState<HudMode>(bridgeAvailable ? 'LIVE' : 'OFFLINE');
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
          setMode(envelope.data.message.includes('AURA_MODE=mock') ? 'MOCK' : 'OFFLINE');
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
    <div className="relative flex h-screen flex-col gap-3 overflow-hidden bg-[#07132F] px-5 pt-2.5 pb-3.5 text-[#FFF0D8]">
      {/* Layer 0: Layered winter-night sky backdrop */}
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        style={{
          background:
            'linear-gradient(180deg, #06112C 0%, #0B1938 24%, #081533 62%, #07132F 100%)',
        }}
        aria-hidden="true"
      >
        {/* Flanking mountain & pine horizon */}
        <img
          src={skyBackdropUrl}
          alt=""
          className="aura-sky-horizon-mask absolute inset-x-0 top-0 h-[250px] w-full select-none object-cover object-[50%_38%] opacity-70"
        />

        {/* Top-center glowing moon & Santa sleigh vignette */}
        <div className="aura-moon-mask absolute top-0 left-1/2 h-[142px] w-[580px] max-w-full -translate-x-1/2 overflow-hidden">
          <img
            src={skyBackdropUrl}
            alt=""
            className="h-full w-full select-none object-cover object-[50%_6%]"
          />
        </div>

        {/* Lower midnight atmosphere + bottom painted snowdrift */}
        <img
          src={skyBackdropUrl}
          alt=""
          className="absolute inset-x-0 bottom-0 h-[120px] w-full select-none object-cover object-bottom opacity-85"
          style={{
            WebkitMaskImage:
              'linear-gradient(to top, rgba(0,0,0,1) 42%, rgba(0,0,0,0) 100%)',
            maskImage:
              'linear-gradient(to top, rgba(0,0,0,1) 42%, rgba(0,0,0,0) 100%)',
          }}
        />

        <SnowOverlay density="sky" />
        <SnowDriftBottom />
      </div>

      {/* Layer 1: Header row */}
      <header className="relative z-10 flex min-h-[82px] shrink-0 flex-wrap items-center justify-between gap-3 pt-1 pb-2">
        <div className="flex items-center gap-3">
          <PhoenixLogo className="h-12 w-12 shrink-0 drop-shadow-[0_4px_12px_rgba(255,216,138,0.35)]" />
          <div>
            <h1 className="text-[24px] font-black leading-tight tracking-tight text-[#FFF0D8] drop-shadow-[0_2px_8px_rgba(2,7,20,0.75)]">
              AURA OS
            </h1>
            <p className="text-xs font-medium tracking-wide text-[#D5E0F5] drop-shadow-[0_1px_4px_rgba(2,7,20,0.85)]">
              Autonomous Resource &amp; Diagnostics HUD
            </p>
          </div>
        </div>

        <Badge mode={mode} telemetryTimestamp={telemetry ? telemetry.timestamp : null} />
      </header>

      {/* Layer 2: Decorative horizon gifts resting right above Card 2/3 seam */}
      <div className="relative z-10 flex flex-col gap-3">
        <div
          className="pointer-events-none absolute -top-9 left-[54%] z-20 hidden -translate-x-1/2 lg:block"
          aria-hidden="true"
        >
          <GiftBoxArt
            variant="horizon"
            className="h-14 w-[74px] drop-shadow-[0_4px_8px_rgba(2,7,20,0.65)]"
          />
        </div>

        {/* Four Warm-Cream Diagnostic Cards */}
        <Cards telemetry={telemetry} insights={insights} />
      </div>

      {/* Central Hero: ReAct Event Stream Panel */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col pt-0.5">
        <Log
          entries={entries}
          activeRunId={activeRunId}
          isRunning={isRunning}
          onClear={handleClear}
        />
      </main>

      {/* Presets Row & Command Bar */}
      <CommandBar
        isRunning={isRunning}
        isSubmitting={isSubmitting}
        bridgeAvailable={bridgeAvailable}
        submitError={submitError}
        onSubmit={handleSubmit}
      />

      {/* Festive Safety Gate Confirmation Modal */}
      {pendingConfirm && (
        <ConfirmModal pending={pendingConfirm} onRespond={handleRespond} />
      )}
    </div>
  );
}
