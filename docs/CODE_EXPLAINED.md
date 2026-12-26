# AURA OS — Technical Code Walkthrough

This document traces the real request lifecycle end to end and provides a file-by-file reference of every source module in `backend/`, `electron/`, `frontend/src/`, `demo_scripts/`, `deploy/`, `tests/`, and `start.sh`, citing exact class, function, constant, and endpoint names verbatim from the repository.

---

## 1. End-to-End Request Lifecycle Trace

When a user clicks a preset or submits a goal (for example, *"Detect any deadlock and recover."*), the request traverses every security and execution boundary in this exact sequence:

```mermaid
sequenceDiagram
    participant UI as CommandBar.tsx / App.tsx
    participant Preload as electron/preload.js
    participant Main as electron/main.js
    participant API as backend/app.py
    participant Loop as backend/agent/loop.py
    participant LLM as llm.py / fallback.py
    participant Gate as backend/agent/gate.py
    participant Guard as backend/tools/guards.py
    participant Linux as backend/tools/linux.py
    participant Core as backend/core/*
    participant Modal as Log.tsx / ConfirmModal.tsx

    UI->>Preload: window.aura.submit(goal)
    Preload->>Main: ipcRenderer.invoke('aura:submit', goal)
    Main->>Main: validateGoal(goal)
    Main->>API: POST /runs {goal} (Header: X-Aura-Token)
    API->>API: _require_token() via hmac.compare_digest
    API-->>Main: 200 {run_id} (or 409 if active)
    Main->>API: GET /runs/{run_id}/events (SSE)
    API->>Loop: asyncio.create_task(_execute_run) -> run_agent()
    Loop->>LLM: complete_chat(messages, tools) [8s timeout]
    LLM-->>Loop: raw assistant_message (extra_content intact)
    Loop-->>API: emit('tool_call', ...)
    API-->>Main: SSE event: tool_call
    Main-->>Modal: aura:event -> Log.tsx
    Note over Loop,Core: AUTO tool (e.g., check_deadlock)
    Loop->>Linux: dispatch_tool() -> linux.check_deadlock()
    Linux->>Core: parse_proc_locks(), find_flock_contention(), detect_deadlock(), select_victim(), run_bankers_algorithm()
    Core-->>Linux: pure dataclasses / dict
    Linux->>Guard: _record_live_pid(tracker, pid, create_time)
    Linux-->>Loop: JSON observation dict
    Loop-->>API: emit('observation', ...) -> Cards.tsx & Log.tsx
    Note over Loop,Modal: CONFIRM tool (e.g., kill_process)
    Loop->>Gate: request_confirmation(tool, pid, name, reason)
    Gate-->>API: emit('confirm_required', action_id, ...)
    API-->>Main: SSE event: confirm_required
    Main-->>Modal: ConfirmModal.tsx (60s countdown)
    Modal->>Preload: window.aura.respond(runId, actionId, approve)
    Preload->>Main: ipcRenderer.invoke('aura:respond', ...)
    Main->>Main: validateId(), validateApprove()
    Main->>API: POST /runs/{run_id}/actions/{action_id} {approve}
    API->>Gate: gate.resolve(action_id, approve) [single-use]
    Gate-->>Loop: GateDecision(approved=True/False)
    Loop->>Guard: validate_target_pid() [RE-RUN after Approve!]
    Loop->>Linux: kill_process() [SIGTERM -> 3s -> SIGKILL]
    Linux-->>Loop: exit status dict
    Loop-->>API: emit('observation', ...) then emit('final', ...)
    API-->>Main: SSE event: final -> Log.tsx
```

