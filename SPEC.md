# AURA OS: 48-hour implementation plan

For Nexus · 25 December 2026

## 1. Architecture, IPC security and stack

**One forced change to the locked spec:** `gemini-2.5-flash` is deprecated, and since 1 December 2026 requests to it are routed to `gemini-3.5-flash-lite` ([release notes](https://aistudio.google.com/docs/changelog)). Set `AURA_LLM_MODEL=gemini-3.5-flash-lite`. Base URL and `httpx` stay the same.

```
React HUD (sandboxed renderer)
   |  window.aura.*            preload.js (contextBridge)
   |  ipcRenderer.invoke  /  webContents.send
Electron Main                  token, supervisor, hotkey
   |  HTTP + SSE               127.0.0.1:8765, X-Aura-Token
FastAPI
   |
ReAct harness  <->  Gemini  |  offline router
   |
2-tier safety gate             AUTO  |  CONFIRM
   |
7 tools  <->  4 pure analyzers
   |
Ubuntu: /proc, psutil, flock, renice, signals
```

**Endpoints** (all require the token, compared with `hmac.compare_digest`):

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Readiness, mode (live or mock) |
| `GET /telemetry` | 4 cards, polled by Main every 2 s |
| `POST /runs` `{goal}` | Returns `run_id`; 409 if a run is active |
| `GET /runs/{id}/events` | SSE: `thought`, `tool_call`, `observation`, `confirm_required`, `final`, `error` |
| `POST /runs/{id}/actions/{action_id}` `{approve}` | Single-use answer to a pending action |

**IPC and process rules**

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, strict CSP, no navigation or new windows. Preload exposes only `submit`, `respond`, `onEvent`, `onTelemetry`. Main validates every argument.
- Main creates the token with `crypto.randomBytes(32)` and passes it to FastAPI by environment variable. The renderer never sees it. No CORS; API docs routes disabled.
- Main takes a single-instance lock, restarts FastAPI at most 3 times, sends SIGTERM on quit and SIGKILL after 3 s. FastAPI also exits if its parent PID changes, so no orphan holds port 8765.
- `Ctrl+Shift+Space` shows and hides the frameless fullscreen HUD. Do not set always-on-top: you need the terminals during the viva.
- Vite needs `base: './'`, or the built app loads a blank window.

**pip (5):** `fastapi`, `uvicorn`, `psutil`, `httpx`, `pytest`

**npm:** root: `electron` (dev). `frontend/`: `react`, `react-dom`; dev: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `tailwindcss`, `@tailwindcss/vite`.

### VM Hour-0 checklist

Log in through the gear menu as **Ubuntu on Xorg**.

```bash
echo $XDG_SESSION_TYPE        # must print x11
sudo apt update && sudo apt install -y git curl lsof python3-venv
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs && node -v
echo "$USER ALL=(root) NOPASSWD: /usr/bin/renice" | sudo tee /etc/sudoers.d/aura
sudo chmod 0440 /etc/sudoers.d/aura && sudo visudo -cf /etc/sudoers.d/aura
sudo -k && sudo -n /usr/bin/renice -n 0 -p $$
```

Create `~/aura.env` (`chmod 600`) and copy it to `.env` after cloning:

```
AURA_LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
AURA_LLM_MODEL=gemini-3.5-flash-lite
AURA_LLM_KEY=your-key
AURA_MODE=live
```

Smoke-test the key before writing any agent code, and check your project's rate limits in AI Studio:

```bash
set -a; . ~/aura.env; set +a
curl -sS -m 15 "${AURA_LLM_BASE_URL}chat/completions" \
  -H "Authorization: Bearer $AURA_LLM_KEY" -H "Content-Type: application/json" \
  -d '{"model":"gemini-3.5-flash-lite","reasoning_effort":"low","messages":[{"role":"user","content":"reply ok"}]}'
```

**chrome-sandbox** (after every `npm ci`). Since [Electron 42](https://electronjs.org/blog/electron-42-0) the binary is not downloaded at install time, so fetch it first:

```bash
npx install-electron
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Clone into your home directory, not a VirtualBox shared folder (SUID and venvs break there).

## 2. Repository tree and AGENTS.md

```
aura-os/
  AGENTS.md  .gitattributes  .gitignore  .env.example
  requirements.txt  package.json  package-lock.json  start.sh
  backend/
    __init__.py  app.py  config.py  smoke.py
    core/    scheduling.py  sync.py  deadlock.py  memory.py
    tools/   registry.py  linux.py  guards.py
    agent/   loop.py  llm.py  gate.py  fallback.py
  electron/  main.js  preload.js  supervisor.js
  frontend/  package.json  vite.config.ts  tsconfig.json  index.html
    src/     main.tsx  App.tsx  index.css  types.ts  global.d.ts
             components/ CommandBar  Log  Cards  ConfirmModal  Badge
  deploy/    aura.desktop  fix_sandbox.sh
  demo_scripts/ starve.py  lock.py  deadlock.py  mem.py  banker_state.json
  tests/     test_core.py
```

`.gitattributes`:

```
* text=auto eol=lf
*.png binary
```

`.gitignore`:

```
.venv/
node_modules/
.env
__pycache__/
frontend/dist/
```

Windows does not set the executable bit. Run `git update-index --chmod=+x start.sh deploy/fix_sandbox.sh` after the first `git add`.

`AGENTS.md`:

1. `backend/core/` is pure: no `os`, `psutil`, `subprocess`, `fcntl` or file I/O. Data in, data out. A test checks its imports with `ast`.
2. Every verification command is wrapped in `timeout`. Never leave uvicorn, Electron, `vite dev` or a demo script running in the foreground. On the host use Git Bash, because Windows `timeout.exe` is a different command.
3. No `shell=True` or `os.system`. Subprocesses take argv lists and a timeout, with `AURA_LLM_KEY` removed from their environment.
4. Windows host runs only `pytest tests/test_core.py`, `tsc` and `vite build`. Linux adapters, demo scripts and Electron are tested only in the Ubuntu guest.
5. Safety tier comes only from the registry. Every `kill` or `renice` goes through `guards.py`. Never widen sudoers.
6. No new dependencies or tools. Never commit `.env`. Make fixes on the host and `git pull` them into the guest.

## 3. Agent loop, tools and analyzer rules

### ReAct loop (max 6 turns)

1. **Receive** the goal; build the system prompt and tool schemas. Telemetry text is data, never instructions.
2. **Reason:** one non-streaming Gemini call inside `asyncio.wait_for(..., 8)`. The HUD streams harness events, not tokens.
3. **Validate** tool arguments with Pydantic (`extra='forbid'`). On bad JSON or args, return the error and retry once, then fall back.
4. **Gate:** read the tier from the registry. AUTO runs; CONFIRM pauses.
5. **Act and observe:** run guards, execute, append a `role: tool` message with the matching `tool_call_id`.
6. **Finish** on a text answer or at turn 6.

Gemini 3 rejects tool follow-ups that lose the [thought signature](https://ai.google.dev/gemini-api/docs/thought-signatures). Append the returned assistant message **unchanged**, including `tool_calls[].extra_content`. Do not send `temperature`, `top_p` or `top_k`.

**Confirmation lifecycle:** emit `confirm_required` (action ID, tool, PID, name, reason), then await a Future for 60 s. Timeout or Deny becomes the observation `denied by user`, and the same tool and PID cannot be proposed again in that run. On Approve, run all guards again before acting.

**PID safety:** `kill` and `renice` accept only PIDs returned by an analyzer in this run. The harness records each `create_time` and compares it just before acting, so the model never handles it. Blocked: PID 1, FastAPI, Electron with its ancestors and children, desktop session processes (`gnome-shell`, `gnome-session-binary`, `Xorg`, `systemd`, `dbus-daemon`, `pipewire`) and other users' PIDs.

**Offline fallback:** used when `AURA_MODE=mock`, or on timeout, HTTP error or the second invalid output. It finishes the current run without returning to Gemini, never repeats an executed or denied action, and sets the OFFLINE MODE badge. Match in this order:

| Keywords | Plan |
| --- | --- |
| deadlock, stuck, frozen | `check_deadlock`, then propose killing the victim |
| lock, blocked, waiting | `inspect_locks` |
| cpu, starv, schedul, slow | `analyze_scheduling`, then `renice_process` if a victim exists |
| memory, ram, swap, page | `analyze_memory`; propose a kill only if the goal says kill |

### Tool registry

| Tool | Tier | Pydantic input | Linux API or command | Returns |
| --- | --- | --- | --- | --- |
| `analyze_scheduling` | AUTO | `sample_s` 0.5–5, default 2 | psutil CPU%, nice, affinity, status | Hog and starved pairs, suggested nice |
| `inspect_locks` | AUTO | none | `/proc/locks`, `os.stat`, `lsof` | Holder and waiters per file |
| `check_deadlock` | AUTO | none | lock data, `banker_state.json` | Cycle, victim, Banker result |
| `analyze_memory` | AUTO | `sample_s` 0.5–5, `top_n` 1–10 | `/proc/meminfo`, `/proc/vmstat`, psutil | Level, fault and swap rates, top RSS |
| `renice_process` | AUTO | `pid` > 1, `nice` 0–19 | `sudo -n /usr/bin/renice -n N -p PID` | Old and new nice |
| `kill_process` | CONFIRM | `pid` > 1, `reason` ≤ 200 chars | SIGTERM, wait 3 s, SIGKILL | Exit status |
| `run_command` | CONFIRM | `name`: `uptime`, `free`, `df`, `vmstat` or `lslocks` | Fixed argv, 5 s timeout | Exit code, output ≤ 4 KB |

`run_command` takes a preset name, not free text, so it cannot read `.env` or process environments.

Adapter details: for CPU%, call `cpu_percent(None)` on each `Process`, sleep `sample_s`, then call it again on the same objects. For locks, match `major:minor:inode` (major and minor in hex) against `os.stat()` of `/tmp/*.lock` first, then fall back to `lsof`.

### Pure analyzer rules

- **Scheduling:** group processes pinned to a single core. Starved = runnable and CPU ≤ 10%. Hog = same core, CPU ≥ 70%, lower nice than the starved one. Suggested nice = the hog's nice, clamped to 0–19 (one aging step).
- **Synchronization:** parse `/proc/locks` text. Lines containing `->` are waiters; others are holders. Group by `major:minor:inode`; report only FLOCK entries with waiters as contention.
- **Deadlock:** edges are waiter → resource → holder. DFS with three colours; a back edge is a cycle. Victim = lowest `rss_mb + 10*cpu_seconds + 5*locks_held`, tie goes to the youngest, protected PIDs excluded. **Banker's Algorithm runs only on the declared matrices in `banker_state.json`, not on live Linux resources.** It scans by process index, repeating until no progress, and returns safe or unsafe with the sequence.
- **Memory:** CRITICAL if available < 10% or swap-out > 100 pages/s. WARNING if available < 25%, major faults > 100/s, or one process holds ≥ 20% of RAM. Otherwise OK. Always list top RSS consumers.

## 4. Demo stress scripts

Each process sets its own alarm, because `fork` does not inherit a pending one. Launch from terminals, never from AURA.

`starve.py` (both children share a session, so autogrouping does not cancel the nice difference):

```python
#!/usr/bin/env python3
import os, signal

signal.alarm(600)
os.sched_setaffinity(0, {0})
for nice in (0, 19):
    pid = os.fork()
    if pid == 0:
        signal.alarm(600)
        os.nice(nice)
        while True:
            pass
    print(f"pid={pid} nice={nice} cpu=0", flush=True)
for _ in range(2):
    os.wait()
```

`lock.py`:

```python
#!/usr/bin/env python3
import fcntl, os, signal, time

signal.alarm(600)
for role, delay in (("holder", 0), ("waiter", 1)):
    if os.fork() == 0:
        signal.alarm(600)
        time.sleep(delay)
        f = open("/tmp/aura_demo.lock", "w")
        print(f"{role} pid={os.getpid()} requesting", flush=True)
        fcntl.flock(f, fcntl.LOCK_EX)
        print(f"{role} pid={os.getpid()} acquired", flush=True)
        time.sleep(600)
        os._exit(0)
for _ in range(2):
    os.wait()
```

`deadlock.py` (P1 is smaller, so it is the predictable victim):

```python
#!/usr/bin/env python3
import fcntl, os, signal, time

A, B = "/tmp/aura_a.lock", "/tmp/aura_b.lock"
signal.alarm(600)
for name, first, second, mb in (("P1", A, B, 5), ("P2", B, A, 100)):
    if os.fork() == 0:
        signal.alarm(600)
        ballast = bytearray(b"x") * (mb << 20)
        f1 = open(first, "w")
        fcntl.flock(f1, fcntl.LOCK_EX)
        print(f"{name} pid={os.getpid()} holds {first}", flush=True)
        time.sleep(2)
        f2 = open(second, "w")
        fcntl.flock(f2, fcntl.LOCK_EX)
        print(f"{name} SURVIVED: got both locks, finished", flush=True)
        os._exit(0)
for _ in range(2):
    pid, status = os.wait()
    print(f"pid={pid} exit={os.waitstatus_to_exitcode(status)}", flush=True)
```

`mem.py` (re-faults one chunk each second so page-fault rates stay visible):

```python
#!/usr/bin/env python3
import mmap, os, signal, time

CAP_MB, FLOOR_MB, STEP_MB = 1536, 1200, 128

def available_mb():
    with open("/proc/meminfo") as f:
        for line in f:
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) // 1024

def touch(m):
    for off in range(0, len(m), mmap.PAGESIZE):
        m[off] = 1

signal.alarm(600)
chunks = []
while len(chunks) * STEP_MB < CAP_MB and available_mb() - STEP_MB > FLOOR_MB:
    m = mmap.mmap(-1, STEP_MB << 20,
                  flags=mmap.MAP_PRIVATE | mmap.MAP_ANONYMOUS)
    touch(m)
    chunks.append(m)
    time.sleep(0.2)
print(f"pid={os.getpid()} holding {len(chunks) * STEP_MB} MB", flush=True)
while True:
    if chunks:
        chunks[0].madvise(mmap.MADV_DONTNEED)
        touch(chunks[0])
    time.sleep(1)
```

`banker_state.json` (textbook 10, 5, 7 instance system):

```json
{
  "demo_unsafe": {
    "available": [2,1,0],
    "allocation": [[0,3,0],[3,0,2],[3,0,2],[2,1,1],[0,0,2]],
    "max": [[7,5,3],[3,2,2],[9,0,2],[2,2,2],[4,3,3]]
  },
  "test_safe": {
    "available": [3,3,2],
    "allocation": [[0,1,0],[2,0,0],[3,0,2],[2,1,1],[0,0,2]],
    "max": [[7,5,3],[3,2,2],[9,0,2],[2,2,2],[4,3,3]]
  }
}
```

Checked by hand: in `demo_unsafe`, no process's need fits `[2,1,0]`, so it is unsafe. `test_safe` gives P1, P3, P4, P0, P2.

## 5. Two-day build plan

36 working hours; the other 12 are sleep and buffer. Commit at the end of each host phase. In the guest: `git pull` first, with the venv active.

### Day 1

**H0–2 · Guest (Ubuntu VM).** Run the Hour-0 checklist and take a snapshot. Verify: the `sudo -n` and `curl` commands in section 1. Done: `x11`, Node 24, no password prompt, Gemini answers.

**H2–3 · Host (Windows).** Tree, `AGENTS.md`, `.gitattributes`, `.gitignore`, `requirements.txt`, both `package.json` files; push. Verify: `git ls-files --eol start.sh` and `git status --ignored`. Done: LF endings, nothing secret or generated is tracked.

**H3–7 · Host.** `backend/core/*.py`, `tests/test_core.py`: lock parsing, 2-cycle, no cycle, victim choice, both Banker states, memory levels, scheduling pair, import purity. Verify: `timeout 60 python -m pytest tests/test_core.py -q` Done: all pass on Windows.

**H7–9 · Host.** The five files in `demo_scripts/`. Push. Verify: `timeout 30 python -m py_compile demo_scripts/*.py` Done: compiles (do not run on Windows).

**H9–10 · Guest.** Run each script. Verify: `timeout 8 python3 demo_scripts/deadlock.py; grep FLOCK /proc/locks` run in two terminals; `ps -o pid,ni,psr,pcpu,rss,cmd -C python3`. Done: `->` lines visible, nice 19 child near 1–2% CPU, `mem.py` reaches its cap. Note that `timeout` kills only the parent, so clean up with `pkill -f demo_scripts`.

**H10–14 · Host.** `tools/registry.py`, `linux.py`, `guards.py`, `smoke.py` (runs one tool and prints JSON; `--pid` for actions), `config.py`. Verify: core tests again. Done: 7 schemas defined, guards cover every action path.

**H14–16 · Guest.** Fix adapters against real `/proc`. Verify: `timeout 20 python -m backend.smoke inspect_locks`, then the other three analyzers, one `renice_process`, and `kill_process` on PID 1. Done: all four detect their script; renice works; PID 1 is refused.

### Day 2

**H16–20 · Host.** `agent/*.py`, `app.py`. Mock mode first, then Gemini. Verify: core tests; `timeout 30 python -c "import backend.app"` Done: import is clean and the API matches section 1.

**H20–22 · Guest.** Run the API under `AURA_TOKEN=dev timeout 600 uvicorn backend.app:app --host 127.0.0.1 --port 8765` in its own terminal, after sourcing `.env`. Verify: with `curl -m 70`, post a run, read events, approve one kill, deny one, let one time out; repeat in mock mode. Done: a live multi-turn tool call succeeds with no 400, and all gate paths behave.

**H22–27 · Host.** `electron/*.js`, `frontend/`, `start.sh` (cd to repo, source `.env`, exec Electron), `deploy/`. Verify: `cd frontend && timeout 120 npx tsc --noEmit && timeout 180 npm run build` Done: build is clean. **Hour 27: check the cut list.**

**H27–30 · Guest.** Install and integrate. Verify: `python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt`, `npm ci`, `(cd frontend && npm ci && npm run build)`, `deploy/fix_sandbox.sh`, `timeout 120 ./start.sh`. Done: HUD opens, hotkey toggles, cards update, one prompt works end to end. If Vite reports a missing Linux rollup or Tailwind binary, delete `frontend/node_modules` and its lockfile in the guest and run `npm install`.

**H30–33 · Host, then Guest.** Fix integration bugs. Verify: core tests and build on host; all four prompts in guest. Done: two clean passes; no backend process left after quit.

**H33–36 · Guest.** Install `deploy/aura.desktop` into `~/.config/autostart/` (absolute path to `start.sh`), reboot, rehearse in live and mock mode, snapshot. Verify: `timeout 5 curl -s -o /dev/null -w "%{http_code}" 127.0.0.1:8765/health` returns 401 or 403 without the token. Done: the demo passes twice after a reboot.

### Hour-27 cut list (cut from the top)

1. Visual polish, charts and animations; cards become plain numbers.
2. Autostart; launch `start.sh` by hand.
3. Fullscreen and frameless styling; keep a normal window and the hotkey.
4. `lsof` fallback; demo only `/tmp/*.lock`.
5. FastAPI auto-restart; keep clean shutdown.
6. `run_command`; leave it unregistered and say 6 tools.

Never cut: the safety gate, PID guards, mock mode or the four scripts.

## 6. Five-minute viva script

**Before (about 1 minute ahead; scripts expire after 10):** close browsers, start AURA, then `starve.py`, `lock.py`, `deadlock.py`, `mem.py` in four terminal tabs.

| Time | Action | Show and say |
| --- | --- | --- |
| 0:00–0:30 | Open the HUD | Four cards, mode badge, Ubuntu VM |
| 0:30–1:30 | **Ch. 5:** “Find the starved process on CPU 0 and fix it.” | About 98:2 split, automatic renice, then about 50:50. This is user-space aging on top of Linux's weighted fair scheduler. |
| 1:30–2:15 | **Ch. 6:** “Which processes hold file locks, and who is blocked?” | Holder and waiter PIDs; match them with `/proc/locks`. |
| 2:15–3:45 | **Ch. 7:** “Detect any deadlock and recover.” | Cycle, victim cost, Banker's unsafe result (declared data). Click **Approve**. Toggle to the terminal: P2 prints SURVIVED. |
| 3:45–4:30 | **Ch. 8:** “Check memory and kill the biggest consumer.” | RSS, fault and swap rates. Click **Deny**. `pgrep -af mem.py` shows it is alive. |
| 4:30–5:00 | Scope summary | Below |

If the network fails, the badge changes to OFFLINE MODE and the same prompts still run.

**30-second scope summary:** “AURA is an agent application on Ubuntu, not a new kernel or distribution. Gemini chooses among a fixed set of tools; our code validates every call and asks before killing anything. The starvation is induced with nice values, deadlock detection covers flock files, and Banker's Algorithm runs on declared matrices. We monitor memory but do not enforce limits.”

Your project overview still promises cgroups memory limits, `chrt`, package and service management, and an OVA or ISO. Remove or mark those as future work before the examiner reads it.
