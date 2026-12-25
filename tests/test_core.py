"""Unit tests for pure OS analyzers in backend/core/."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest


CORE_DIR = Path(__file__).resolve().parent.parent / "backend" / "core"
FORBIDDEN_IMPORTS = frozenset({"os", "psutil", "subprocess", "fcntl", "pathlib", "io"})


def test_core_import_purity() -> None:
    py_files = sorted(CORE_DIR.rglob("*.py"))
    non_init_files = [p for p in py_files if p.name != "__init__.py"]
    assert len(non_init_files) >= 4, "Expected all 4 analyzer modules under backend/core/"

    violations: list[str] = []
    for path in py_files:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    root = alias.name.split(".", 1)[0]
                    if root in FORBIDDEN_IMPORTS:
                        violations.append(f"{path.name}:{node.lineno}: import {alias.name}")
            elif isinstance(node, ast.ImportFrom):
                if node.module:
                    root = node.module.split(".", 1)[0]
                    if root in FORBIDDEN_IMPORTS:
                        violations.append(f"{path.name}:{node.lineno}: from {node.module} import ...")
            elif isinstance(node, ast.Call):
                if isinstance(node.func, ast.Name) and node.func.id == "open":
                    violations.append(f"{path.name}:{node.lineno}: call to open()")
                elif isinstance(node.func, ast.Attribute) and node.func.attr == "open":
                    violations.append(f"{path.name}:{node.lineno}: call to .{node.func.attr}()")

    assert violations == [], f"Purity violations found:\n" + "\n".join(violations)


def test_scheduling_detects_single_core_starvation_pair() -> None:
    from backend.core.scheduling import ProcessSample, analyze_scheduling

    procs = [
        ProcessSample(pid=100, name="hog", cpu_percent=97.5, nice=0, affinity=(0,), status="running"),
        ProcessSample(pid=101, name="starved", cpu_percent=2.5, nice=19, affinity=(0,), status="running"),
        ProcessSample(pid=102, name="multi", cpu_percent=99.0, nice=0, affinity=(0, 1), status="running"),
        ProcessSample(pid=103, name="sleeping", cpu_percent=0.0, nice=19, affinity=(0,), status="sleeping"),
        ProcessSample(pid=104, name="other_core", cpu_percent=1.0, nice=19, affinity=(1,), status="running"),
    ]

    pairs = analyze_scheduling(procs)
    assert len(pairs) == 1
    pair = pairs[0]
    assert pair.core == 0
    assert pair.hog_pid == 100
    assert pair.starved_pid == 101
    assert pair.suggested_nice == 0


def test_scheduling_nice_boundaries_and_clamping() -> None:
    from backend.core.scheduling import ProcessSample, analyze_scheduling

    procs = [
        # Negative hog nice clamps to 0
        ProcessSample(pid=1, name="neg_hog", cpu_percent=70.0, nice=-5, affinity=(0,), status="running"),
        ProcessSample(pid=2, name="s0", cpu_percent=10.0, nice=5, affinity=(0,), status="running"),
        # Positive hog nice preserved when in 0..19
        ProcessSample(pid=3, name="mid_hog", cpu_percent=85.0, nice=5, affinity=(1,), status="running"),
        ProcessSample(pid=4, name="s1", cpu_percent=1.0, nice=10, affinity=(1,), status="running"),
        # Equal nice does NOT qualify (must be hog.nice < starved.nice)
        ProcessSample(pid=5, name="eq_hog", cpu_percent=90.0, nice=10, affinity=(2,), status="running"),
        ProcessSample(pid=6, name="eq_s", cpu_percent=1.0, nice=10, affinity=(2,), status="running"),
        # Above-19 hog nice clamps to 19
        ProcessSample(pid=7, name="hi_hog", cpu_percent=95.0, nice=25, affinity=(3,), status="running"),
        ProcessSample(pid=8, name="hi_s", cpu_percent=0.5, nice=30, affinity=(3,), status="running"),
        # Below hog threshold (69.9) and above starved threshold (10.1) do not match
        ProcessSample(pid=9, name="warm", cpu_percent=69.9, nice=0, affinity=(4,), status="running"),
        ProcessSample(pid=10, name="ok", cpu_percent=10.1, nice=19, affinity=(4,), status="running"),
    ]

    pairs = analyze_scheduling(procs)
    by_core = {p.core: p for p in pairs}
    assert set(by_core.keys()) == {0, 1, 3}
    assert by_core[0].suggested_nice == 0
    assert by_core[1].suggested_nice == 5
    assert by_core[3].suggested_nice == 19


def test_sync_parse_proc_locks_flock_contention_only() -> None:
    from backend.core.sync import find_flock_contention

    raw_locks = """\
