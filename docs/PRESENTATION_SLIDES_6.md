# AURA OS — 6-Slide Presentation Blueprint

Exact 6-slide deck specification ready to build in PowerPoint or Google Slides. Total target delivery: **~4.5–5 minutes** (~45 seconds per slide), followed by Q&A. Replace `[Member N Name]` placeholders before presenting.

---

## Slide 1 — Title & Problem

- **Action Headline:** AURA OS Turns Raw Linux `/proc` Signals Into Safe, Explainable OS Diagnostics
- **Slide-Ready Bullets (4):**
  - **Team:** `[Member 1 Name]` · `[Member 2 Name]` · `[Member 3 Name]` · `[Member 4 Name]` · `[Member 5 Name]`
  - **The Gap:** Debugging starvation, locks, deadlocks, and paging means juggling fragmented CLI tools (`ps`, `lslocks`, `lsof`, `vmstat`).
  - **The Risk:** Giving an LLM a raw shell exposes PID-reuse bugs, prompt injection, and accidental kills.
  - **Our Answer:** Userspace Electron + FastAPI HUD on Ubuntu 26.04 with **7 typed tools**, **4 pure analyzers**, and a **human Safety Gate**.
- **Visual / Diagram / Screenshot Spec:**
  - Dark winter-navy hero background (`#07132F`) with warm cream accent typography (`#FFF0D8`), AURA golden phoenix emblem (`PhoenixLogo` from `frontend/src/components/FestiveArt.tsx`), and compact subtitle: *"Autonomous Resource & Diagnostics HUD · Operating Systems PBL"*.
  - Right-side minimalist contrast card: `Raw LLM + Shell (Risky)` vs. `AURA OS + Safety Gate (Bounded)`.
- **Assigned Speaker:** `[Member 1 Name]`
- **~45-Second Speaker Notes:**
  > *"Good [morning/afternoon]. We built AURA OS—a userspace diagnostic and remediation HUD on Ubuntu 26.04 that connects Silberschatz Chapters 5 through 8 directly to live Linux `/proc` data. The problem is twofold: diagnosing CPU starvation, file-lock deadlocks, and memory thrashing requires correlating scattered CLI tools, while handing an AI direct shell access is unsafe. AURA solves both by pairing `gemini-3.5-flash-lite` with seven strictly typed tools, four pure-Python textbook analyzers, and a mandatory human confirmation gate before any destructive action executes."*

---

## Slide 2 — System Architecture & Security