### Step-by-Step Summary
1. **HUD Submission (`CommandBar.tsx` → `App.tsx`):** `handleSubmit()` or `handlePreset()` validates non-empty input and lock state, calls `window.aura.submit(goal)`, stores `activeRunId`, and sets `isRunning = true`.
2. **IPC Boundary (`electron/preload.js` → `electron/main.js`):** `ipcRenderer.invoke('aura:submit', goal)` runs `validateGoal()` (trimmed string, `1..2000` chars). `main.js` adds `X-Aura-Token` and sends `POST /runs` to `http://127.0.0.1:8765`, then opens the SSE stream with `subscribeRunEvents(runId)`.
3. **API Admission (`backend/app.py`):** `_require_token()` checks `X-Aura-Token` with `hmac.compare_digest`. `create_run()` rejects concurrent runs with `409`, creates a `RunSession`, retains up to `MAX_RETAINED_RUNS = 20`, and launches `_execute_run()` as an `asyncio.Task` with `collect_protected_pids()`.
4. **Reasoning (`backend/agent/loop.py` → `llm.py` / `fallback.py`):** `run_agent()` runs up to `MAX_TURNS = 6`. In `live` mode, `complete_chat()` calls `{base_url}/chat/completions` (`stream: False`, `timeout_s = 8.0`, no sampling parameters) and returns the raw assistant dict untouched to preserve Gemini 3 `tool_calls[].extra_content` thought signatures. On `mock` mode, `LLMError`, or `MAX_INVALID_OUTPUTS = 2`, execution switches to `run_offline_fallback()`.
5. **Validation & Safety Gate (`registry.py` → `gate.py`):** Tool arguments are validated against Pydantic v2 `_StrictModel` (`extra="forbid"`). Safety tier is read solely from `get_tool_tier()` (`TOOL_REGISTRY`). Blocked `(tool, pid)` pairs return `"denied by user"` immediately. `CONFIRM` tools pause in `ConfirmationGate.request_confirmation()` for up to `60.0s`.
6. **Guards, Adapters & Core (`guards.py` → `linux.py` → `backend/core/*`):** Analyzer tools read `/proc` and `psutil`, pass plain data structures into pure analyzers in `backend/core/`, and record observed PIDs plus `create_time` inside `RunPidTracker`. Before executing `renice_process` or `kill_process`, `validate_target_pid()` runs (and is explicitly re-run in `loop.py` and `fallback.py` after `CONFIRM` approval).
7. **SSE Return & UI Update (`app.py` → `main.js` → `App.tsx` → `Log.tsx` / `ConfirmModal.tsx`):** `RunSession.emit()` pushes events to all subscribed SSE queues. `subscribeRunEvents()` parses `event:` / `data:` frames and calls `sendToRenderer('aura:event', ...)`. `App.tsx` appends up to `300` entries to `Log.tsx`, updates `Cards.tsx` via `updateInsightsFromObservation()`, and opens `ConfirmModal.tsx` on `confirm_required`.

---

## 2. File-by-File Breakdown

### `backend/`

#### `backend/__init__.py`
Package marker for the `backend` Python module.

#### `backend/config.py`
- **Constants:** `REPO_ROOT`, `DEFAULT_LLM_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"`, `DEFAULT_LLM_MODEL = "gemini-3.5-flash-lite"`, `DEFAULT_MODE = "live"`, `DEFAULT_BANKER_PATH = REPO_ROOT / "demo_scripts" / "banker_state.json"`.
- **Symbols:** frozen dataclass `Settings`, function `load_settings()`.
- **Rationale:** Centralizes runtime configuration from environment variables (`AURA_TOKEN`, `AURA_LLM_BASE_URL`, `AURA_LLM_MODEL`, `AURA_LLM_KEY`, `AURA_MODE`, `AURA_BANKER_PATH`) with clean defaults and optional `AURA_BANKER_PATH` override for testing.

#### `backend/app.py`
- **Constants:** `PARENT_WATCHDOG_INTERVAL_S = 1.0`, `MAX_RETAINED_RUNS = 20`, `_PROC_LOCKS_PATH = Path("/proc/locks")`.
- **Models & State:** `CreateRunRequest` (`goal`, `1..2000`, `extra="forbid"`), `ActionDecisionRequest` (`approve: bool`, `extra="forbid"`), dataclass `RunSession` (`emit`, `finish`, `subscribe`, `unsubscribe`).
- **Helpers:** `_format_sse()`, `_default_parent_changed_handler()`, `_parent_pid_watchdog()`, `_collect_telemetry_snapshot()`, `_detect_electron_pid()`, `_require_token()`.
- **Factory & Endpoints (`create_app()`, module instance `app`):**
  - Docs disabled (`docs_url=None`, `redoc_url=None`, `openapi_url=None`), zero CORS middleware.
  - `GET /health` — returns `{status, mode, active_run_id}`.
  - `GET /telemetry` — runs `_collect_telemetry_snapshot()` in a worker thread (`cpu`, `memory`, `locks.contended_flocks`, `processes.count`).
  - `POST /runs` — returns `{"run_id": ...}` or `409` if a run is active.
  - `GET /runs/{run_id}/events` — SSE `StreamingResponse` with backlog replay (`Cache-Control: no-cache`, `X-Accel-Buffering: no`).
  - `POST /runs/{run_id}/actions/{action_id}` — resolves a pending `ConfirmationGate` Future once (`404` unknown run/action, `409` already resolved).
