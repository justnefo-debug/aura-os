# AURA OS: A Hardened Userspace Agentic HUD for Operating Systems Diagnostics and Safe Remediation

---

## Cover Metadata

| Field | Details |
| --- | --- |
| **Project Title** | AURA OS — Autonomous Resource & Diagnostics HUD |
| **Course** | `[Course Name]` |
| **Instructor** | `[Instructor Name]` |
| **Institution / Department** | `[Institution / Department Name]` |
| **Team Member 1** | `[Member 1 Name & Roll No.]` |
| **Team Member 2** | `[Member 2 Name & Roll No.]` |
| **Team Member 3** | `[Member 3 Name & Roll No.]` |
| **Team Member 4** | `[Member 4 Name & Roll No.]` |
| **Team Member 5** | `[Member 5 Name & Roll No.]` |
| **Submission Date** | `[Submission Date]` |
| **Target Environment** | Ubuntu 26.04 (Xfce / X11), Python 3, Node 24, Electron `^42.0.0` |

---

## 1. Abstract

Operating Systems courses teach scheduling, synchronization, deadlocks, and virtual memory using textbook models that often remain disconnected from live Linux internals. **AURA OS** is a hardened, userspace desktop HUD that bridges real Ubuntu `/proc` telemetry with Operating Systems theory (Silberschatz et al., Chapters 5–8) through a bounded, safety-gated ReAct agent powered by `gemini-3.5-flash-lite` and a deterministic offline fallback router. Built as a layered **Electron + React 19/TypeScript/Tailwind v4 + FastAPI + Pure-Python Core** architecture, AURA OS translates natural-language diagnostic goals into strictly validated calls across seven tools and four AST-verified pure OS analyzers. Non-destructive diagnostics and one-step CPU aging (`renice`) run automatically under central PID guards, while destructive termination (`kill_process`) and preset diagnostic commands (`run_command`) pause behind a single-use, 60-second human-in-the-loop Safety Gate. Defense-in-depth protections—including `X-Aura-Token` authentication verified via `hmac.compare_digest`, strict CSP with `connect-src 'none'`, renderer sandboxing, `create_time` PID-reuse checks, zero `shell=True`, and environment secret scrubbing—ensure safe operation even under LLM failure, malformed tool outputs, or prompt-injection attempts inside untrusted telemetry.

---

## 2. Introduction & Problem Statement

Diagnosing runtime anomalies on a Linux workstation—such as a CPU-bound process starving a lower-priority sibling, two processes deadlocked on advisory file locks, or anonymous memory thrashing triggering page faults—normally requires operators to invoke fragmented utilities (`ps`, `top`, `lslocks`, `lsof`, `free`, `vmstat`) and correlate raw identifiers mentally. Conversely, connecting a raw Large Language Model (LLM) directly to a privileged shell introduces unacceptable risks: hallucinated PIDs, PID-reuse races, prompt injection via crafted process names, accidental termination of desktop session processes, and silent failure when network access drops.

This project addresses two coupled problems:
1. **Observability & Pedagogical Gap:** How to present live Linux scheduling, synchronization, deadlock, and memory signals cleanly alongside exact textbook OS formulations inside a single interactive HUD.
2. **Safe Agentic Remediation:** How to let an AI agent diagnose and propose OS actions **without** granting arbitrary shell access, leaking API keys, or bypassing human consent on destructive operations.

---

## 3. Scope & System Boundaries

AURA OS is strictly a **userspace desktop application** layered on top of standard Ubuntu 26.04 Linux. It is **not** a custom kernel, custom scheduler, or standalone Linux distribution.