1: FLOCK  ADVISORY  WRITE 2001 08:01:11111 0 EOF
1: -> FLOCK  ADVISORY  WRITE 2002 08:01:11111 0 EOF
2: FLOCK  ADVISORY  WRITE 2003 08:01:22222 0 EOF
3: POSIX  ADVISORY  WRITE 2004 08:01:33333 0 EOF
3: -> POSIX  ADVISORY  WRITE 2005 08:01:33333 0 EOF
4: LEASE  ACTIVE    READ  2006 08:01:44444 0 EOF
4: -> LEASE  ACTIVE  WRITE 2007 08:01:44444 0 EOF
5: OFDLCK ADVISORY  WRITE -1   08:01:55555 0 EOF
5: -> OFDLCK ADVISORY WRITE -1 08:01:55555 0 EOF
6: FLOCK  ADVISORY  WRITE 2008 08:01:66666 0 EOF
6:-> FLOCK  ADVISORY  WRITE 2009 08:01:66666 0 EOF
7: malformed line
"""

    contentions = find_flock_contention(raw_locks)
    assert [c.lock_key for c in contentions] == ["08:01:11111", "08:01:66666"]

    first = contentions[0]
    assert [h.pid for h in first.holders] == [2001]
    assert [w.pid for w in first.waiters] == [2002]

    second = contentions[1]
    assert [h.pid for h in second.holders] == [2008]
    assert [w.pid for w in second.waiters] == [2009]


def test_deadlock_two_cycle_and_acyclic() -> None:
    from backend.core.deadlock import detect_deadlock
    from backend.core.sync import find_flock_contention

    cyclic_locks = """\
1: FLOCK ADVISORY WRITE 101 08:01:100 0 EOF
1: -> FLOCK ADVISORY WRITE 102 08:01:100 0 EOF
2: FLOCK ADVISORY WRITE 102 08:01:200 0 EOF
2: -> FLOCK ADVISORY WRITE 101 08:01:200 0 EOF
"""
    cyclic = detect_deadlock(find_flock_contention(cyclic_locks))
    assert cyclic.has_cycle is True
    assert set(cyclic.cycle_pids) == {101, 102}
    assert len(cyclic.cycle) >= 4

    acyclic_locks = """\
