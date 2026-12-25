---
trigger: glob
globs: backend/tools/**/*.py,backend/agent/**/*.py,electron/**/*.js
description: Enforce security and safety invariants for tools, agent, and Electron
---

# Security Invariants

All files matching `backend/tools/**/*.py`, `backend/agent/**/*.py`, or `electron/**/*.js` must follow these rules:

- No `shell=True` and no `os.system`. Subprocesses must pass argv lists and an explicit timeout.
- Strip `AURA_LLM_KEY` from every subprocess environment.
- Safety tier (`AUTO` or `CONFIRM`) comes only from `backend/tools/registry.py`.
- Route every `kill` and `renice` through `backend/tools/guards.py`. Never widen sudoers.
- Electron renderer must enforce `sandbox: true`, `contextIsolation: true`, and `nodeIntegration: false`.