| Capability | In Current Scope | Boundary / Constraint |
| --- | --- | --- |
| CPU Scheduling (Ch. 5) | Single-core pinned starvation detection + userspace aging (`renice`) | Induced with `nice` (`0` vs. `19`); no real-time `chrt` policies |
| Synchronization (Ch. 6) | `/proc/locks` parsing and contention reporting | Advisory `FLOCK` entries only (ignores `POSIX`, `LEASE`, `OFDLCK`) |
| Deadlock Detection (Ch. 7) | Live RAG 3-color DFS + lowest-cost victim recovery | Covers `FLOCK` cycles only |
| Banker's Algorithm (Ch. 7) | Full safety sequence evaluation | Runs strictly on declared matrices (`demo_scripts/banker_state.json`) |
| Memory Monitoring (Ch. 8) | Pressure classification, fault/swap rates, top RSS | Observes pressure; does not enforce cgroup memory caps |
| Offline Resilience | Deterministic fallback router (`AURA_MODE=mock` or LLM failure) | Fixed keyword priority over the 4 diagnostic domains |

---

## 4. System Architecture & IPC Security Model

### 4.1 Layered Architecture

```mermaid
flowchart TB
    HUD["React 19 + TS + Tailwind v4 HUD\n(sandboxed renderer, connect-src 'none')"]
    Preload["electron/preload.js\ncontextBridge: window.aura\n(submit, respond, onEvent, onTelemetry)"]
    Main["electron/main.js\nX-Aura-Token (32B random), CSP,\nCtrl+Shift+Space, IPC checks"]
    Sup["electron/supervisor.js\nBackendSupervisor (max 3 restarts,\nSIGTERM -> 3s -> SIGKILL)"]
    API["backend/app.py\nFastAPI 127.0.0.1:8765\nhmac.compare_digest, SSE, watchdog"]
    Agent["backend/agent/*\nloop.py | llm.py | gate.py | fallback.py"]
    Tools["backend/tools/*\nregistry.py | guards.py | linux.py"]
    Core["backend/core/*\nscheduling.py | sync.py | deadlock.py | memory.py"]
    Kernel["Ubuntu 26.04 Linux\n/proc, psutil, flock, renice, signals"]

    HUD <--> Preload
    Preload <--> Main
    Main --> Sup
    Sup -. supervises .-> API
    Main <-->|"HTTP + SSE (X-Aura-Token)"| API
    API --> Agent
    Agent --> Tools
    Tools <--> Core
    Tools <--> Kernel
```

### 4.2 Internal API Surface

All endpoints bind strictly to `127.0.0.1:8765`, disable OpenAPI/Swagger routes (`/docs`, `/redoc`, `/openapi.json`), ship zero CORS headers, and require `X-Aura-Token` matched with `hmac.compare_digest` (`401` missing/unconfigured, `403` invalid):

| Method & Endpoint | Purpose | Error Semantics |
| --- | --- | --- |
| `GET /health` | Readiness probe, mode (`live` / `mock`), `active_run_id` | `401` / `403` on auth failure |
| `GET /telemetry` | Snapshot of CPU%, cores, RAM/swap, contended `FLOCK` count, process count (polled every `2 s`) | `401` / `403` on auth failure |
| `POST /runs` | Starts one agent run for `{goal}` (`1..2000` chars) and returns `{run_id}` | `409 Conflict` if a run is already active |
| `GET /runs/{run_id}/events` | SSE stream (`thought`, `tool_call`, `observation`, `confirm_required`, `final`, `error`) with backlog replay | `404` on unknown `run_id` |
| `POST /runs/{run_id}/actions/{action_id}` | Single-use `{approve: bool}` resolution for pending `CONFIRM` action | `404` unknown run/action; `409` already resolved |

### 4.3 IPC & Process Security Controls

