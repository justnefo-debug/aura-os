# AURA OS — Complete A-to-Z Project Guide

## 1. Overview & Problem Statement

Modern Linux systems expose deep operational signals—per-core CPU usage, nice priorities, advisory file locks in `/proc/locks`, page-fault counters in `/proc/vmstat`, and memory availability in `/proc/meminfo`—yet interpreting them quickly during contention, starvation, deadlock, or memory pressure requires switching between multiple CLI utilities (`ps`, `top`, `lslocks`, `lsof`, `vmstat`, `free`) and manually translating raw output back into Operating Systems concepts.

**AURA OS** is a hardened, userspace **Autonomous Resource & Diagnostics HUD** running on Ubuntu 26.04 (Xfce/X11). It pairs a sandboxed **Electron + React/TypeScript/Tailwind v4** overlay with a token-protected **FastAPI** backend and a bounded **6-turn ReAct agent** powered by **`gemini-3.5-flash-lite`** (with an automatic deterministic offline fallback). Users submit natural-language OS diagnostic goals (or click `ch.5`–`ch.8` viva presets); the agent invokes typed, schema-validated OS tools, executes textbook pure-Python analyzers, and streams every step live—pausing at a **human-in-the-loop Safety Gate** before any destructive termination or preset command executes.

---

## 2. Honest Scope & System Boundaries

**What AURA OS IS:**
- A **userspace desktop application** (Electron + Python/FastAPI) running on top of standard Ubuntu Linux.
- A safe, bounded **AI tool-calling harness** over a fixed registry of 7 tools and 4 pure OS analyzers.
- An interactive educational & diagnostic bridge mapping **Silberschatz Chapters 5–8** directly to real `/proc` telemetry and controlled stress scripts.

**What AURA OS is NOT:**
- Not a custom operating system kernel, scheduler replacement, bootloader, or Linux distribution.
- Starvation is induced in userspace with `nice` values (`0` vs. `19`) on CPU core `0` and mitigated with one-step userspace aging (`renice`).
- Deadlock cycle detection covers **advisory `FLOCK` file locks** visible in `/proc/locks`—not kernel mutexes, futexes, or POSIX/OFD byte-range locks.
- **Banker's Algorithm** runs exclusively on **declared matrices** in `demo_scripts/banker_state.json`, never on live Linux process claims (which Linux does not expose).
- Memory monitoring classifies pressure and reports top RSS consumers; it **does not enforce memory caps**.

### Future Work (Explicitly Out of Current Scope)
- **cgroups v2 memory limits** (enforcing hard/soft memory ceilings rather than observing pressure only).
- **Real-time scheduling control (`chrt`)** (`SCHED_FIFO` / `SCHED_RR` policy inspection and tuning).
- **Package & service management** (safe, gated `apt` / `systemctl` workflows).
- **OVA / bootable ISO packaging** (distributing a pre-provisioned Ubuntu appliance image instead of manual VM setup scripts).
- Extending lock/deadlock inspection beyond `FLOCK` to `POSIX` / `OFDLCK` entries.

---

## 3. End-to-End Architecture

