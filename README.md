# AURA OS — *Autonomous Resource & Diagnostics HUD*

**AURA OS** is a hardened, userspace Linux diagnostics and remediation HUD that pairs a sandboxed **Electron + React 19 / TypeScript / Tailwind v4** overlay with a token-authenticated **FastAPI** backend and a bounded 6-turn ReAct agent (`gemini-3.5-flash-lite` with an automatic offline fallback). It maps live Ubuntu `/proc` telemetry directly to Operating Systems concepts (Silberschatz Chapters 5–8) through 7 strictly typed tools, 4 AST-verified pure-Python analyzers, and a mandatory human-in-the-loop Safety Gate.

> **Honest Scope:** AURA OS is a **userspace desktop application** running on standard Ubuntu Linux—**not** a custom kernel, scheduler replacement, bootloader, or Linux distribution. CPU starvation is induced with `nice` values (`0` vs. `19`) and mitigated with one-step userspace aging (`renice`); deadlock detection covers advisory `FLOCK` entries in `/proc/locks` (not futexes or kernel mutexes); Banker's Algorithm runs strictly on declared matrices in `demo_scripts/banker_state.json`; and memory analysis observes pressure without enforcing hard memory caps.

---

## Visual Preview

<!-- Add HUD and Safety Gate screenshots here -->

---

## Architecture

```mermaid
flowchart LR
    HUD["React 19 HUD"] --> Preload["preload.js (window.aura)"]
    Preload --> Main["Electron Main (X-Aura-Token + CSP + Ctrl+Shift+Space)"]
    Main --> API["FastAPI (127.0.0.1:8765, SSE)"]
    API --> Loop["ReAct Loop (gemini-3.5-flash-lite / Offline Fallback)"]
    Loop --> Gate["2-Tier Safety Gate & PID Guards"]
    Gate --> Tools["7 Tools + 4 Pure Analyzers"]
    Tools --> Linux["Ubuntu /proc & psutil"]
```

- **Backend Supervision:** `electron/supervisor.js` spawns `uvicorn backend.app:app` on `127.0.0.1:8765`, passes `AURA_TOKEN` and `AURA_ELECTRON_PID` via environment variables, restarts up to `3` times on crash, and shuts down cleanly (`SIGTERM` → `3 s` grace → `SIGKILL`). `backend/app.py` also runs a `1.0 s` parent-PID watchdog so no orphan holds port `8765`.
- **LLM Protocol Hygiene:** `backend/agent/llm.py` calls `${AURA_LLM_BASE_URL}chat/completions` non-streaming via `httpx` with `AURA_LLM_MODEL=gemini-3.5-flash-lite`, omits `temperature` / `top_p` / `top_k`, and echoes the raw assistant message dict unchanged so Gemini 3 `tool_calls[].extra_content` thought signatures survive multi-turn tool calls.

---

## OS Theory Mapping (Silberschatz Ch. 5–8)

All analyzers under `backend/core/` are pure Python (**data in, data out**)—zero `os`, `psutil`, `subprocess`, `fcntl`, `pathlib`, `io`, or `open()` calls, enforced statically via `ast` by `test_core_import_purity()` in `tests/test_core.py`.

| Chapter | Pure Analyzer (`backend/core/*`) | Stress Script (`demo_scripts/*`) | Live Linux Mechanism |
| --- | --- | --- | --- |
| **Ch. 5 — CPU Scheduling** | `backend/core/scheduling.py` (`analyze_scheduling`) | `demo_scripts/starve.py` | Single-core affinity (`CPU 0`), `nice` (`0` vs. `19`), `psutil` two-pass CPU% sampling, and one-step aging via `sudo -n /usr/bin/renice` |
| **Ch. 6 — Synchronization** | `backend/core/sync.py` (`parse_proc_locks`, `find_flock_contention`) | `demo_scripts/lock.py` | `/proc/locks` (`FLOCK` rows with `->` waiters), `os.stat()` matching on `/tmp/*.lock` with `lsof` fallback |
| **Ch. 7 — Deadlocks** | `backend/core/deadlock.py` (`detect_deadlock`, `select_victim`, `run_bankers_algorithm`) | `demo_scripts/deadlock.py` + `demo_scripts/banker_state.json` | 3-color DFS cycle detection over `waiter -> res:<lock_key> -> holder`, victim cost `rss_mb + 10.0 * cpu_seconds + 5.0 * locks_held`, POSIX `SIGTERM` → `3 s` → `SIGKILL`; Banker's Algorithm runs on declared matrices only |
| **Ch. 8 — Main Memory** | `backend/core/memory.py` (`parse_meminfo`, `parse_vmstat`, `analyze_memory`) | `demo_scripts/mem.py` | `/proc/meminfo`, `/proc/vmstat` (`pswpout`, `pgmajfault` deltas), `psutil` RSS ranking (`OK` / `WARNING` / `CRITICAL`; demo uses `mmap` + `MADV_DONTNEED`) |

---

## 7 Typed Tools & Safety Model

