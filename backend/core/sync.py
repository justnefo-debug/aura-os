"""Pure /proc/locks parser and FLOCK contention analyzer."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass


@dataclass(frozen=True)
class LockEntry:
    """Single parsed row from /proc/locks."""

    lock_type: str
    mode: str
    access: str
    pid: int
    lock_key: str
    is_waiter: bool


@dataclass(frozen=True)
class LockContention:
    """Contended FLOCK resource grouped by major:minor:inode."""

    lock_key: str
    holders: tuple[LockEntry, ...]
    waiters: tuple[LockEntry, ...]


def parse_proc_locks(text: str) -> list[LockEntry]:
    """Parse raw /proc/locks text into LockEntry records."""
    entries: list[LockEntry] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or ":" not in line:
            continue
        _, rest = line.split(":", 1)
        rest = rest.lstrip()
        is_waiter = rest.startswith("->")
        if is_waiter:
            rest = rest[2:].lstrip()

        parts = rest.split()
        if len(parts) < 5:
            continue

        lock_type, mode, access, pid_str, lock_key = parts[:5]
        if len(lock_key.split(":")) != 3:
            continue
        try:
            pid = int(pid_str)
        except ValueError:
            continue

        entries.append(
            LockEntry(
                lock_type=lock_type,
                mode=mode,
                access=access,
                pid=pid,
                lock_key=lock_key,
                is_waiter=is_waiter,
            )
        )
    return entries


def find_flock_contention(text: str) -> list[LockContention]:
    """Return FLOCK lock keys that have at least one waiter."""
    grouped: dict[str, tuple[list[LockEntry], list[LockEntry]]] = defaultdict(
        lambda: ([], [])
    )
    for entry in parse_proc_locks(text):
        if entry.lock_type != "FLOCK":
            continue
        holders, waiters = grouped[entry.lock_key]
        if entry.is_waiter:
            waiters.append(entry)
        else:
            holders.append(entry)

    return [
        LockContention(
            lock_key=lock_key,
            holders=tuple(holders),
            waiters=tuple(waiters),
        )
        for lock_key, (holders, waiters) in sorted(grouped.items())
        if waiters
    ]