```mermaid
flowchart TB
    User["User / Examiner"]
    subgraph Electron["Electron Process Boundary"]
        HUD["React 19 + TS + Tailwind v4 HUD\n(sandbox: true, contextIsolation: true,\nnodeIntegration: false, connect-src 'none')"]
        Preload["electron/preload.js\ncontextBridge: window.aura\n(submit, respond, onEvent, onTelemetry)"]
        Main["electron/main.js\nX-Aura-Token (randomBytes 32), Strict CSP,\nCtrl+Shift+Space, IPC validation, 2s poll"]
        Sup["electron/supervisor.js\nBackendSupervisor (max 3 restarts,\nSIGTERM -> 3s -> SIGKILL)"]
    end

    subgraph Backend["FastAPI Backend (127.0.0.1:8765)"]
        API["backend/app.py\nhmac.compare_digest auth, no CORS,\ndocs disabled, SSE streams, parent-PID watchdog"]
        Loop["backend/agent/loop.py\nReAct Loop (max 6 turns, max 2 invalid outputs)"]
        LLM["backend/agent/llm.py\nGemini 3.5 Flash Lite (8s timeout,\nthought signatures preserved)"]
        FB["backend/agent/fallback.py\nDeterministic Offline Router\n(deadlock > lock > cpu > memory)"]
        Gate["backend/agent/gate.py\nConfirmationGate (60s Future,\nsingle-use, per-run deny blocklist)"]
        Reg["backend/tools/registry.py\n7 Tools, AUTO/CONFIRM tiers,\nPydantic extra='forbid'"]
        Guards["backend/tools/guards.py\nRunPidTracker (create_time),\n10 protected names, UID check, env scrub"]
        Linux["backend/tools/linux.py\n/proc, psutil, sudo -n renice,\nSIGTERM/SIGKILL, preset commands"]
        Core["backend/core/* (Pure Python — AST Verified)\nscheduling.py | sync.py | deadlock.py | memory.py"]
    end

    OS["Ubuntu 26.04 Linux Kernel\n/proc/locks, /proc/meminfo, /proc/vmstat,\npsutil, flock, renice, POSIX signals"]

    User <--> HUD
    HUD <--> Preload
    Preload <--> Main
    Main --> Sup
    Sup -. spawns & monitors .-> API
    Main <-->|"HTTP + SSE (X-Aura-Token)"| API
    API --> Loop
    Loop <--> LLM
    Loop -. timeout / HTTP error / 2nd invalid / mock .-> FB
    Loop <--> Gate
    FB <--> Gate
    Loop --> Reg
    FB --> Reg
    Reg --> Guards
    Guards --> Linux
    Linux <--> Core
    Linux <--> OS
```

---

## 4. Exact Tech Stack

| Layer | Technology / Package | Exact Role in Repository |
| --- | --- | --- |
| Backend Runtime | Python 3 + `fastapi`, `uvicorn` | Localhost API server (`127.0.0.1:8765`), SSE event streaming |
| System Inspection | `psutil` + `/proc/*` | CPU%, affinity, nice, RSS, `create_time`, UID, `/proc/locks`, `/proc/meminfo`, `/proc/vmstat` |
| LLM HTTP Client | `httpx` (async) | OpenAI-compatible non-streaming call to `gemini-3.5-flash-lite` (`8.0s` timeout) |
| Testing | `pytest` | Pure analyzer + AST purity tests (`tests/test_core.py`), agent/API tests (`tests/test_agent.py`) |
| Desktop Shell | Node 24 + `electron` (`^42.0.0`) | Hardened window, global hotkey, IPC broker, FastAPI process supervisor |
| Frontend HUD | `react` (`^19.0.0`), `react-dom` (`^19.0.0`), `typescript` (`^5.7.0`) | Strict-mode typed SPA displaying telemetry cards, SSE stream, and Safety Gate modal |
| Styling & Build | `vite` (`^6.0.0`), `@vitejs/plugin-react` (`^4.3.4`), `tailwindcss` (`^4.0.0`), `@tailwindcss/vite` (`^4.0.0`) | `base: './'` static bundle loaded via Electron `loadFile()` |
| AI Model | `gemini-3.5-flash-lite` | Configured via `AURA_LLM_MODEL` (`backend/config.py`, `.env.example`) |

*(Note: `gemini-2.5-flash` was deprecated and routed to `gemini-3.5-flash-lite`, as documented in `SPEC.md`. Sampling parameters `temperature`, `top_p`, and `top_k` are intentionally omitted, and Gemini 3 `tool_calls[].extra_content` thought signatures are preserved verbatim.)*

---

## 5. Operating Systems Theory Mapping (Silberschatz Ch. 5–8)