Safety tiers are defined in one place (`TOOL_REGISTRY` in `backend/tools/registry.py`) and every tool input uses a strict Pydantic model (`ConfigDict(extra="forbid")`).

| Tool | Tier | Input Schema | Linux API / Command |
| --- | :---: | --- | --- |
| `analyze_scheduling` | `AUTO` | `sample_s`: `0.5–5.0` (default `2.0`) | `psutil` CPU%, nice, affinity, status |
| `inspect_locks` | `AUTO` | none | `/proc/locks`, `os.stat` (`/tmp/*.lock`), `lsof` fallback |
| `check_deadlock` | `AUTO` | none | `/proc/locks` (`FLOCK`), `psutil`, `demo_scripts/banker_state.json` |
| `analyze_memory` | `AUTO` | `sample_s`: `0.5–5.0` (default `2.0`), `top_n`: `1–10` (default `5`) | `/proc/meminfo`, `/proc/vmstat`, `psutil` RSS |
| `renice_process` | `AUTO` | `pid > 1`, `nice`: `0–19` | `sudo -n /usr/bin/renice -n N -p PID` |
| `kill_process` | `CONFIRM` | `pid > 1`, `reason`: `1–200` chars | `SIGTERM`, wait `3.0 s`, then `SIGKILL` |
| `run_command` | `CONFIRM` | `name`: `uptime` \| `free` \| `df` \| `vmstat` \| `lslocks` | Fixed argv list, `5.0 s` timeout, output capped at `4096` bytes |

### Security & Resilience Highlights

- **`X-Aura-Token` Authentication:** `electron/main.js` generates a per-launch 256-bit token (`crypto.randomBytes(32).toString('hex')`) and passes it only to FastAPI via environment variable. Every endpoint validates `X-Aura-Token` using `hmac.compare_digest` (`401` missing/unconfigured, `403` invalid); CORS middleware and OpenAPI docs (`/docs`, `/redoc`, `/openapi.json`) are disabled.
- **`RunPidTracker` & PID Guards:** `backend/tools/guards.py` records `{pid: create_time}` exclusively for PIDs returned by analyzers in the current run. Before any `kill_process` or `renice_process` (and again **after** user approval), `validate_target_pid()` checks `pid > 1`, `create_time` within `0.01 s` (preventing PID reuse), current UID ownership, and exclusion of FastAPI, Electron (plus ancestors/children), and `10` protected desktop session names (`gnome-shell`, `gnome-session-binary`, `xfwm4`, `xfce4-session`, `xfdesktop`, `lightdm`, `Xorg`, `systemd`, `dbus-daemon`, `pipewire`).
- **Zero `shell=True` & Secret Scrubbing:** All subprocesses take fixed argv lists with a `5.0 s` timeout and `safe_subprocess_env()`, which strips both `AURA_LLM_KEY` and `AURA_TOKEN`. `run_command` accepts only preset names, never free text.
- **Strict CSP & Renderer Sandbox:** Both `frontend/index.html` and `electron/main.js` enforce `connect-src 'none'` (plus `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`). `BrowserWindow` runs with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, and navigation/new windows blocked; `electron/preload.js` exposes only `window.aura.{submit, respond, onEvent, onTelemetry}`.
- **8 s `OFFLINE MODE` Fallback:** `complete_chat()` enforces `DEFAULT_LLM_TIMEOUT_S = 8.0` via `asyncio.wait_for`. On `AURA_MODE=mock`, timeout, HTTP/transport error, or a second invalid tool output, `backend/agent/fallback.py` switches the badge to `OFFLINE MODE` and completes the run deterministically (priority: `deadlock` > `lock` > `cpu` > `memory`) without returning to Gemini. Confirmation gates (`backend/agent/gate.py`) remain single-use with a `60 s` timeout; denied or timed-out `(tool, pid)` pairs cannot be re-proposed in the same run.

---

## Quick Start

### Windows Host (Development & Tests)

> On Windows, run verification commands in **Git Bash** with GNU `timeout` (because Windows `timeout.exe` is a different command). Per `AGENTS.md`, Linux adapters, demo scripts, and Electron are tested only in the Ubuntu guest; host-only verification runs `pytest tests/test_core.py`, `tsc`, and `vite build`.

```bash
# 1. Create and activate the Python virtual environment
python -m venv .venv
source .venv/Scripts/activate
pip install -r requirements.txt

# 2. Run the full pytest suite (16 tests: 9 in tests/test_core.py, 7 in tests/test_agent.py)
timeout 60 python -m pytest tests/ -v
# Or core purity & analyzer tests only (per AGENTS.md host rule):
# timeout 60 python -m pytest tests/test_core.py -v

# 3. Type-check and build the React 19 frontend
cd frontend
npm install
timeout 120 npx tsc --noEmit && timeout 180 npm run build
```

### Ubuntu 26.04 (Xfce / X11) Guest (Live Execution)

Clone into your home directory (not a VirtualBox shared folder, where SUID bits and venvs break).

