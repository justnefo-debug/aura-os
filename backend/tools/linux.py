"""Linux adapters wrapping live /proc, psutil, and safe subprocess tools."""

from __future__ import annotations

import json
import os
import subprocess
import time
from collections import Counter
from collections.abc import Collection
from pathlib import Path
from typing import Any

import psutil

from backend.config import load_settings
from backend.core.deadlock import ProcessCost, detect_deadlock, run_bankers_algorithm, select_victim
from backend.core.memory import (
    ProcessMemory,
    analyze_memory as analyze_memory_core,
    parse_meminfo,
    parse_vmstat,
)
from backend.core.scheduling import (
    ProcessSample,
    analyze_scheduling as analyze_scheduling_core,
)
from backend.core.sync import find_flock_contention, parse_proc_locks
from backend.tools.guards import RunPidTracker, safe_subprocess_env, validate_target_pid

PROC_LOCKS_PATH = Path("/proc/locks")
PROC_MEMINFO_PATH = Path("/proc/meminfo")
PROC_VMSTAT_PATH = Path("/proc/vmstat")
TMP_DIR = Path("/tmp")

RENICE_BIN = "/usr/bin/renice"
SUBPROCESS_TIMEOUT_S = 5.0
KILL_WAIT_S = 3.0
KILL_FORCE_WAIT_S = 2.0
MAX_COMMAND_OUTPUT_BYTES = 4096

PRESET_COMMANDS: dict[str, tuple[str, ...]] = {
    "uptime": ("uptime",),
    "free": ("free", "-m"),
    "df": ("df", "-h"),
    "vmstat": ("vmstat", "1", "2"),
    "lslocks": ("lslocks",),
}


def _truncate_utf8(data: bytes, max_bytes: int = MAX_COMMAND_OUTPUT_BYTES) -> tuple[str, bool]:
    """Decode bytes as UTF-8, truncating strictly to at most max_bytes."""
    if len(data) <= max_bytes:
        return data.decode("utf-8", errors="replace"), False
    return data[:max_bytes].decode("utf-8", errors="ignore"), True


def _normalize_lock_key(lock_key: str) -> tuple[int, int, int] | None:
    """Parse hex-major:hex-minor:dec-inode into an integer tuple."""
    parts = lock_key.split(":")
    if len(parts) != 3:
        return None
    try:
        return (int(parts[0], 16), int(parts[1], 16), int(parts[2], 10))
    except ValueError:
        return None


def _dev_major_minor(st_dev: int) -> tuple[int, int] | None:
    """Return (major, minor) device numbers when supported by os."""
    major_fn = getattr(os, "major", None)
    minor_fn = getattr(os, "minor", None)
    if major_fn is None or minor_fn is None:
        return None
    return (int(major_fn(st_dev)), int(minor_fn(st_dev)))


def _resolve_lock_paths_from_tmp() -> dict[tuple[int, int, int], str]:
    """Index /tmp/*.lock files by (major, minor, inode)."""
    resolved: dict[tuple[int, int, int], str] = {}
    if not TMP_DIR.is_dir():
        return resolved

    for lock_file in TMP_DIR.glob("*.lock"):
        try:
            st = os.stat(lock_file)
        except OSError:
            continue
        dev_pair = _dev_major_minor(st.st_dev)
        if dev_pair is None:
            continue
        resolved[(dev_pair[0], dev_pair[1], int(st.st_ino))] = str(lock_file)
    return resolved


