"""Pure deadlock detection, victim selection, and Banker's Algorithm."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Collection, Sequence
from dataclasses import dataclass

from backend.core.sync import LockContention

_WHITE = 0
_GRAY = 1
_BLACK = 2


@dataclass(frozen=True)
class ProcessCost:
    """Attributes used to score candidate deadlock victims."""

    pid: int
    rss_mb: float
    cpu_seconds: float
    locks_held: int
    create_time: float


@dataclass(frozen=True)
class DeadlockResult:
    """Outcome of Resource Allocation Graph cycle detection."""

    has_cycle: bool
    cycle: tuple[str, ...]
    cycle_pids: tuple[int, ...]


def detect_deadlock(contentions: Sequence[LockContention]) -> DeadlockResult:
    """Detect a cycle in waiter -> resource -> holder edges using 3-color DFS."""
    graph: dict[str, set[str]] = defaultdict(set)
    for contention in contentions:
        res_node = f"res:{contention.lock_key}"
        for waiter in contention.waiters:
            waiter_node = f"pid:{waiter.pid}"
            graph[waiter_node].add(res_node)
        for holder in contention.holders:
            holder_node = f"pid:{holder.pid}"
            graph[res_node].add(holder_node)

    all_nodes = sorted(set(graph) | {n for nbrs in graph.values() for n in nbrs})
    adjacency = {node: sorted(graph.get(node, ())) for node in all_nodes}
    color: dict[str, int] = {node: _WHITE for node in all_nodes}
    stack: list[str] = []

    def dfs(node: str) -> tuple[str, ...] | None:
        color[node] = _GRAY
        stack.append(node)
        for neighbor in adjacency[node]:
            if color[neighbor] == _GRAY:
                start = stack.index(neighbor)
                return tuple(stack[start:])
            if color[neighbor] == _WHITE:
                found = dfs(neighbor)
                if found is not None:
                    return found
        stack.pop()
        color[node] = _BLACK
        return None

    for node in all_nodes:
        if color[node] == _WHITE:
            cycle = dfs(node)
            if cycle is not None:
                pids: list[int] = []
                for item in cycle:
                    if item.startswith("pid:"):
                        pid = int(item[4:])
                        if pid not in pids:
                            pids.append(pid)
                return DeadlockResult(
                    has_cycle=True,
                    cycle=cycle,
                    cycle_pids=tuple(pids),
                )

    return DeadlockResult(has_cycle=False, cycle=(), cycle_pids=())


def select_victim(
    candidates: Sequence[ProcessCost],
    protected_pids: Collection[int] = (),
) -> int | None:
    """Select the lowest-cost non-protected PID (tie-break: youngest process)."""
    protected = set(protected_pids)
    eligible = [c for c in candidates if c.pid not in protected]
    if not eligible:
        return None

    def victim_key(proc: ProcessCost) -> tuple[float, float, int]:
        cost = proc.rss_mb + 10.0 * proc.cpu_seconds + 5.0 * proc.locks_held
        return (cost, -proc.create_time, proc.pid)

    return min(eligible, key=victim_key).pid


def run_bankers_algorithm(
    available: Sequence[int],
    allocation: Sequence[Sequence[int]],
    max_matrix: Sequence[Sequence[int]],
) -> dict[str, object]:
    """Run Banker's safety check over declared matrices only."""
    num_res = len(available)
    num_proc = len(allocation)
    if len(max_matrix) != num_proc:
        raise ValueError("allocation and max_matrix must have the same number of rows")

    need: list[list[int]] = []
    for i in range(num_proc):
        alloc_row = allocation[i]
        max_row = max_matrix[i]
        if len(alloc_row) != num_res or len(max_row) != num_res:
            raise ValueError("matrix row width must match length of available vector")
        row_need = [max_row[j] - alloc_row[j] for j in range(num_res)]
        if any(val < 0 for val in row_need):
            raise ValueError(f"negative need detected for process {i}")
        need.append(row_need)

    work = list(available)
    finish = [False] * num_proc
    sequence: list[int] = []

    while True:
        progressed = False
        for i in range(num_proc):
            if finish[i]:
                continue
            if all(need[i][j] <= work[j] for j in range(num_res)):
                for j in range(num_res):
                    work[j] += allocation[i][j]
                finish[i] = True
                sequence.append(i)
                progressed = True
        if not progressed:
            break

    is_safe = all(finish)
    return {
        "safe": is_safe,
        "sequence": sequence if is_safe else [],
    }