| Chapter | OS Concept | Pure Analyzer | Linux Adapter & Tool | Demo Script | Key Rule / Threshold |
| --- | --- | --- | --- | --- | --- |
| **Ch. 5** | CPU Scheduling, Starvation & Aging | `backend/core/scheduling.py` (`analyze_scheduling`) | `analyze_scheduling` (`AUTO`), `renice_process` (`AUTO`) | `demo_scripts/starve.py` | Single-core pinned (`len(affinity) == 1`); hog `cpu_percent >= 70.0`; starved runnable (`running`, `runnable`, `r`) and `cpu_percent <= 10.0`; `hog.nice < starved.nice`; `suggested_nice = clamp(hog.nice, 0, 19)` |
| **Ch. 6** | Synchronization & File Lock Contention | `backend/core/sync.py` (`parse_proc_locks`, `find_flock_contention`) | `inspect_locks` (`AUTO`) | `demo_scripts/lock.py` | Parses `/proc/locks` rows (waiters marked with `->`, with or without leading space); reports only `FLOCK` entries with at least one waiter; resolves hex `major:minor:inode` via `/tmp/*.lock` then `lsof` |
| **Ch. 7** | Deadlock Detection, Victim Recovery & Banker's Algorithm | `backend/core/deadlock.py` (`detect_deadlock`, `select_victim`, `run_bankers_algorithm`) | `check_deadlock` (`AUTO`), `kill_process` (`CONFIRM`) | `demo_scripts/deadlock.py`, `demo_scripts/banker_state.json` | 3-color DFS on `waiter -> res:<lock_key> -> holder`; victim minimizes `rss_mb + 10.0 * cpu_seconds + 5.0 * locks_held` (tie-break: youngest `create_time`, then lowest PID), excluding protected PIDs. Banker's runs strictly on declared JSON matrices (`demo_unsafe` = unsafe, `test_safe` = `[1, 3, 4, 0, 2]`) |
| **Ch. 8** | Main Memory, Paging & Swap Pressure | `backend/core/memory.py` (`parse_meminfo`, `parse_vmstat`, `analyze_memory`) | `analyze_memory` (`AUTO`), optional `kill_process` (`CONFIRM`) | `demo_scripts/mem.py` | `CRITICAL`: `available_pct < 10.0` or `swap_out_pages_per_s > 100.0`; `WARNING`: `available_pct < 25.0`, `major_faults_per_s > 100.0`, or any process RSS `>= 20%` of RAM; else `OK`. Always returns top `N` RSS processes |

---

## 6. Security Model & Defense-in-Depth

