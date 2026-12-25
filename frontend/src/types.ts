/**
 * Exact TypeScript definitions matching:
 * - backend/app.py (/telemetry, /runs, /runs/{id}/actions/{action_id}, SSE)
 * - backend/agent/loop.py, gate.py, fallback.py (SSE event data payloads)
 * - backend/tools/linux.py (analyzer observation result payloads)
 * - electron/main.js (IPC envelopes sent on aura:event and aura:telemetry)
 */

export type StatusLevel = 'OK' | 'WARNING' | 'CRITICAL';

export type HudMode = 'LIVE' | 'MOCK' | 'OFFLINE';

export type EventMode = 'live' | 'offline';

export type SafetyTier = 'AUTO' | 'CONFIRM';

export interface CpuTelemetry {
  percent: number;
  cores: number;
}

export interface MemoryTelemetry {
  percent: number;
  available_mb: number;
  total_mb: number;
  swap_percent: number;
}

export interface LocksTelemetry {
  contended_flocks: number;
}

export interface ProcessesTelemetry {
  count: number;
}

export interface TelemetrySnapshot {
  timestamp: number;
  cpu: CpuTelemetry;
  memory: MemoryTelemetry;
  locks: LocksTelemetry;
  processes: ProcessesTelemetry;
}

export interface RunSubmitResponse {
  run_id: string;
}

export interface ActionDecisionResponse {
  run_id: string;
  action_id: string;
  approved: boolean;
}

export interface ThoughtEventData {
  turn?: number;
  message: string;
  mode?: EventMode;
}

export interface ToolCallEventData {
  turn?: number;
  tool: string;
  args: Record<string, unknown>;
  tier: SafetyTier;
  mode?: EventMode;
}

export interface ObservationEventData {
  turn?: number;
  tool: string | null;
  result: Record<string, unknown> | string;
  ok: boolean;
  mode?: EventMode;
}

export interface ConfirmRequiredEventData {
  action_id: string;
  tool: string;
  pid: number | null;
  name: string;
  reason: string;
}

export interface FinalEventData {
  summary: string;
  mode: EventMode;
  turns?: number;
  route?: string | null;
  reason?: string;
}

export interface ErrorEventData {
  error: string;
  type?: string;
}

export type AuraEventEnvelope =
  | { runId: string | null; event: 'thought'; data: ThoughtEventData }
  | { runId: string | null; event: 'tool_call'; data: ToolCallEventData }
  | { runId: string | null; event: 'observation'; data: ObservationEventData }
  | { runId: string | null; event: 'confirm_required'; data: ConfirmRequiredEventData }
  | { runId: string | null; event: 'final'; data: FinalEventData }
  | { runId: string | null; event: 'error'; data: ErrorEventData }
  | { runId: string | null; event: 'message'; data: Record<string, unknown> };

export interface LogEntry {
  id: number;
  receivedAt: number;
  envelope: AuraEventEnvelope;
}

export interface PendingConfirmation {
  runId: string;
  actionId: string;
  tool: string;
  pid: number | null;
  name: string;
  reason: string;
  expiresAt: number;
}

/* Optional typed views for analyzer observation payloads (from backend/tools/linux.py) */

export interface StarvationPair {
  core: number;
  hog_pid: number;
  hog_name: string;
  hog_cpu_percent: number;
  hog_nice: number;
  starved_pid: number;
  starved_name: string;
  starved_cpu_percent: number;
  starved_nice: number;
  suggested_nice: number;
}

export interface SchedulingResult {
  sample_s: number;
  count: number;
  pairs: StarvationPair[];
}

export interface LockHolderOrWaiter {
  pid: number;
  mode: string;
  access: string;
}

export interface LockContentionEntry {
  lock_key: string;
  path: string | null;
  holders: LockHolderOrWaiter[];
  waiters: LockHolderOrWaiter[];
}

export interface LocksResult {
  count: number;
  contentions: LockContentionEntry[];
}

export interface DeadlockCandidate {
  pid: number;
  name: string;
  rss_mb: number;
  cpu_seconds: number;
  locks_held: number;
  cost: number;
  protected: boolean;
}

export interface BankerOutcome {
  safe: boolean;
  sequence: number[];
}

export interface DeadlockResult {
  has_cycle: boolean;
  cycle: string[];
  cycle_pids: number[];
  victim_pid: number | null;
  candidates: DeadlockCandidate[];
  banker?: BankerOutcome | null;
  banker_scenarios?: Record<string, BankerOutcome>;
  banker_source?: string;
}

export interface TopRssProcess {
  pid: number;
  name: string;
  rss_mb: number;
}

export interface MemoryAnalysisResult {
  level: StatusLevel;
  available_pct: number;
  swap_out_pages_per_s: number;
  major_faults_per_s: number;
  reasons: string[];
  top_rss: TopRssProcess[];
}

export interface AnalyzerInsights {
  scheduling: SchedulingResult | null;
  locks: LocksResult | null;
  deadlock: DeadlockResult | null;
  memory: MemoryAnalysisResult | null;
}

export const VIVA_PRESETS = [
  'Find the starved process on CPU 0 and fix it.',
  'Which processes hold file locks, and who is blocked?',
  'Detect any deadlock and recover.',
  'Check memory and kill the biggest consumer.',
] as const;
