# AGENTS.md

1. `backend/core/` is pure: no `os`, `psutil`, `subprocess`, `fcntl` or file I/O. Data in, data out. A test checks its imports with `ast`.
2. Every verification command is wrapped in `timeout`. Never leave uvicorn, Electron, `vite dev` or a demo script running in the foreground. On the host use Git Bash, because Windows `timeout.exe` is a different command.
3. No `shell=True` or `os.system`. Subprocesses take argv lists and a timeout, with `AURA_LLM_KEY` removed from their environment.
4. Windows host runs only `pytest tests/test_core.py`, `tsc` and `vite build`. Linux adapters, demo scripts and Electron are tested only in the Ubuntu guest.
5. Safety tier comes only from the registry. Every `kill` or `renice` goes through `guards.py`. Never widen sudoers.
6. No new dependencies or tools. Never commit `.env`. Make fixes on the host and `git pull` them into the guest.

## Host Verification Note

All host verification commands must be run in **Git Bash** with GNU `timeout` (because Windows `timeout.exe` is a different command).