- **Rationale:** Fails closed on missing/unconfigured `AURA_TOKEN` (`401`) or mismatched token (`403` via `hmac.compare_digest`), replays SSE events so late subscribers miss nothing, and runs a parent-PID watchdog so orphaned FastAPI processes never hold port `8765`.

#### `backend/smoke.py`
- **Functions:** `_build_parser()`, `_build_tool_args()`, `main()`.
- **Rationale:** Guest-VM CLI smoke tester (`python -m backend.smoke <tool_name> [flags]`) that routes calls through `dispatch_tool()` and `collect_protected_pids()`, supporting `--seed-pid` for explicit action tests and printing indented JSON.

---

### `backend/core/` (100% Pure Python — AST-Enforced)

#### `backend/core/__init__.py`
Package marker for pure OS analyzers.

#### `backend/core/scheduling.py`
- **Constants:** `RUNNABLE_STATUSES = frozenset({"running", "runnable", "r"})`, `STARVED_CPU_MAX = 10.0`, `HOG_CPU_MIN = 70.0`, `MIN_NICE = 0`, `MAX_NICE = 19`.
- **Dataclasses:** `ProcessSample`, `StarvationPair`.
- **Function:** `analyze_scheduling(processes)` — groups processes where `len(proc.affinity) == 1` by core, identifies hogs (`cpu_percent >= 70.0`) and runnable starved processes (`cpu_percent <= 10.0`), pairs those with `hog.nice < starved.nice`, and sets `suggested_nice = max(0, min(19, hog.nice))`.
- **Rationale:** Models single-core starvation unambiguously and recommends a single clamped aging step.

#### `backend/core/sync.py`
- **Dataclasses:** `LockEntry`, `LockContention`.
- **Functions:** `parse_proc_locks(text)` (handles both `1: -> FLOCK ...` and `6:-> FLOCK ...`, validates 3-part `major:minor:inode` lock keys and integer PID), `find_flock_contention(text)` (keeps only `lock_type == "FLOCK"` grouped by `lock_key` with non-empty `waiters`).
- **Rationale:** Ignores uncontended locks and non-`FLOCK` entries (`POSIX`, `LEASE`, `OFDLCK`) so contention alerts stay exact and noise-free.

#### `backend/core/deadlock.py`
- **Constants:** `_WHITE = 0`, `_GRAY = 1`, `_BLACK = 2`.
- **Dataclasses:** `ProcessCost`, `DeadlockResult`.
- **Functions:**
  - `detect_deadlock(contentions)` — constructs sorted bipartite edges `pid:<w> -> res:<lock_key> -> pid:<h>` and detects cycles via 3-color DFS back-edge detection, extracting unique `cycle_pids`.
  - `select_victim(candidates, protected_pids=())` — excludes protected PIDs and minimizes `(rss_mb + 10.0 * cpu_seconds + 5.0 * locks_held, -create_time, pid)`.
  - `run_bankers_algorithm(available, allocation, max_matrix)` — validates dimensions and non-negative `Need = Max - Allocation`, iterates scanning by process index until fixed point, returns `{"safe": bool, "sequence": list[int]}`.
- **Rationale:** Combines deterministic graph cycle detection, predictable low-cost victim recovery (tie-breaking on youngest process), and textbook Banker's safety checking over declared matrices.