1: FLOCK ADVISORY WRITE 201 08:01:300 0 EOF
1: -> FLOCK ADVISORY WRITE 202 08:01:300 0 EOF
2: FLOCK ADVISORY WRITE 202 08:01:400 0 EOF
2: -> FLOCK ADVISORY WRITE 203 08:01:400 0 EOF
"""
    acyclic = detect_deadlock(find_flock_contention(acyclic_locks))
    assert acyclic.has_cycle is False
    assert acyclic.cycle == ()
    assert acyclic.cycle_pids == ()


def test_deadlock_victim_cost_tiebreak_and_protected_pids() -> None:
    from backend.core.deadlock import ProcessCost, select_victim

    # Cost = rss_mb + 10*cpu_seconds + 5*locks_held
    # p1: 5 + 10*1 + 5*1 = 20
    # p2: 100 + 10*1 + 5*1 = 115
    p1 = ProcessCost(pid=11, rss_mb=5.0, cpu_seconds=1.0, locks_held=1, create_time=100.0)
    p2 = ProcessCost(pid=22, rss_mb=100.0, cpu_seconds=1.0, locks_held=1, create_time=200.0)
    assert select_victim([p1, p2]) == 11

    # Exclude p1 as protected -> chooses p2
    assert select_victim([p1, p2], protected_pids={11}) == 22

    # All protected -> None
    assert select_victim([p1, p2], protected_pids={11, 22}) is None

    # Tie-breaker: equal cost (25.0) -> youngest (highest create_time)
    older = ProcessCost(pid=33, rss_mb=10.0, cpu_seconds=1.0, locks_held=1, create_time=500.0)
    younger = ProcessCost(pid=44, rss_mb=10.0, cpu_seconds=1.0, locks_held=1, create_time=900.0)
    assert select_victim([older, younger]) == 44


def test_bankers_algorithm_demo_unsafe_and_test_safe() -> None:
    from backend.core.deadlock import run_bankers_algorithm

    unsafe_res = run_bankers_algorithm(
        available=[2, 1, 0],
        allocation=[[0, 3, 0], [3, 0, 2], [3, 0, 2], [2, 1, 1], [0, 0, 2]],
        max_matrix=[[7, 5, 3], [3, 2, 2], [9, 0, 2], [2, 2, 2], [4, 3, 3]],
    )
    assert unsafe_res == {"safe": False, "sequence": []}

    safe_res = run_bankers_algorithm(
        available=[3, 3, 2],
        allocation=[[0, 1, 0], [2, 0, 0], [3, 0, 2], [2, 1, 1], [0, 0, 2]],
        max_matrix=[[7, 5, 3], [3, 2, 2], [9, 0, 2], [2, 2, 2], [4, 3, 3]],
    )
    assert safe_res == {"safe": True, "sequence": [1, 3, 4, 0, 2]}


def test_bankers_algorithm_rejects_invalid_matrices() -> None:
    from backend.core.deadlock import run_bankers_algorithm

    with pytest.raises(ValueError):
        run_bankers_algorithm(
            available=[1, 0],
            allocation=[[2, 0]],
            max_matrix=[[1, 0]],
        )


def test_memory_levels_boundaries_and_top_rss() -> None:
    from backend.core.memory import ProcessMemory, analyze_memory, parse_meminfo, parse_vmstat

    total_kb = 1000 * 1024  # 1000 MB
    procs = [
        ProcessMemory(pid=1, name="small", rss_mb=50.0),
        ProcessMemory(pid=2, name="huge", rss_mb=150.0),
        ProcessMemory(pid=3, name="mid", rss_mb=100.0),
    ]

    # Exact OK boundary: available_pct=25.0, swap_out=100.0, major_faults=100.0, max_rss=199.9 MB (<20%)
    ok_mem = parse_meminfo(f"MemTotal: {total_kb} kB\nMemAvailable: {250 * 1024} kB\n")
    v_before = parse_vmstat("pswpout 10\npgmajfault 20\n")
    v_after = parse_vmstat("pswpout 210\npgmajfault 220\n")  # 200 / 2.0s = 100.0/s
    ok_report = analyze_memory(ok_mem, v_before, v_after, 2.0, procs, top_n=2)
    assert ok_report.level == "OK"
    assert ok_report.available_pct == pytest.approx(25.0)
    assert ok_report.swap_out_pages_per_s == pytest.approx(100.0)
    assert ok_report.major_faults_per_s == pytest.approx(100.0)
    assert [p.pid for p in ok_report.top_rss] == [2, 3]

    # CRITICAL via available_pct < 10.0
    crit_avail = analyze_memory(
        {"MemTotal": total_kb, "MemAvailable": 99 * 1024},
        {"pswpout": 0, "pgmajfault": 0},
        {"pswpout": 0, "pgmajfault": 0},
        1.0,
        procs,
    )
    assert crit_avail.level == "CRITICAL"

    # CRITICAL via swap_out_pages_per_s > 100.0
    crit_swap = analyze_memory(
        {"MemTotal": total_kb, "MemAvailable": 500 * 1024},
        {"pswpout": 0, "pgmajfault": 0},
        {"pswpout": 101, "pgmajfault": 0},
        1.0,
        procs,
    )
    assert crit_swap.level == "CRITICAL"

    # Boundary: available_pct == 10.0 is WARNING (not CRITICAL)
    warn_avail_boundary = analyze_memory(
        {"MemTotal": total_kb, "MemAvailable": 100 * 1024},
        {"pswpout": 0, "pgmajfault": 0},
        {"pswpout": 0, "pgmajfault": 0},
        1.0,
        procs,
    )
    assert warn_avail_boundary.level == "WARNING"

    # WARNING via major_faults_per_s > 100.0
    warn_faults = analyze_memory(
        {"MemTotal": total_kb, "MemAvailable": 500 * 1024},
        {"pswpout": 0, "pgmajfault": 0},
        {"pswpout": 0, "pgmajfault": 101},
        1.0,
        procs,
    )
    assert warn_faults.level == "WARNING"

    # WARNING via single process >= 20.0% of total RAM
    warn_rss = analyze_memory(
        {"MemTotal": total_kb, "MemAvailable": 500 * 1024},
        {"pswpout": 0, "pgmajfault": 0},
        {"pswpout": 0, "pgmajfault": 0},
        1.0,
        [ProcessMemory(pid=9, name="big", rss_mb=200.0)],
    )
    assert warn_rss.level == "WARNING"