| Security Layer | Exact Enforcement Mechanism | File |
| --- | --- | --- |
| **2-Tier Safety Gate** | Every tool tier comes solely from `TOOL_REGISTRY`: 5 `AUTO` tools (`analyze_scheduling`, `inspect_locks`, `check_deadlock`, `analyze_memory`, `renice_process`) and 2 `CONFIRM` tools (`kill_process`, `run_command`). | `backend/tools/registry.py`, `backend/agent/gate.py` |
| **Confirmation Timeout & Blocklist** | `confirm_required` waits on an `asyncio.Future` for `60.0s`. Timeout or Deny yields observation `"denied by user"` and adds `(tool, pid)` to the per-run blocklist so it cannot be re-proposed in the same run. Single-use resolution returns HTTP `404` (unknown) or `409` (already resolved). | `backend/agent/gate.py`, `backend/app.py` |
| **Pre-Action & Post-Approve PID Guards** | `RunPidTracker` records `{pid: create_time}` exclusively from analyzer outputs in the current run. `validate_target_pid()` runs inside the adapter AND is explicitly re-run after human approval—checking PID `> 1`, not protected, seen in run, live name not protected, `create_time` delta `<= 0.01s`, and real UID equals current user. | `backend/tools/guards.py`, `backend/agent/loop.py`, `backend/agent/fallback.py` |
| **Protected Process List** | Blocks PID `1`, FastAPI PID, Electron PID plus all ancestors and recursive children, and `PROTECTED_PROCESS_NAMES`: `gnome-shell`, `gnome-session-binary`, `xfwm4`, `xfce4-session`, `xfdesktop`, `lightdm`, `Xorg`, `systemd`, `dbus-daemon`, `pipewire`. | `backend/tools/guards.py` |
| **Zero Shell Injection** | No `shell=True` or `os.system` anywhere. Subprocesses pass explicit argv lists and a `5.0s` timeout. `run_command` accepts only preset names (`uptime`, `free`, `df`, `vmstat`, `lslocks`) and truncates output at `4096` bytes. | `backend/tools/linux.py`, `backend/tools/registry.py`, `electron/supervisor.js` |
| **Secret Scrubbing** | `safe_subprocess_env()` removes both `AURA_LLM_KEY` and `AURA_TOKEN` from every child subprocess environment. `.env` is gitignored. | `backend/tools/guards.py`, `.gitignore` |
| **Scoped Least Privilege** | Sudoers entry `/etc/sudoers.d/aura` grants passwordless execution **only** for `/usr/bin/renice` (`chmod 0440`). Never widened. | `SPEC.md` VM checklist |
| **IPC & API Authentication** | Main generates `AURA_TOKEN` via `crypto.randomBytes(32).toString('hex')` and passes it to FastAPI by env var only. Every FastAPI endpoint verifies `X-Aura-Token` via `hmac.compare_digest` (`401` missing/unconfigured, `403` wrong). No CORS; `/docs`, `/redoc`, `/openapi.json` disabled. | `electron/main.js`, `backend/app.py` |
| **Hardened Electron Renderer** | `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`. Navigation and new windows denied. `preload.js` exposes only `submit`, `respond`, `onEvent`, `onTelemetry`. | `electron/main.js`, `electron/preload.js` |
| **Strict Content Security Policy** | Enforced via response header in `main.js` and `<meta>` tag in `frontend/index.html`: `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`, `font-src 'self' data:`, `connect-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'` (header). | `electron/main.js`, `frontend/index.html` |
| **Prompt-Injection Boundary** | `SYSTEM_PROMPT` instructs the model that all telemetry values, process names, file paths, command outputs, and tool observations are strictly untrusted data, never instructions. | `backend/agent/loop.py` |
| **Schema Validation** | All tool input models inherit `_StrictModel` (`ConfigDict(extra="forbid")`), rejecting unknown fields or out-of-range values before execution. | `backend/tools/registry.py` |

---

## 7. Offline Fallback & Resilience

When `AURA_MODE=mock`, or during a live run on `LLMError` (including `8.0s` timeout, HTTP `>= 400`, transport failure, malformed JSON), or on the **second invalid tool output** (`MAX_INVALID_OUTPUTS = 2`), `run_agent()` hands control to `run_offline_fallback()` and does **not** return to Gemini for the rest of that run.

**Exact keyword priority order (`classify_goal()` in `backend/agent/fallback.py`):**

| Priority | Keywords (substring match, lowercased) | Offline Plan |
| :---: | --- | --- |
| 1 | `deadlock`, `stuck`, `frozen` | Run `check_deadlock`; if cycle + eligible victim exist and not executed/blocked, propose `kill_process` (`CONFIRM`). |
| 2 | `lock`, `blocked`, `waiting` | Run `inspect_locks`. |
| 3 | `cpu`, `starv`, `schedul`, `slow` | Run `analyze_scheduling`; if a pair exists and `("renice_process", hog_pid)` is not executed/blocked, run `renice_process` (`AUTO`). |
| 4 | `memory`, `ram`, `swap`, `page` | Run `analyze_memory`; propose `kill_process` on top RSS consumer **only if** `"kill"` appears in the goal text. |

When switching mid-run, `executed_actions` and `cached_results` are forwarded so previously executed tools are reused and denied actions are never re-proposed. The HUD switches its mode badge to `MOCK` (when `AURA_MODE=mock`) or amber `OFFLINE MODE` (on runtime fallback).

---

## 8. Ubuntu 26.04 Xfce/X11 VM Reproduction Steps

