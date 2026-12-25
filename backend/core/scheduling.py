"""Pure CPU scheduling and starvation analyzer."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

RUNNABLE_STATUSES = frozenset({"running", "runnable", "r"})
STARVED_CPU_MAX = 10.0
HOG_CPU_MIN = 70.0
MIN_NICE = 0
MAX_NICE = 19


@dataclass(frozen=True)
class ProcessSample:
    """Snapshot of a single process for scheduling analysis."""

    pid: int
    name: str
    cpu_percent: float
    nice: int
    affinity: tuple[int, ...]
    status: str


@dataclass(frozen=True)
class StarvationPair:
    """Detected hog/starved process pair sharing a single pinned CPU core."""

    core: int
    hog_pid: int
    hog_name: str
    hog_cpu_percent: float
    hog_nice: int
    starved_pid: int
    starved_name: str
    starved_cpu_percent: float
    starved_nice: int
    suggested_nice: int


def analyze_scheduling(processes: Sequence[ProcessSample]) -> list[StarvationPair]:
    """Return hog/starved pairs among processes pinned to a single CPU core."""
    by_core: dict[int, list[ProcessSample]] = defaultdict(list)
    for proc in processes:
        if len(proc.affinity) == 1:
            by_core[proc.affinity[0]].append(proc)

    pairs: list[StarvationPair] = []
    for core in sorted(by_core):
        core_procs = by_core[core]
        hogs = [p for p in core_procs if p.cpu_percent >= HOG_CPU_MIN]
        starved_list = [
            p
            for p in core_procs
            if p.status.lower() in RUNNABLE_STATUSES and p.cpu_percent <= STARVED_CPU_MAX
        ]
        for hog in sorted(hogs, key=lambda p: p.pid):
            suggested_nice = max(MIN_NICE, min(MAX_NICE, hog.nice))
            for starved in sorted(starved_list, key=lambda p: p.pid):
                if hog.pid == starved.pid:
                    continue
                if hog.nice < starved.nice:
                    pairs.append(
                        StarvationPair(
                            core=core,
                            hog_pid=hog.pid,
                            hog_name=hog.name,
                            hog_cpu_percent=hog.cpu_percent,
                            hog_nice=hog.nice,
                            starved_pid=starved.pid,
                            starved_name=starved.name,
                            starved_cpu_percent=starved.cpu_percent,
                            starved_nice=starved.nice,
                            suggested_nice=suggested_nice,
                        )
                    )
    return pairs