```bash
# 1. Confirm an X11 session (must print x11)
echo "$XDG_SESSION_TYPE"

# 2. Install base packages and Node 24
sudo apt update && sudo apt install -y git curl lsof python3-venv
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs && node -v

# 3. Configure scoped passwordless sudo strictly for /usr/bin/renice
echo "$USER ALL=(root) NOPASSWD: /usr/bin/renice" | sudo tee /etc/sudoers.d/aura
sudo chmod 0440 /etc/sudoers.d/aura && sudo visudo -cf /etc/sudoers.d/aura
sudo -k && sudo -n /usr/bin/renice -n 0 -p $$

# 4. Configure environment from .env.example (never commit .env!)
cp .env.example .env
chmod 600 .env
# Edit .env to set AURA_LLM_KEY (keeps AURA_LLM_MODEL=gemini-3.5-flash-lite)
# or set AURA_MODE=mock to run completely offline.

# 5. Install Python dependencies
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt

# 6. Install Electron, build the frontend, and fix Electron 42 chrome-sandbox SUID
npm install
(cd frontend && npm install && npm run build)
./deploy/fix_sandbox.sh

# 7. Launch AURA OS HUD
./start.sh
```

**Optional XDG Autostart:** Copy `deploy/aura.desktop` to `~/.config/autostart/aura.desktop` and update `Exec=` to your exact absolute path to `start.sh` (the committed template points to `/home/nafees/aura-os/start.sh`).

**Quick Token-Gate Check (while AURA is running):**
```bash
timeout 5 curl -s -o /dev/null -w "%{http_code}\n" 127.0.0.1:8765/health
# Expected without X-Aura-Token: 401
```

---

## 5-Minute Viva Demo Commands

Start AURA OS first, then launch the 4 stress scripts in **separate terminal tabs** (never from inside AURA). Each script sets a `600 s` `signal.alarm`.

```bash
# Terminal 1 — Ch. 5: CPU starvation on core 0 (nice 0 vs. nice 19)
python3 demo_scripts/starve.py

# Terminal 2 — Ch. 6: Advisory FLOCK contention on /tmp/aura_demo.lock
python3 demo_scripts/lock.py

# Terminal 3 — Ch. 7: AB/BA deadlock on /tmp/aura_a.lock & /tmp/aura_b.lock (P1=5 MB, P2=100 MB)
python3 demo_scripts/deadlock.py

# Terminal 4 — Ch. 8: Anonymous mmap allocation (up to 1536 MB) with periodic MADV_DONTNEED re-faults
python3 demo_scripts/mem.py
```

| HUD Preset Tag | Preset Prompt (`VIVA_PRESETS`) | Expected Action |
| :---: | --- | --- |
| `ch.5` | `Find the starved process on CPU 0 and fix it.` | Detects hog/starved pair; runs `renice_process` (`AUTO`) |
| `ch.6` | `Which processes hold file locks, and who is blocked?` | Lists contended `/tmp/aura_demo.lock` holder and waiter PIDs |
| `ch.7` | `Detect any deadlock and recover.` | Shows cycle, victim cost (`P1`), Banker's `demo_unsafe` (declared data); **Approve** kill → `P2 SURVIVED` |
| `ch.8` | `Check memory and kill the biggest consumer.` | Reports pressure level, fault/swap rates, top RSS; **Deny** kill → `mem.py` stays alive |

- **Toggle HUD / Terminals:** Press **`Ctrl+Shift+Space`** (`CommandOrControl+Shift+Space`). The window is frameless and fullscreen with `alwaysOnTop: false` so underlying terminals remain accessible.
- **Cleanup:** Run `pkill -f demo_scripts` after the demo (killing only a parent leaves forked children running until their 600 s alarm).

---

## Documentation Index

- [`docs/PROJECT_A_TO_Z.md`](docs/PROJECT_A_TO_Z.md) — Complete architecture, security table, setup guide, viva runbook, and 10 FAQ Q&As.
- [`docs/CODE_EXPLAINED.md`](docs/CODE_EXPLAINED.md) — End-to-end request lifecycle sequence diagram and file-by-file module walkthrough.
- [`docs/TEAM_ROLES.md`](docs/TEAM_ROLES.md) — Equal 5-member work division, owned paths, and viva speaking slots.
- [`docs/PROJECT_REPORT.md`](docs/PROJECT_REPORT.md) — Full academic project report covering abstract, scope, methodology, and evaluation.
- [`docs/PRESENTATION_SLIDES_6.md`](docs/PRESENTATION_SLIDES_6.md) — 6-slide presentation blueprint with speaker notes and timing.

---

## Future Work & Course Note

### Planned Future Work
- **cgroups v2 memory limits** — enforce hard/soft memory ceilings instead of pressure monitoring only.
- **`chrt` real-time scheduling** — inspect and tune `SCHED_FIFO` / `SCHED_RR` policies alongside `nice`.
- **Gated package & service management** — confirmation-gated `apt` and `systemctl` workflows.
- **OVA / bootable ISO appliance image** — ship a pre-provisioned Ubuntu environment replacing manual VM setup.

### License & Course Note
Built as an **Operating Systems** academic project / PBL submission. No standalone open-source `LICENSE` file is currently included in the repository.