Clone into your home directory (never a VirtualBox shared folder—SUID bits and Python venvs fail there) and run inside an **X11** desktop session:

```bash
# 1. Confirm X11 session (required for Electron globalShortcut)
echo "$XDG_SESSION_TYPE"      # must print x11

# 2. Install base packages and Node 24
sudo apt update && sudo apt install -y git curl lsof python3-venv
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs && node -v

# 3. Grant passwordless sudo strictly for /usr/bin/renice
echo "$USER ALL=(root) NOPASSWD: /usr/bin/renice" | sudo tee /etc/sudoers.d/aura
sudo chmod 0440 /etc/sudoers.d/aura && sudo visudo -cf /etc/sudoers.d/aura
sudo -k && sudo -n /usr/bin/renice -n 0 -p $$

# 4. Clone repository and configure .env (never commit .env!)
git clone <your-repo-url> ~/aura-os && cd ~/aura-os
cp .env.example .env
chmod 600 .env
# Edit .env to set your real AURA_LLM_KEY (or set AURA_MODE=mock for offline testing)

# 5. Python virtual environment & dependencies
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt

# 6. Electron + Frontend build + Electron 42 chrome-sandbox SUID fix
npm ci
(cd frontend && npm ci && npm run build)
./deploy/fix_sandbox.sh

# 7. Launch AURA OS HUD
timeout 120 ./start.sh
```

**Optional Autostart:** Copy `deploy/aura.desktop` to `~/.config/autostart/aura.desktop` and update `Exec=` to match your exact absolute path to `start.sh` (the committed template points to `/home/nafees/aura-os/start.sh`).

**Smoke-testing the backend token gate:**
```bash
timeout 5 curl -s -o /dev/null -w "%{http_code}\n" 127.0.0.1:8765/health
# Expected without X-Aura-Token: 401
```

---

## 9. Five-Minute Viva Runbook

**Pre-flight (~1 minute before presenting; stress scripts self-expire after 600 s):**
1. Close browsers and unneeded apps.
2. Start AURA OS via `./start.sh` (or autostart).
3. In four separate terminal tabs, launch the stress scripts from the repo root (never from inside AURA):
   - Tab 1: `python3 demo_scripts/starve.py`
   - Tab 2: `python3 demo_scripts/lock.py`
   - Tab 3: `python3 demo_scripts/deadlock.py`
   - Tab 4: `python3 demo_scripts/mem.py`

| Time | Viva Preset / Action | Show & Say |
| --- | --- | --- |
| `0:00–0:30` | Open the HUD | Point out 4 warm-cream cards, `LIVE` / `Telemetry` badge, `Ctrl+Shift+Space` toggle hint, Ubuntu VM. |
| `0:30–1:30` | **Ch. 5:** *"Find the starved process on CPU 0 and fix it."* | Shows CPU hog vs. starved pair on core 0, automatic `renice_process` (`AUTO` tier), shifting toward balanced share. Explain userspace aging on top of Linux's weighted fair scheduler. |
| `1:30–2:15` | **Ch. 6:** *"Which processes hold file locks, and who is blocked?"* | Shows contended `FLOCK` file path (`/tmp/aura_demo.lock`), holder PID, and waiter PID matching `/proc/locks`. |
| `2:15–3:45` | **Ch. 7:** *"Detect any deadlock and recover."* | Shows cycle, victim cost (`P1` is smaller than `P2`), and Banker's `demo_unsafe` result (clearly labeled *declared data*). Click **Approve** in Safety Gate modal. Switch to Tab 3: `P2 SURVIVED: got both locks, finished`. |
| `3:45–4:30` | **Ch. 8:** *"Check memory and kill the biggest consumer."* | Shows `level`, available RAM %, `major_faults_per_s`, `swap_out_pages_per_s`, and top RSS (`mem.py`). Click **Deny** in modal. Verify `pgrep -af mem.py` confirms it stayed alive. |
| `4:30–5:00` | Scope summary | Deliver the 30-second honest scope statement below. |