def _resolve_lock_paths_with_lsof(
    unresolved_keys: dict[str, tuple[int, int, int]],
    pids: Collection[int],
) -> dict[str, str]:
    """Fallback resolver using lsof -F pDin with a fixed argv and timeout."""
    if not unresolved_keys or not pids:
        return {}

    pid_csv = ",".join(str(pid) for pid in sorted(set(pids)))
    try:
        completed = subprocess.run(
            ["lsof", "-n", "-P", "-F", "pDin", "-p", pid_csv],
            capture_output=True,
            timeout=SUBPROCESS_TIMEOUT_S,
            env=safe_subprocess_env(),
            check=False,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        return {}

    if completed.returncode != 0 and not completed.stdout:
        return {}

    by_triple: dict[tuple[int, int, int], str] = {}
    by_inode: dict[int, set[str]] = {}

    cur_dev: tuple[int, int] | None = None
    cur_inode: int | None = None
    for raw_line in completed.stdout.decode("utf-8", errors="replace").splitlines():
        if not raw_line:
            continue
        tag, value = raw_line[0], raw_line[1:]
        if tag == "p":
            cur_dev = None
            cur_inode = None
        elif tag == "D":
            try:
                cur_dev = _dev_major_minor(int(value, 16))
            except ValueError:
                cur_dev = None
        elif tag == "i":
            try:
                cur_inode = int(value)
            except ValueError:
                cur_inode = None
        elif tag == "n" and value:
            if cur_dev is not None and cur_inode is not None:
                by_triple.setdefault((cur_dev[0], cur_dev[1], cur_inode), value)
            if cur_inode is not None:
                by_inode.setdefault(cur_inode, set()).add(value)
            cur_dev = None
            cur_inode = None

    found: dict[str, str] = {}
    for lock_key, triple in unresolved_keys.items():
        if triple in by_triple:
            found[lock_key] = by_triple[triple]
            continue
        candidates = by_inode.get(triple[2])
        if candidates and len(candidates) == 1:
            found[lock_key] = next(iter(candidates))
    return found


def _record_live_pid(tracker: RunPidTracker | None, pid: int, create_time: float | None = None) -> None:
    if tracker is None or pid <= 1:
        return
    if create_time is not None:
        tracker.record(pid, create_time)
    else:
        tracker.record_pid(pid)


def analyze_scheduling(
    sample_s: float = 2.0,
    *,
    tracker: RunPidTracker | None = None,
) -> dict[str, Any]:
    """Sample live processes twice and detect single-core starvation pairs."""
    primed: list[psutil.Process] = []
    for proc in psutil.process_iter():
        try:
            proc.cpu_percent(None)
            primed.append(proc)
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue

    time.sleep(sample_s)

    samples: list[ProcessSample] = []
    create_times: dict[int, float] = {}
    for proc in primed:
        try:
            cpu_pct = float(proc.cpu_percent(None))
            affinity_fn = getattr(proc, "cpu_affinity", None)
            if affinity_fn is None:
                continue
            affinity = tuple(int(core) for core in affinity_fn())
            nice_val = int(proc.nice())
            status = str(proc.status())
            name = str(proc.name())
            create_time = float(proc.create_time())
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue

        create_times[proc.pid] = create_time
        samples.append(
            ProcessSample(
                pid=proc.pid,
                name=name,
                cpu_percent=cpu_pct,
                nice=nice_val,
                affinity=affinity,
                status=status,
            )
        )

    pairs = analyze_scheduling_core(samples)
    serialized_pairs: list[dict[str, Any]] = []
    for pair in pairs:
        _record_live_pid(tracker, pair.hog_pid, create_times.get(pair.hog_pid))
        _record_live_pid(tracker, pair.starved_pid, create_times.get(pair.starved_pid))
        serialized_pairs.append(
            {
                "core": pair.core,
                "hog_pid": pair.hog_pid,
                "hog_name": pair.hog_name,
                "hog_cpu_percent": round(pair.hog_cpu_percent, 2),
                "hog_nice": pair.hog_nice,
                "starved_pid": pair.starved_pid,
                "starved_name": pair.starved_name,
                "starved_cpu_percent": round(pair.starved_cpu_percent, 2),
                "starved_nice": pair.starved_nice,
                "suggested_nice": pair.suggested_nice,
            }
        )

    return {
        "sample_s": sample_s,
        "count": len(serialized_pairs),
        "pairs": serialized_pairs,
    }


def inspect_locks(*, tracker: RunPidTracker | None = None) -> dict[str, Any]:
    """Read /proc/locks, report contended FLOCK entries, and resolve file paths."""
    raw_locks = PROC_LOCKS_PATH.read_text(encoding="utf-8", errors="replace")
    contentions = find_flock_contention(raw_locks)

    tmp_index = _resolve_lock_paths_from_tmp()
    key_to_path: dict[str, str] = {}
    unresolved: dict[str, tuple[int, int, int]] = {}
    unresolved_pids: set[int] = set()

    for item in contentions:
        triple = _normalize_lock_key(item.lock_key)
        if triple is not None and triple in tmp_index:
            key_to_path[item.lock_key] = tmp_index[triple]
        elif triple is not None:
            unresolved[item.lock_key] = triple
            for entry in item.holders:
                unresolved_pids.add(entry.pid)
            for entry in item.waiters:
                unresolved_pids.add(entry.pid)

    if unresolved:
        key_to_path.update(_resolve_lock_paths_with_lsof(unresolved, unresolved_pids))

    results: list[dict[str, Any]] = []
    for item in contentions:
        holders: list[dict[str, Any]] = []
        for entry in item.holders:
            _record_live_pid(tracker, entry.pid)
            holders.append(
                {
                    "pid": entry.pid,
                    "mode": entry.mode,
                    "access": entry.access,
                }
            )
        waiters: list[dict[str, Any]] = []
        for entry in item.waiters:
            _record_live_pid(tracker, entry.pid)
            waiters.append(
                {
                    "pid": entry.pid,
                    "mode": entry.mode,
                    "access": entry.access,
                }
            )
        results.append(
            {
                "lock_key": item.lock_key,
                "path": key_to_path.get(item.lock_key),
                "holders": holders,
                "waiters": waiters,
            }
        )

    return {
        "count": len(results),
        "contentions": results,
    }


def check_deadlock(
    *,
    tracker: RunPidTracker | None = None,
    protected_pids: Collection[int] = (),
    banker_path: Path | None = None,
) -> dict[str, Any]:
    """Detect FLOCK deadlock cycles, score a victim, and run Banker's on declared matrices."""
    raw_locks = PROC_LOCKS_PATH.read_text(encoding="utf-8", errors="replace")
    all_entries = parse_proc_locks(raw_locks)
    contentions = find_flock_contention(raw_locks)
    deadlock = detect_deadlock(contentions)

    locks_held = Counter(
        entry.pid for entry in all_entries if entry.lock_type == "FLOCK" and not entry.is_waiter
    )

    candidates: list[ProcessCost] = []
    candidate_dicts: list[dict[str, Any]] = []
    for pid in deadlock.cycle_pids:
        try:
            proc = psutil.Process(pid)
            rss_mb = float(proc.memory_info().rss) / (1024.0 * 1024.0)
            cpu_times = proc.cpu_times()
            cpu_seconds = float(cpu_times.user + cpu_times.system)
            create_time = float(proc.create_time())
            name = str(proc.name())
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue

        _record_live_pid(tracker, pid, create_time)
        held = int(locks_held.get(pid, 0))
        cost_obj = ProcessCost(
            pid=pid,
            rss_mb=rss_mb,
            cpu_seconds=cpu_seconds,
            locks_held=held,
            create_time=create_time,
        )
        candidates.append(cost_obj)
        cost_score = rss_mb + 10.0 * cpu_seconds + 5.0 * held
        candidate_dicts.append(
            {
                "pid": pid,
                "name": name,
                "rss_mb": round(rss_mb, 2),
                "cpu_seconds": round(cpu_seconds, 3),
                "locks_held": held,
                "cost": round(cost_score, 2),
                "protected": pid in protected_pids,
            }
        )

    victim_pid = (
        select_victim(candidates, protected_pids=protected_pids)
        if deadlock.has_cycle
        else None
    )

    resolved_banker_path = banker_path if banker_path is not None else load_settings().banker_path
    banker_data = json.loads(resolved_banker_path.read_text(encoding="utf-8"))
    banker_scenarios: dict[str, dict[str, object]] = {}
    for scenario_name, matrix in banker_data.items():
        if isinstance(matrix, dict) and {"available", "allocation", "max"} <= matrix.keys():
            banker_scenarios[scenario_name] = run_bankers_algorithm(
                matrix["available"],
                matrix["allocation"],
                matrix["max"],
            )

    return {
        "has_cycle": deadlock.has_cycle,
        "cycle": list(deadlock.cycle),
        "cycle_pids": list(deadlock.cycle_pids),
        "victim_pid": victim_pid,
        "candidates": candidate_dicts,
        "banker": banker_scenarios.get("demo_unsafe"),
        "banker_scenarios": banker_scenarios,
        "banker_source": str(resolved_banker_path),
    }


def analyze_memory(
    sample_s: float = 2.0,
    top_n: int = 5,
    *,
    tracker: RunPidTracker | None = None,
) -> dict[str, Any]:
    """Sample /proc/meminfo, /proc/vmstat, and process RSS, then classify pressure."""
    vmstat_before = parse_vmstat(PROC_VMSTAT_PATH.read_text(encoding="utf-8", errors="replace"))
    time.sleep(sample_s)
    vmstat_after = parse_vmstat(PROC_VMSTAT_PATH.read_text(encoding="utf-8", errors="replace"))
    meminfo_kb = parse_meminfo(PROC_MEMINFO_PATH.read_text(encoding="utf-8", errors="replace"))

    processes: list[ProcessMemory] = []
    create_times: dict[int, float] = {}
    for proc in psutil.process_iter(["pid", "name", "memory_info", "create_time"]):
        try:
            info = proc.info
            pid = int(info["pid"])
            mem_info = info.get("memory_info")
            if mem_info is None:
                continue
            rss_mb = float(mem_info.rss) / (1024.0 * 1024.0)
            name = str(info.get("name") or "")
            ctime = info.get("create_time")
            if ctime is not None:
                create_times[pid] = float(ctime)
            processes.append(ProcessMemory(pid=pid, name=name, rss_mb=rss_mb))
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess, KeyError, TypeError):
            continue

    report = analyze_memory_core(
        meminfo_kb=meminfo_kb,
        vmstat_before=vmstat_before,
        vmstat_after=vmstat_after,
        sample_s=sample_s,
        processes=processes,
        top_n=top_n,
    )

    top_rss: list[dict[str, Any]] = []
    for item in report.top_rss:
        _record_live_pid(tracker, item.pid, create_times.get(item.pid))
        top_rss.append(
            {
                "pid": item.pid,
                "name": item.name,
                "rss_mb": round(item.rss_mb, 2),
            }
        )

    return {
        "level": report.level,
        "available_pct": round(report.available_pct, 2),
        "swap_out_pages_per_s": round(report.swap_out_pages_per_s, 2),
        "major_faults_per_s": round(report.major_faults_per_s, 2),
        "reasons": list(report.reasons),
        "top_rss": top_rss,
    }