#### `backend/core/memory.py`
- **Constants:** `CRITICAL_AVAIL_PCT = 10.0`, `WARNING_AVAIL_PCT = 25.0`, `CRITICAL_SWAP_OUT_PER_S = 100.0`, `WARNING_MAJOR_FAULTS_PER_S = 100.0`, `WARNING_PROCESS_RAM_FRACTION = 0.20`.
- **Dataclasses:** `ProcessMemory`, `MemoryReport`.
- **Functions:** `parse_meminfo(text)`, `parse_vmstat(text)`, `analyze_memory(meminfo_kb, vmstat_before, vmstat_after, sample_s, processes, top_n=5)`.
- **Rationale:** Computes non-negative rate deltas (`swap_delta / sample_s`, `fault_delta / sample_s`), classifies `CRITICAL` > `WARNING` > `OK` with human-readable `reasons`, and always returns the top `top_n` RSS consumers sorted by `(-rss_mb, pid)`.

---

### `backend/tools/`

#### `backend/tools/__init__.py`
Package marker for tools and guards.

#### `backend/tools/guards.py`
- **Constants:** `PROTECTED_PROCESS_NAMES` (`gnome-shell`, `gnome-session-binary`, `xfwm4`, `xfce4-session`, `xfdesktop`, `lightdm`, `Xorg`, `systemd`, `dbus-daemon`, `pipewire`), `_SENSITIVE_ENV_VARS = ("AURA_LLM_KEY", "AURA_TOKEN")`, `_CREATE_TIME_TOLERANCE_S = 0.01`.
- **Classes:** `PidGuardError(PermissionError)`, `RunPidTracker` (`record`, `record_pid`, `get_create_time`, `contains`, `snapshot`, `clear`).
- **Functions:** `collect_protected_pids(electron_pid, fastapi_pid)`, `validate_target_pid(pid, tracker, protected_pids, current_uid)`, `safe_subprocess_env()`.
- **Rationale:** Central choke point preventing PID reuse, self-termination, cross-user kills, session crashes, and secret leakage to child processes.

#### `backend/tools/linux.py`
- **Constants:** `PROC_LOCKS_PATH`, `PROC_MEMINFO_PATH`, `PROC_VMSTAT_PATH`, `TMP_DIR`, `RENICE_BIN = "/usr/bin/renice"`, `SUBPROCESS_TIMEOUT_S = 5.0`, `KILL_WAIT_S = 3.0`, `KILL_FORCE_WAIT_S = 2.0`, `MAX_COMMAND_OUTPUT_BYTES = 4096`, `PRESET_COMMANDS`.
- **Internal Helpers:** `_truncate_utf8()`, `_normalize_lock_key()`, `_dev_major_minor()`, `_resolve_lock_paths_from_tmp()`, `_resolve_lock_paths_with_lsof()`, `_record_live_pid()`.
- **Tool Adapters:** `analyze_scheduling()`, `inspect_locks()`, `check_deadlock()`, `analyze_memory()`, `renice_process()`, `kill_process()`, `run_command()`.
- **Rationale:** Keeps all Linux I/O, `psutil` calls, and argv-only subprocess executions isolated outside `backend/core/`. Uses two-pass `cpu_percent(None)` on the same `Process` objects for accurate CPU% deltas, and falls back from `/tmp/*.lock` `os.stat()` to `lsof -n -P -F pDin` when lock files live outside `/tmp`.

#### `backend/tools/registry.py`
- **Enum & Base:** `SafetyTier` (`AUTO`, `CONFIRM`), `_StrictModel` (`ConfigDict(extra="forbid")`).
- **Input Models:** `AnalyzeSchedulingInput`, `InspectLocksInput`, `CheckDeadlockInput`, `AnalyzeMemoryInput`, `ReniceProcessInput`, `KillProcessInput`, `RunCommandInput` (`Literal["uptime", "free", "df", "vmstat", "lslocks"]`).
- **Registry & Functions:** `ToolSpec`, `TOOL_REGISTRY` (7 entries), `get_tool_tier()`, `build_openai_tool_schemas()`, `dispatch_tool()`.
- **Rationale:** Single source of truth ensuring safety tiers, JSON schemas sent to Gemini, and Pydantic runtime validation can never drift out of sync.

---

### `backend/agent/`

#### `backend/agent/__init__.py`
Package marker for the agent harness.