- **Action Headline:** Hardened Electron → FastAPI → ReAct → `/proc` Layers Block Every Unsafe Path
- **Slide-Ready Bullets (5):**
  - **Renderer Isolation:** `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, strict CSP (`connect-src 'none'`).
  - **Secret IPC Auth:** Electron Main creates a 32-byte `X-Aura-Token` (`hmac.compare_digest` in FastAPI); renderer never sees it.
  - **Central PID Guards:** `RunPidTracker` checks `create_time` (`±0.01 s`), UID match, PID `> 1`, and 10 protected GNOME/Xfce processes.
  - **Zero Shell Injection:** Argv-only subprocesses, `5 s` timeout, preset-only `run_command`, `AURA_LLM_KEY` + `AURA_TOKEN` stripped.
  - **Clean Lifecycle:** Max 3 FastAPI restarts, `SIGTERM` → 3 s → `SIGKILL`, plus 1 s parent-PID watchdog.
- **Visual / Diagram / Screenshot Spec:**
  - Horizontal or top-down layered architecture diagram: `React 19 HUD` → `preload.js (window.aura)` → `Electron Main (Token + CSP + Hotkey)` → `FastAPI 127.0.0.1:8765 (SSE)` → `ReAct Loop (Gemini / Fallback)` → `Safety Gate & Guards` → `7 Tools + 4 Pure Analyzers` → `Ubuntu /proc & psutil`.
  - Small red/amber shield icons labeling `No CORS`, `Docs Disabled`, and `sudo -n /usr/bin/renice only`.
- **Assigned Speaker:** `[Member 4 Name]`
- **~45-Second Speaker Notes:**
  > *"Our security model follows strict defense-in-depth. The React HUD runs completely sandboxed with `connect-src 'none'`—it cannot touch the network or read secrets. Only four methods cross `preload.js`. Electron Main holds a per-launch 256-bit `X-Aura-Token` checked in constant time by FastAPI, with CORS and OpenAPI docs disabled. Every subprocess strips both `AURA_LLM_KEY` and `AURA_TOKEN`, uses argv lists with no `shell=True`, and routes `kill` or `renice` through `guards.py`, which checks `create_time` to stop PID reuse and protects both GNOME and Xfce desktop sessions. A parent-PID watchdog guarantees no orphaned backend holds port 8765."*

---

## Slide 3 — OS Theory in Action (Ch. 5 & Ch. 6)

- **Action Headline:** Live Starvation Aging and `/proc/locks` Contention Detection Directly From Linux
- **Slide-Ready Bullets (4):**
  - **Ch. 5 Detection (`scheduling.py`):** Single-core pinned pairs with hog `CPU ≥ 70%`, runnable starved `CPU ≤ 10%`, and `hog.nice < starved.nice`.
  - **Ch. 5 Action (`starve.py`):** One-step userspace aging via `AUTO` tool `renice_process` (`sudo -n /usr/bin/renice`, clamped `0–19`).
  - **Ch. 6 Parsing (`sync.py`):** Reads `/proc/locks` (including `->` waiters) and isolates contended `FLOCK` entries by `major:minor:inode`.
  - **Path Resolution (`lock.py`):** Matches `/tmp/*.lock` via `os.stat()` first, with fixed-argv `lsof -n -P -F pDin` fallback.
- **Visual / Diagram / Screenshot Spec:**
  - Two-column split card (warm cream parchment style matching the HUD):
    - Left (`Ch. 5 CPU Scheduling`): Simple bar comparison showing `nice 0` vs `nice 19` pinned to CPU 0 before and after `renice` aging (label as illustrative conceptual split, or replace with observed VM values).
    - Right (`Ch. 6 File Locks`): Highlighted snippet of `/proc/locks` showing `FLOCK ADVISORY WRITE <holder>` and `-> FLOCK ... <waiter>` mapped to `/tmp/aura_demo.lock`.
- **Assigned Speaker:** `[Member 2 Name]`
- **~45-Second Speaker Notes:**
  > *"Chapters 5 and 6 run directly against live Linux signals. In `starve.py`, two children share a session on CPU core 0 with nice 0 and nice 19 so Linux autogrouping doesn't mask priority. Our pure analyzer flags the hog-starved pair, and `renice_process` applies one safe aging step using our scoped `/usr/bin/renice` sudoers rule. For Chapter 6, `lock.py` creates exclusive `flock` contention on `/tmp/aura_demo.lock`. We parse `/proc/locks` for waiter arrows on `FLOCK` entries and map hex `major:minor:inode` back to the file path via `os.stat()`, falling back to `lsof` if needed."*

---

## Slide 4 — OS Theory in Action (Ch. 7 & Ch. 8)

- **Action Headline:** Graph Deadlock Recovery, Declared Banker's Safety, and Page-Fault Monitoring
- **Slide-Ready Bullets (5):**
  - **Ch. 7 Cycle Detection (`deadlock.py`):** 3-color DFS on `waiter → res:<key> → holder` detects live `FLOCK` AB–BA cycles.
  - **Ch. 7 Victim Recovery:** Minimizes `RSS_MB + 10·CPU_s + 5·locks_held` (youngest tie-break); `P1` (`5 MB`) picked so `P2` (`100 MB`) prints **`SURVIVED`**.
  - **Banker's Honesty:** Evaluates **declared matrices** in `banker_state.json` — `demo_unsafe` (unsafe) and `test_safe` (`[1, 3, 4, 0, 2]`).
  - **Ch. 8 Memory (`memory.py`):** `CRITICAL` if free `< 10%` or `pswpout > 100/s`; `WARNING` if free `< 25%`, `pgmajfault > 100/s`, or RSS `≥ 20%`.
  - **Live Paging (`mem.py`):** Uses `MADV_DONTNEED` re-touching every `1 s` (capped safely above `1200 MB` free) to expose fault rates.
- **Visual / Diagram / Screenshot Spec:**
  - Left: Mini bipartite RAG diagram (`P1 → res:B → P2 → res:A → P1`) with victim tag on `P1 (5 MB)`.
  - Center: Compact 2-row Banker's pill box (`demo_unsafe → UNSAFE`, `test_safe → SAFE: [1,3,4,0,2]`).
  - Right: `[Insert Screenshot: Terminal Output Showing P2 SURVIVED]`.
- **Assigned Speaker:** `[Member 1 Name]`
- **~45-Second Speaker Notes:**
  > *"All four analyzers inside `backend/core/` are pure Python—zero `os` or `psutil` imports, verified by AST tests. For Chapter 7, `detect_deadlock()` runs three-color DFS over the bipartite Resource Allocation Graph to catch live `FLOCK` cycles. Our victim cost formula picks the smaller `P1` (`5 MB`) over `P2` (`100 MB`), so after approval `P2` acquires both locks and prints `SURVIVED`. We are completely honest about Banker's Algorithm: Linux processes don't declare max resource claims, so it evaluates declared matrices in `banker_state.json`. For Chapter 8, `analyze_memory()` diffs `/proc/vmstat` counters to classify pressure and list top RSS consumers."*

---

## Slide 5 — Agentic Safety, Offline Resilience & Live Demo Preview

- **Action Headline:** Human-in-the-Loop Gating and 8-Second Offline Fallback Keep the HUD Always Safe
- **Slide-Ready Bullets (4):**
  - **2-Tier Registry (`registry.py`):** 5 `AUTO` tools (4 analyzers + `renice_process`) vs. 2 `CONFIRM` tools (`kill_process`, `run_command`).
  - **Safety Gate Modal (`gate.py`):** Single-use `60 s` countdown; **Deny** or timeout records `"denied by user"` and blocks `(tool, pid)` for that run; **Approve** re-runs all PID guards.
  - **Gemini 3 + Thought Signatures:** `gemini-3.5-flash-lite` (`8 s` timeout, max `6` turns), echoing `extra_content` verbatim; no sampling params.
  - **Offline Fallback (`fallback.py`):** Switches automatically on `mock`, timeout, HTTP error, or 2nd invalid output (`deadlock > lock > cpu > memory`); flips badge to **`OFFLINE MODE`**.
- **Visual / Diagram / Screenshot Spec:**
  - Two side-by-side large screenshot frames styled with subtle gold borders:
    - Left: `[Insert Screenshot: AURA OS Festive HUD — 4 Cards, LIVE/OFFLINE Badge & ReAct Event Stream]`
    - Right: `[Insert Screenshot: Safety Gate Confirmation Modal — 60s Countdown, Tool/PID/Reason, Approve & Deny]`
- **Assigned Speaker:** `[Member 3 Name]` (agent/gate/fallback) & `[Member 5 Name]` (HUD/modal preview)
- **~45-Second Speaker Notes:**
  > *"Safety tiers come strictly from `TOOL_REGISTRY`—the model cannot override them. When `kill_process` or `run_command` is proposed, our festive Safety Gate modal pauses the run for 60 seconds. Clicking Deny—or letting it time out—returns `denied by user` and adds that tool-and-PID pair to the per-run blocklist. Clicking Approve re-runs `validate_target_pid()` before signaling. On the AI side, `llm.py` preserves Gemini 3's opaque `extra_content` thought signatures across multi-turn tool calls. If the key is mocked, the network drops for 8 seconds, or the model outputs invalid JSON twice, `fallback.py` seamlessly takes over and turns the HUD badge amber `OFFLINE MODE`."*

---

## Slide 6 — Verification, Honest Scope & Future Work

- **Action Headline:** Tested Core & Harness Purity, Transparent Boundaries, and Clear Roadmap
- **Slide-Ready Bullets (4):**
  - **Verified Test Suites:** `tests/test_core.py` (**9 tests** incl. AST purity) + `tests/test_agent.py` (**7 tests** incl. thought signatures, auth, gate, fallback) + strict `tsc` / `vite build`.
  - **Ubuntu Guest Verification:** Smoke CLI (`python -m backend.smoke`), unauthenticated `/health` → `401`, live & mock rehearsals: `[Insert Observed Ubuntu Live Pass Summary]`.
  - **Honest Scope:** Userspace agent on Ubuntu—*not* a custom kernel or distro; `FLOCK`-only deadlocks; declared Banker's matrices; no enforced memory caps.
  - **Future Work:** **cgroups v2** memory limits · **`chrt`** real-time scheduling · gated package/service management · **OVA/ISO** appliance image.
- **Visual / Diagram / Screenshot Spec:**
  - Clean 3-column summary footer cards: `Verified Today` (green check badge), `Scope Boundaries` (amber info badge), `Future Roadmap` (slate rocket/gear badge).
  - Bottom centered callout banner: **"Thank You — Live Demo & Questions?"** with `Ctrl+Shift+Space` hint pill.
- **Assigned Speaker:** `[Member 5 Name]` *(or brief team handoff for Q&A)*
- **~45-Second Speaker Notes:**
  > *"To close: our codebase is backed by 9 host-safe unit and AST purity tests in `test_core.py`, 7 mocked agent and FastAPI security tests in `test_agent.py`, and clean TypeScript and Vite production builds—plus guest-VM smoke checks verifying real `/proc` parsing, `401` token rejection, and live/offline presets. We stay transparent about scope: AURA is a userspace app on Ubuntu, not a new kernel, covering `FLOCK` deadlocks and declared Banker's matrices. Next steps include cgroups v2 memory limits, `chrt` real-time scheduling, gated service management, and OVA/ISO packaging. We are ready for the live demo and your questions!"*