def renice_process(
    pid: int,
    nice: int,
    *,
    tracker: RunPidTracker,
    protected_pids: Collection[int] = (),
    current_uid: int | None = None,
) -> dict[str, Any]:
    """Validate PID through guards and adjust its nice value via sudo -n renice."""
    proc = validate_target_pid(pid, tracker, protected_pids, current_uid)
    old_nice = int(proc.nice())

    completed = subprocess.run(
        ["sudo", "-n", RENICE_BIN, "-n", str(nice), "-p", str(pid)],
        capture_output=True,
        timeout=SUBPROCESS_TIMEOUT_S,
        env=safe_subprocess_env(),
        check=False,
    )
    if completed.returncode != 0:
        err_text, _ = _truncate_utf8(completed.stderr or completed.stdout, max_bytes=512)
        raise RuntimeError(
            f"renice failed for pid {pid} (exit {completed.returncode}): {err_text.strip()}"
        )

    try:
        new_nice = int(proc.nice())
    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
        new_nice = nice

    return {
        "pid": pid,
        "old_nice": old_nice,
        "new_nice": new_nice,
    }


def kill_process(
    pid: int,
    reason: str,
    *,
    tracker: RunPidTracker,
    protected_pids: Collection[int] = (),
    current_uid: int | None = None,
) -> dict[str, Any]:
    """Validate PID through guards, send SIGTERM, wait 3 s, then SIGKILL if alive."""
    proc = validate_target_pid(pid, tracker, protected_pids, current_uid)

    signal_sent = "SIGTERM"
    exit_status: int | None = None
    still_alive = False

    try:
        proc.terminate()
        exit_status = proc.wait(timeout=KILL_WAIT_S)
    except psutil.TimeoutExpired:
        signal_sent = "SIGKILL"
        try:
            proc.kill()
            exit_status = proc.wait(timeout=KILL_FORCE_WAIT_S)
        except psutil.TimeoutExpired:
            still_alive = True
        except psutil.NoSuchProcess:
            exit_status = None
    except psutil.NoSuchProcess:
        exit_status = None

    return {
        "pid": pid,
        "reason": reason,
        "signal_sent": signal_sent,
        "exit_status": exit_status,
        "still_alive": still_alive,
    }


def run_command(name: str) -> dict[str, Any]:
    """Execute one preset read-only diagnostic command with fixed argv and timeout."""
    argv = PRESET_COMMANDS.get(name)
    if argv is None:
        raise ValueError(
            f"Unsupported preset command '{name}'. Allowed: {sorted(PRESET_COMMANDS)}"
        )

    completed = subprocess.run(
        list(argv),
        capture_output=True,
        timeout=SUBPROCESS_TIMEOUT_S,
        env=safe_subprocess_env(),
        check=False,
    )
    combined = completed.stdout
    if completed.stderr:
        combined = f"{combined.decode('utf-8', errors='replace')}\n{completed.stderr.decode('utf-8', errors='replace')}".strip().encode("utf-8")

    output, truncated = _truncate_utf8(combined, MAX_COMMAND_OUTPUT_BYTES)
    return {
        "name": name,
        "exit_code": completed.returncode,
        "output": output,
        "truncated": truncated,
    }