- **Renderer Isolation (`electron/main.js`, `preload.js`):** `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`. Popups and navigations are denied (`setWindowOpenHandler`, `will-navigate`). Preload exposes only `submit`, `respond`, `onEvent`, and `onTelemetry`.
- **Token Secrecy:** `AURA_TOKEN = crypto.randomBytes(32).toString('hex')` is generated per launch in Electron Main and passed only via child process environment. The renderer never reads it.
- **Strict CSP (`electron/main.js` + `frontend/index.html`):** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` (header).
- **Lifecycle & Orphan Prevention:** Electron acquires a single-instance lock, restarts crashed FastAPI up to `3` times (`500 * restartCount` ms backoff), sends `SIGTERM` on exit and `SIGKILL` after `3 s`. FastAPI runs `_parent_pid_watchdog()` every `1 s` and terminates cleanly if its parent PID changes.
- **Subprocess & Sudoers Hardening:** Zero `shell=True` or `os.system`. Every subprocess receives an argv list, a `5.0 s` timeout, and `safe_subprocess_env()` with both `AURA_LLM_KEY` and `AURA_TOKEN` stripped. `/etc/sudoers.d/aura` (`0440`) grants passwordless access exclusively to `/usr/bin/renice`.

---

## 5. Operating Systems Theory Mapping (Ch. 5–8)

All mathematical classification and graph algorithms reside in `backend/core/`, kept 100% pure (zero `os`, `psutil`, `subprocess`, `fcntl`, `pathlib`, `io`, or `open()` calls), verified statically via Python `ast` in `tests/test_core.py`.

### 5.1 Chapter 5 — CPU Scheduling, Starvation & Aging (`backend/core/scheduling.py`)

Processes pinned to a single logical core ($|\text{affinity}(p)| = 1$) are grouped by core ID. A pair $(h, s)$ constitutes starvation when:
- $\text{CPU}(h) \ge 70.0\%$ (`HOG_CPU_MIN = 70.0`),
- $\text{status}(s) \in \{\text{running}, \text{runnable}, \text{r}\}$ and $\text{CPU}(s) \le 10.0\%$ (`STARVED_CPU_MAX = 10.0`),
- $\text{nice}(h) < \text{nice}(s)$ and $h.\text{pid} \ne s.\text{pid}$.

The recommended aging target is clamped to valid non-privileged range:

$$\text{suggested\_nice}(h) = \max(0, \min(19, \text{nice}(h)))$$

In `demo_scripts/starve.py`, both forked children share a session on CPU core `0` (avoiding Linux autogroup cancellation) with `nice` values `0` and `19`. AURA automatically invokes `renice_process` to reduce starvation pressure on core `0`.

### 5.2 Chapter 6 — Synchronization & File Locks (`backend/core/sync.py`)

`parse_proc_locks()` parses Linux `/proc/locks` rows into `LockEntry(lock_type, mode, access, pid, lock_key, is_waiter)`, recognizing waiter arrows (`->`) with or without whitespace. `find_flock_contention()` filters strictly to `lock_type == "FLOCK"`, groups by `major:minor:inode`, and reports keys with at least one waiter. In `backend/tools/linux.py`, hex device numbers and decimal inodes are resolved against `os.stat()` of `/tmp/*.lock`, falling back to `lsof -n -P -F pDin -p <pids>`.

### 5.3 Chapter 7 — Deadlock Detection, Victim Recovery & Banker's Algorithm (`backend/core/deadlock.py`)

**Cycle Detection:** Builds a directed bipartite Resource Allocation Graph with edges $\text{pid}(w) \to \text{res}(\text{lock\_key}) \to \text{pid}(h)$ from contended `FLOCK` entries and executes deterministic three-color DFS (`_WHITE = 0`, `_GRAY = 1`, `_BLACK = 2`). Encountering a gray neighbor identifies a back edge and extracts the cycle nodes and unique `cycle_pids`.

**Victim Selection:** Excluding `protected_pids`, `select_victim()` selects the eligible process minimizing the composite cost function:

$$\text{Cost}(p) = \text{RSS}_{\text{MB}}(p) + 10.0 \cdot T_{\text{cpu}}(p) + 5.0 \cdot L_{\text{held}}(p)$$

where $T_{\text{cpu}}$ is total user + system CPU seconds and $L_{\text{held}}$ is the count of held `FLOCK` locks. Ties break by youngest process (`-create_time`), then lowest PID. In `demo_scripts/deadlock.py`, `P1` allocates `5 MB` ballast and `P2` allocates `100 MB` ballast, making `P1` the deterministic victim so `P2` acquires both locks and prints `SURVIVED: got both locks, finished`.

**Banker's Algorithm (Declared Matrices Only):** Executed solely over `demo_scripts/banker_state.json`, computing $\text{Need}[i][j] = \text{Max}[i][j] - \text{Allocation}[i][j]$ and checking whether a safe completion sequence exists starting from $\text{Work} = \text{Available}$:

| Scenario (`banker_state.json`) | `Available` | `Allocation` (P0–P4) | `Max` (P0–P4) | Computed `Need = Max - Alloc` | Result |
| --- | --- | --- | --- | --- | --- |
| `demo_unsafe` | `[2, 1, 0]` | `[0,3,0], [3,0,2], [3,0,2], [2,1,1], [0,0,2]` | `[7,5,3], [3,2,2], [9,0,2], [2,2,2], [4,3,3]` | `[7,2,3], [0,2,0], [6,0,0], [0,1,1], [4,3,1]` | **UNSAFE** (`sequence: []`) |
| `test_safe` | `[3, 3, 2]` | `[0,1,0], [2,0,0], [3,0,2], [2,1,1], [0,0,2]` | `[7,5,3], [3,2,2], [9,0,2], [2,2,2], [4,3,3]` | `[7,4,3], [1,2,2], [6,0,0], [0,1,1], [4,3,1]` | **SAFE** (`[1, 3, 4, 0, 2]`) |

### 5.4 Chapter 8 — Main Memory & Page-Fault Pressure (`backend/core/memory.py`)

Sampling `/proc/vmstat` before and after `sample_s` alongside `/proc/meminfo` and process RSS produces:

$$\text{available\_pct} = \frac{\text{MemAvailable}_{\text{kB}}}{\text{MemTotal}_{\text{kB}}} \times 100, \quad R_{\text{swap}} = \frac{\max(0, \text{pswpout}_1 - \text{pswpout}_0)}{\Delta t}, \quad R_{\text{majflt}} = \frac{\max(0, \text{pgmajfault}_1 - \text{pgmajfault}_0)}{\Delta t}$$

Classification priority:
- **`CRITICAL`:** $\text{available\_pct} < 10.0\%$ or $R_{\text{swap}} > 100.0\ \text{pages/s}$.
- **`WARNING`:** $\text{available\_pct} < 25.0\%$, $R_{\text{majflt}} > 100.0\ /\text{s}$, or $\max_p \text{RSS}_{\text{MB}}(p) \ge 0.20 \cdot \text{TotalRAM}_{\text{MB}}$.
- **`OK`:** Otherwise.

Top `top_n` RSS consumers are always returned sorted descending by RSS. `demo_scripts/mem.py` allocates up to `1536 MB` (keeping `> 1200 MB` free) and calls `madvise(MADV_DONTNEED)` every `1 s` on `chunks[0]` to sustain visible page-fault telemetry safely.

---

## 6. Implementation & Agentic Safety Design

### 6.1 ReAct Loop & Gemini 3 Thought Signatures
`backend/agent/loop.py` executes at most `MAX_TURNS = 6` turns. Each LLM call (`backend/agent/llm.py`) targets `gemini-3.5-flash-lite` over the OpenAI-compatible `/chat/completions` endpoint (`stream: False`, `8.0 s` timeout) with `temperature`, `top_p`, and `top_k` omitted. The raw assistant message dict is appended to conversation history unmodified so Gemini 3 `tool_calls[].extra_content` thought signatures remain intact. `SYSTEM_PROMPT` designates all telemetry, process names, paths, and outputs as untrusted data.

### 6.2 Tool Registry (Single Source of Truth)

| Tool Name | Tier | Strict Pydantic Parameters | Underlying Action |
| --- | :---: | --- | --- |
| `analyze_scheduling` | `AUTO` | `sample_s` (`0.5..5.0`, default `2.0`) | Two-sample `psutil` CPU%, nice, affinity, status |
| `inspect_locks` | `AUTO` | none | `/proc/locks` + `/tmp/*.lock` `os.stat()` / `lsof` fallback |
| `check_deadlock` | `AUTO` | none | `FLOCK` cycle DFS + victim cost + declared Banker's |
| `analyze_memory` | `AUTO` | `sample_s` (`0.5..5.0`), `top_n` (`1..10`) | `/proc/meminfo`, `/proc/vmstat`, `psutil` RSS |
| `renice_process` | `AUTO` | `pid` (`> 1`), `nice` (`0..19`) | `sudo -n /usr/bin/renice -n N -p PID` (via guards) |
| `kill_process` | `CONFIRM` | `pid` (`> 1`), `reason` (`1..200` chars) | `SIGTERM`, wait `3 s`, `SIGKILL` (via guards + re-check) |
| `run_command` | `CONFIRM` | `name` ∈ `{uptime, free, df, vmstat, lslocks}` | Fixed argv, `5 s` timeout, `4096 B` cap |

### 6.3 Confirmation Gate & PID Safety Guards
- **Confirmation Gate (`gate.py`):** `CONFIRM` tools emit `confirm_required` and await a single-use `asyncio.Future` for `60.0 s`. Deny or timeout produces `"denied by user"` and permanently blocks `(tool, pid)` for that run. On Approve, `validate_target_pid()` runs **again** before execution.
- **PID Guards (`guards.py`):** Requires integer PID `> 1`, not in `protected_pids` (PID `1`, FastAPI, Electron ancestor/child tree, and 10 GNOME/Xfce session names), recorded in `RunPidTracker` during the current run, live `create_time` within `0.01 s`, and real UID matching current user.

### 6.4 Deterministic Offline Fallback
Triggered by `AURA_MODE=mock`, `LLMError` (timeout/HTTP/response error), or `MAX_INVALID_OUTPUTS = 2`. `classify_goal()` routes in strict priority order `deadlock > lock > cpu > memory`, reuses `executed_actions`/`cached_results`, gates memory kills on explicit `"kill"` intent, and sets the HUD badge to `MOCK` or `OFFLINE MODE`.

---

## 7. Testing & Verification

### 7.1 Automated Unit & AST Purity Tests

| Test Suite | Tests | Key Verified Properties |
| --- | :---: | --- |
| `tests/test_core.py` (host-safe) | **9** | AST import purity (`FORBIDDEN_IMPORTS`: `os`, `psutil`, `subprocess`, `fcntl`, `pathlib`, `io`, plus `open()`/`.open()`); single-core starvation detection; nice clamping & equality exclusion; `FLOCK`-only parsing including `6:->`; 2-cycle & acyclic DFS; victim cost formula, youngest tie-break, protected exclusion; Banker's `demo_unsafe` & `test_safe`; invalid Banker matrix `ValueError`; exact `OK`/`WARNING`/`CRITICAL` memory boundaries & top-RSS sorting. |
| `tests/test_agent.py` (mocked transport) | **7** | Gemini 3 `extra_content` thought signature preservation & omitted sampling params; typed `LLMTimeoutError` / `LLMHTTPError`; FastAPI `401`/`403` token auth, disabled docs (`404`), no CORS, `409` active run, SSE replay; single-use action resolution (`404`/`409`) & parent-PID watchdog; confirmation gate deny blocklist & timeout; post-approval guard re-run & 2nd invalid output fallback; offline fallback keyword priority, memory kill gating & cached reuse. |

Host verification commands (Git Bash, per `AGENTS.md`):
```bash
timeout 60 python -m pytest tests/test_core.py -q
cd frontend && timeout 120 npx tsc --noEmit && timeout 180 npm run build
```

### 7.2 Ubuntu 26.04 Guest `/proc` Smoke & Live/Offline Verification

Per `AGENTS.md` Rule 4, Linux adapters, stress scripts, and Electron are tested strictly in the Ubuntu VM:
- **Smoke CLI:** Run `timeout 20 python -m backend.smoke <tool>` for `analyze_scheduling`, `inspect_locks`, `check_deadlock`, `analyze_memory`, `renice_process`, and `kill_process --pid 1` (confirming refusal).
- **Token Check:** Confirm `curl -s -o /dev/null -w "%{http_code}" 127.0.0.1:8765/health` returns `401` without `X-Aura-Token`.
- **Live & Offline Runs:** Rehearse all four `VIVA_PRESETS` in both `AURA_MODE=live` and `AURA_MODE=mock` (plus simulated network loss to verify `OFFLINE MODE` transition).
- **Observed Ubuntu VM Results:** `[Insert Observed Output Summary: pytest pass count, starve.py before/after CPU%, deadlock.py victim PID & cost, mem.py fault/swap rates]`

### 7.3 Submission Screenshot Placeholders
- `[Insert Screenshot: AURA OS Festive HUD — 4 telemetry cards, LIVE badge, ReAct Event Stream]`
- `[Insert Screenshot: Safety Gate Confirmation Modal — 60s countdown, tool/PID/reason, Approve & Deny]`
- `[Insert Screenshot: Ubuntu Terminal Output Showing P2 SURVIVED after approving deadlock victim kill]`

---

## 8. Equal 5-Member Contributions Table

| Member | Primary Role | Owned Files / Deliverables | Share |
| --- | --- | --- | :---: |
| `[Member 1 Name & Roll No.]` | Pure OS Analyzers & Theory | `backend/core/*`, `tests/test_core.py`, `demo_scripts/banker_state.json` | 20% |
| `[Member 2 Name & Roll No.]` | Linux Kernel Adapters, PID Guards & Stress Scripts | `backend/tools/*`, `backend/config.py`, `backend/smoke.py`, `demo_scripts/*.py` | 20% |
| `[Member 3 Name & Roll No.]` | ReAct Agent Loop, Safety Gate, Offline Fallback & FastAPI | `backend/agent/*`, `backend/app.py`, `tests/test_agent.py` | 20% |
| `[Member 4 Name & Roll No.]` | Electron Shell, IPC Security, Supervisor & Ubuntu Deployment | `electron/*`, `start.sh`, `deploy/*`, Ubuntu 26.04 Xfce/X11 VM setup | 20% |
| `[Member 5 Name & Roll No.]` | Festive React + TypeScript + Tailwind v4 HUD | `frontend/*` | 20% |

---

## 9. Limitations & Future Work

1. **No Memory Limit Enforcement:** Add **cgroups v2** (`memory.high` / `memory.max`) integration gated behind `CONFIRM` approval to throttle runaway memory consumers without killing them.
2. **No Real-Time Scheduling Control:** Add safe **`chrt`** inspection/policies beyond `nice`-based aging.
3. **No Package or Service Management:** Add tightly scoped, gated `apt` and `systemctl` diagnostic/restart tools.
4. **Manual VM Setup:** Package a reproducible **OVA / bootable ISO** appliance image so evaluators can boot directly into the configured environment.
5. **Lock Scope:** Extend `/proc/locks` cycle detection from advisory `FLOCK` entries to `POSIX` and `OFDLCK` locks where kernel metadata exposes owner PIDs.
6. **Declared Banker's Matrices:** Banker's Algorithm currently evaluates static matrices in `banker_state.json`; integrating synthetic resource-claim trackers or interactive matrix editing in the HUD would extend educational interactivity.

---

## 10. References

1. Silberschatz, A., Galvin, P. B., & Gagne, G. (2018). *Operating System Concepts* (10th ed.). Wiley. (Ch. 5: CPU Scheduling; Ch. 6: Synchronization Tools; Ch. 7: Deadlocks & Banker's Algorithm; Ch. 8: Main Memory.)
2. Linux Kernel Documentation. *The `/proc` Filesystem* (`/proc/locks`, `/proc/meminfo`, `/proc/vmstat`). https://docs.kernel.org/filesystems/proc.html
3. `psutil` Documentation — Cross-platform process and system monitoring library. https://psutil.readthedocs.io/
4. Electron Documentation — *Security Guidelines* (sandboxing, `contextIsolation`, CSP, IPC validation). https://www.electronjs.org/docs/latest/tutorial/security
5. FastAPI Documentation — Security headers, dependencies, and Server-Sent Events streaming. https://fastapi.tiangolo.com/
6. Google AI for Developers — *Gemini API OpenAI Compatibility, Release Notes & Thought Signatures* (`gemini-3.5-flash-lite`). https://ai.google.dev/gemini-api/docs/thought-signatures