#### `backend/agent/llm.py`
- **Constants:** `DEFAULT_LLM_TIMEOUT_S = 8.0`.
- **Exceptions:** `LLMError`, `LLMTimeoutError`, `LLMHTTPError`, `LLMResponseError`.
- **Functions:** `_build_completions_url()`, `complete_chat(messages, tools, *, settings, client, timeout_s)`.
- **Rationale:** Executes one non-streaming OpenAI-compatible request, omits `temperature` / `top_p` / `top_k`, and returns the raw assistant `message` dict unmodified so Gemini 3 thought signatures survive multi-turn tool calls.

#### `backend/agent/gate.py`
- **Constants:** `DEFAULT_CONFIRM_TIMEOUT_S = 60.0`, `DENIED_OBSERVATION = "denied by user"`.
- **Exceptions & Dataclass:** `ActionNotFoundError`, `ActionAlreadyResolvedError`, `GateDecision`.
- **Class:** `ConfirmationGate` (`blocked_actions`, `is_blocked`, `block`, `has_pending`, `resolve`, `cancel_all`, `request_confirmation`).
- **Rationale:** Coordinates async human approval with a single-use Future, 60 s timeout, per-run `(tool, pid)` blocklist on deny/timeout, and clean cancellation when runs or server shut down.

#### `backend/agent/fallback.py`
- **Constants:** `DEADLOCK_KEYWORDS`, `LOCK_KEYWORDS`, `CPU_KEYWORDS`, `MEMORY_KEYWORDS`.
- **Functions:** `classify_goal()`, `goal_requests_kill()`, `_lookup_process_name()`, `_extract_victim_name()`, `_run_auto_tool()`, `_propose_confirm_kill()`, `run_offline_fallback()`.
- **Rationale:** Guarantees deterministic completion of all 4 viva scenarios offline or on LLM failure while respecting `CONFIRM` gating, post-approval `validate_target_pid()`, and `executed_actions` / `cached_results` deduplication.

#### `backend/agent/loop.py`
- **Constants:** `MAX_TURNS = 6`, `MAX_INVALID_OUTPUTS = 2`, `SYSTEM_PROMPT`.
- **Functions:** `_lookup_process_name()`, `_extract_target_pid()`, `_build_confirm_details()`, `run_agent()`.
- **Rationale:** Orchestrates live multi-turn ReAct execution, handles malformed JSON / unknown tools / Pydantic errors by returning one error observation before falling back offline on the second invalid output, enforces prompt-injection boundaries, and re-runs `validate_target_pid()` immediately after confirmation approval.

---

### `electron/`

#### `electron/main.js`
- **Constants:** `BACKEND_BASE_URL`, `TELEMETRY_INTERVAL_MS = 2000`, `HTTP_TIMEOUT_MS = 10000`, `MAX_GOAL_LENGTH = 2000`, `ID_PATTERN`, `GLOBAL_HOTKEY = 'CommandOrControl+Shift+Space'`, `STRICT_CSP`, `AURA_TOKEN = crypto.randomBytes(32).toString('hex')`.
- **Functions:** `sendToRenderer()`, `validateGoal()`, `validateId()`, `validateApprove()`, `requestBackendJson()`, `abortActiveStream()`, `subscribeRunEvents()`, `startTelemetryPolling()`, `stopTelemetryPolling()`, `toggleWindowVisibility()`, `hardenSessionCsp()`, `createMainWindow()`, `registerIpcHandlers()`, `shutdownCleanly()`.
- **Rationale:** Trusted security broker holding the backend token, enforcing sandbox + CSP + no-navigation rules, parsing SSE frames into `aura:event` IPC messages, polling `/telemetry` every 2 s, managing the single-instance lock, and keeping `alwaysOnTop: false` for terminal visibility.

#### `electron/preload.js`
- **API Surface:** `contextBridge.exposeInMainWorld('aura', { submit, respond, onEvent, onTelemetry })`.
- **Rationale:** Minimal least-privilege IPC bridge; validates callback functions and returns unsubscribe disposers without leaking `ipcRenderer` or Node globals.

