---
trigger: glob
globs: backend/core/**/*.py
description: Enforce purity invariants in backend/core analyzers
---

# Core Analyzer Purity

All files matching `backend/core/**/*.py` must be pure Python (data in, data out):

- Zero imports of `os`, `psutil`, `subprocess`, `fcntl`, or file I/O modules/APIs (e.g., `open()`, `pathlib`, `shutil`, disk I/O).
- No side effects or system calls; all Linux/process inspection belongs in `backend/tools/`.
- Purity is checked by AST tests in `tests/test_core.py`.