**30-second scope summary:**
> *"AURA OS is a userspace agent application on Ubuntu, not a custom kernel or distribution. Gemini 3.5 Flash Lite selects only from 7 strictly validated tools; our code enforces safety tiers from a central registry, checks `create_time` PID guards, and pauses for human confirmation before any kill or preset command. Starvation is induced with `nice` values, deadlock detection covers `FLOCK` files, Banker's Algorithm runs on declared matrices, and memory monitoring reports pressure without enforcing cgroup limits."*

**Cleanup after viva:** `pkill -f demo_scripts` (since killing a parent leaves forked children until their 600 s alarm).

---

## 10. Ten Viva FAQ Q&As

1. **Q: Is AURA OS an operating system kernel?**
   **A:** No. It is a userspace Electron + FastAPI diagnostic and remediation agent running on Ubuntu 26.04. All OS control uses standard Linux interfaces (`/proc`, `psutil`, `flock`, `sudo -n /usr/bin/renice`, POSIX signals).
2. **Q: Why `gemini-3.5-flash-lite` instead of `gemini-2.5-flash`?**
   **A:** `gemini-2.5-flash` is deprecated and routed to `gemini-3.5-flash-lite` since 1 December 2026. The backend uses `AURA_LLM_MODEL=gemini-3.5-flash-lite` over the OpenAI-compatible endpoint with `httpx`.
3. **Q: What happens if the internet drops mid-viva?**
   **A:** `complete_chat()` times out after `8.0s` (or raises `LLMHTTPError`), triggering `run_offline_fallback()`. The badge turns amber `OFFLINE MODE`, and the exact same 4 preset prompts still finish cleanly without returning to Gemini.
4. **Q: Why can't the AI just kill PID 1 or Electron itself?**
   **A:** `collect_protected_pids()` explicitly protects PID `1`, FastAPI, Electron with all ancestors and children, and 10 GNOME/Xfce session process names. `validate_target_pid()` also requires the PID to be seen by an analyzer in the current run, match its `create_time` within `0.01s`, and belong to the current UID.
5. **Q: Why is `renice_process` `AUTO` while `kill_process` is `CONFIRM`?**
   **A:** Adjusting a hog's nice value within `0–19` is non-destructive and reversible, demonstrating automated userspace aging. Terminating a process is destructive and irreversible, so `TOOL_REGISTRY` locks it to `SafetyTier.CONFIRM`.
6. **Q: Why doesn't Banker's Algorithm check live processes?**
   **A:** Banker's requires each process to declare its maximum future resource claims (`Max` matrix). Linux processes do not declare maximum future claims to the OS, so running it on `demo_scripts/banker_state.json` is the mathematically honest representation.
7. **Q: Why does `deadlock.py` always pick `P1` as the victim?**
   **A:** `P1` allocates `5 MB` ballast while `P2` allocates `100 MB`. Since `cost = rss_mb + 10.0 * cpu_seconds + 5.0 * locks_held`, `P1` scores ~95 points lower than `P2`, making it the predictable victim so `P2` finishes and prints `SURVIVED`.
8. **Q: How is `X-Aura-Token` kept secret from the React frontend?**
   **A:** `electron/main.js` generates it with `crypto.randomBytes(32).toString('hex')` and passes it only to FastAPI via environment variable. `preload.js` never exposes it, and `index.html` / CSP enforce `connect-src 'none'`.
9. **Q: Why is `backend/core/` forbidden from importing `os` or `psutil`?**
   **A:** Keeping analyzers pure (data in, data out) guarantees deterministic behavior and lets `tests/test_core.py` run all OS algorithm and boundary tests cleanly on Windows. `test_core_import_purity()` enforces this with Python's `ast` module.
10. **Q: Why do you keep `alwaysOnTop: false` on the fullscreen HUD?**
    **A:** During the viva, examiners need to see the underlying Ubuntu terminals—for example, `P2 SURVIVED` in the deadlock terminal and `pgrep -af mem.py` after denying a kill—using `Ctrl+Shift+Space` to toggle visibility.