#### `electron/supervisor.js`
- **Constants:** `DEFAULT_HOST = '127.0.0.1'`, `DEFAULT_PORT = 8765`, `MAX_RESTARTS = 3`, `SHUTDOWN_GRACE_MS = 3000`, `HEALTH_POLL_INTERVAL_MS = 250`, `HEALTH_REQUEST_TIMEOUT_MS = 1500`, `STARTUP_READY_TIMEOUT_MS = 20000`.
- **Exports:** `BackendSupervisor` (`getBaseUrl`, `start`, `_spawnChild`, `_scheduleRestart`, `waitForHealth`, `stop`), `resolvePythonExecutable()`.
- **Rationale:** Prefers `.venv/bin/python`, spawns `uvicorn` with `shell: false`, passes `AURA_TOKEN` and `AURA_ELECTRON_PID`, polls `/health`, performs bounded linear-backoff restarts (`500 * restartCount` ms), and terminates cleanly with `SIGTERM` → 3 s → `SIGKILL`.

---

### `frontend/src/`

#### `frontend/src/main.tsx`
Mounts `<App />` inside `<StrictMode>` onto `#root` and imports `./index.css`.

#### `frontend/src/types.ts`
Defines exact TypeScript contracts mirroring backend HTTP, SSE, and analyzer JSON shapes (`StatusLevel`, `HudMode`, `EventMode`, `SafetyTier`, `TelemetrySnapshot`, `AuraEventEnvelope`, `LogEntry`, `PendingConfirmation`, `SchedulingResult`, `LocksResult`, `DeadlockResult`, `MemoryAnalysisResult`, `AnalyzerInsights`) plus the `VIVA_PRESETS` tuple.

#### `frontend/src/global.d.ts` & `frontend/src/vite-env.d.ts`
Declares `AuraBridge` on `window.aura` and Vite client asset types (for PNG imports).

#### `frontend/src/index.css`
Tailwind v4 entry (`@import "tailwindcss";`) defining `@theme` festive winter-night palette tokens, `.aura-parchment-card*`, `.aura-glass-panel`, `.aura-header-pill`, seamless radial/linear CSS masks (`.aura-sky-horizon-mask`, `.aura-moon-mask`, `.aura-cottage-mask`), custom scrollbars, snow-drift and equalizer keyframes, and `prefers-reduced-motion` overrides.

#### `frontend/src/App.tsx`
- **Constants:** `CONFIRM_TIMEOUT_MS = 60_000`, `MAX_LOG_ENTRIES = 300`, `EMPTY_INSIGHTS`.
- **Helpers:** `isRecord()`, `updateInsightsFromObservation()`.
- **Component:** `App()` — subscribes to `window.aura.onTelemetry` and `window.aura.onEvent`, tracks `HudMode` (`LIVE` / `MOCK` / `OFFLINE`), handles `handleSubmit()`, `handleRespond()`, and `handleClear()`, and composes the winter-night sky backdrop, header, 4 telemetry cards, central `Log`, `CommandBar`, and conditional `ConfirmModal`.

#### `frontend/src/components/Badge.tsx`
Displays telemetry timestamp indicator (with live pulse dot), `LIVE` / `MOCK` / `OFFLINE MODE` status pill (`role="status"`, `aria-live="polite"`, `EqualizerBars` in `LIVE`), and `Ctrl+Shift+Space` shortcut pill.

#### `frontend/src/components/Cards.tsx`
- **Helpers:** `StatusPill()`, `clampPct()`, `formatMb()`, `getCpuStatus()`, `getLocksStatus()`, `getDeadlockStatus()`, `getMemoryStatus()`, `CardWatermarks()`.
- **Component:** `Cards()` — renders four parchment cards (`CPU Scheduling`, `File Locks`, `Deadlock / Banker`, `Memory / Swap`) combining live 2-second `/telemetry` snapshots with richer on-demand analyzer insights and seasonal SVG decorations.

#### `frontend/src/components/CommandBar.tsx`
Renders the four `ch.5`–`ch.8` one-click `VIVA_PRESETS` pills, diagnostic goal text input (`maxLength={2000}`), `Run Goal` submit button with Santa hat overlay and spinner state, and `role="alert"` error banner.

#### `frontend/src/components/ConfirmModal.tsx`
Accessible approval dialog (`role="dialog"`, `aria-modal="true"`) counting down `TOTAL_COUNTDOWN_S = 60` every `250 ms`, shifting to urgent red at `<= 15s`, disabling buttons once expired or submitting, showing `tool`, `pid`, `name`, and `reason`, and calling `onRespond(true | false)`.

#### `frontend/src/components/Log.tsx`
- **Helpers:** `EVENT_BADGE_MAP`, `formatTime()`, `formatJson()`, `renderBody()`.
- **Component:** `Log()` — renders the auto-scrolling `ReAct Event Stream` panel over the masked `cottage-corner.png` vignette with color-coded badges per SSE event type, `ACTIVE` pulse indicator, truncated `run` ID, event counter, and Clear button.

#### `frontend/src/components/FestiveArt.tsx`
Provides zero-CDN inline SVG artwork and icons: `PhoenixLogo`, `SnowOverlay`, `SnowDriftBottom`, `SnowCapTrim`, `SnowflakeWatermark`, `ChristmasTreeArt`, `GiftBoxArt`, `HollyArt`, `StockingArt`, `SantaHatOverlay`, `CpuIcon`, `LockIcon`, `WarningTriangleIcon`, `MemoryIcon`, `PlayTriangleIcon`, `EqualizerBars`.

#### `frontend/src/assets/sky-backdrop.png` & `frontend/src/assets/cottage-corner.png`
Bundled local PNG illustrations rendered via CSS masks in `App.tsx` and `Log.tsx` (100% offline, CSP-compliant).

---

### `demo_scripts/`

- `demo_scripts/starve.py` — Calls `signal.alarm(600)` and `os.sched_setaffinity(0, {0})`, forks two CPU-burn children in the same session with `nice` `0` and `19`, resetting `signal.alarm(600)` in each child.
- `demo_scripts/lock.py` — Forks `holder` (delay `0s`) and `waiter` (delay `1s`) contending on exclusive `fcntl.flock` over `/tmp/aura_demo.lock`.
- `demo_scripts/deadlock.py` — Forks `P1` (`5 MB` ballast, locks `A` then `B`) and `P2` (`100 MB` ballast, locks `B` then `A`) with `2s` sleep to guarantee an AB–BA deadlock where `P1` is the lower-cost victim and `P2` prints `SURVIVED: got both locks, finished`.
- `demo_scripts/mem.py` — Allocates anonymous `mmap` chunks (`STEP_MB = 128`, `CAP_MB = 1536`, safety `FLOOR_MB = 1200`), touches pages, then loops calling `madvise(MADV_DONTNEED)` + re-touching `chunks[0]` every `1s` so page-fault pressure stays visible.
- `demo_scripts/banker_state.json` — Classic 5-process, 3-resource Banker's matrices: `demo_unsafe` (`available: [2, 1, 0]` → unsafe) and `test_safe` (`available: [3, 3, 2]` → safe sequence `[1, 3, 4, 0, 2]`).

---

### `deploy/` & `start.sh`

- `start.sh` — Resolves `REPO_ROOT`, sources `.env` with `set -a` if present, and runs `exec npx electron .`.
- `deploy/fix_sandbox.sh` — Runs `npx install-electron` (needed since Electron 42), `sudo chown root:root`, and `sudo chmod 4755` on `node_modules/electron/dist/chrome-sandbox`.
- `deploy/aura.desktop` — XDG autostart `.desktop` entry (`Exec=/home/nafees/aura-os/start.sh`, `X-GNOME-Autostart-enabled=true`, `X-GNOME-Autostart-Delay=3`). Update `Exec=` to match your clone path on other VMs.

---

### `tests/`

- `tests/test_core.py` (**9 tests**): `test_core_import_purity` (AST check over `FORBIDDEN_IMPORTS = {"os", "psutil", "subprocess", "fcntl", "pathlib", "io"}` + `open()`/`.open()`), scheduling pair detection, nice boundaries/clamping, `/proc/locks` FLOCK-only parsing (including `6:->`), 2-cycle & acyclic deadlock detection, victim cost + tie-break + protected PID exclusion, Banker's `demo_unsafe` & `test_safe`, Banker's invalid-matrix `ValueError`, and memory level boundary/top-RSS checks.
- `tests/test_agent.py` (**7 tests**): Gemini 3 thought signature preservation & omitted sampling params, typed LLM timeout/HTTP errors, FastAPI token auth / docs disabled / no CORS / `409` concurrent run / SSE replay, single-use action resolve & parent-PID watchdog, confirmation gate deny blocklist & timeout, post-approval guard re-run & 2nd invalid output fallback, and offline fallback keyword priority + memory kill gating + cached reuse.
