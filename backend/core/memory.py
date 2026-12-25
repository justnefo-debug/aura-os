"""Pure memory pressure analyzer and /proc parsers."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

CRITICAL_AVAIL_PCT = 10.0
WARNING_AVAIL_PCT = 25.0
CRITICAL_SWAP_OUT_PER_S = 100.0
WARNING_MAJOR_FAULTS_PER_S = 100.0
WARNING_PROCESS_RAM_FRACTION = 0.20


@dataclass(frozen=True)
class ProcessMemory:
    """RSS memory snapshot for a single process."""

    pid: int
    name: str
    rss_mb: float


@dataclass(frozen=True)
class MemoryReport:
    """Structured result of pure memory pressure analysis."""

    level: str
    available_pct: float
    swap_out_pages_per_s: float
    major_faults_per_s: float
    top_rss: tuple[ProcessMemory, ...]
    reasons: tuple[str, ...]


def parse_meminfo(text: str) -> dict[str, int]:
    """Parse /proc/meminfo text into a mapping of field name to integer kB."""
    result: dict[str, int] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if ":" not in line:
            continue
        key, rest = line.split(":", 1)
        tokens = rest.split()
        if not tokens:
            continue
        try:
            result[key.strip()] = int(tokens[0])
        except ValueError:
            continue
    return result


def parse_vmstat(text: str) -> dict[str, int]:
    """Parse /proc/vmstat text into a mapping of counter name to integer value."""
    result: dict[str, int] = {}
    for raw_line in text.splitlines():
        tokens = raw_line.split()
        if len(tokens) != 2:
            continue
        key, val_str = tokens
        try:
            result[key] = int(val_str)
        except ValueError:
            continue
    return result


def analyze_memory(
    meminfo_kb: Mapping[str, int],
    vmstat_before: Mapping[str, int],
    vmstat_after: Mapping[str, int],
    sample_s: float,
    processes: Sequence[ProcessMemory],
    top_n: int = 5,
) -> MemoryReport:
    """Classify memory pressure and return sorted top RSS consumers."""
    if sample_s <= 0:
        raise ValueError("sample_s must be positive")
    if top_n < 0:
        raise ValueError("top_n must be non-negative")

    total_kb = meminfo_kb.get("MemTotal", 0)
    if total_kb <= 0:
        raise ValueError("MemTotal must be positive")

    avail_kb = meminfo_kb.get("MemAvailable", 0)
    available_pct = (avail_kb / total_kb) * 100.0
    total_mb = total_kb / 1024.0

    swap_delta = max(0, vmstat_after.get("pswpout", 0) - vmstat_before.get("pswpout", 0))
    fault_delta = max(
        0, vmstat_after.get("pgmajfault", 0) - vmstat_before.get("pgmajfault", 0)
    )
    swap_out_pages_per_s = swap_delta / sample_s
    major_faults_per_s = fault_delta / sample_s

    sorted_procs = sorted(processes, key=lambda p: (-p.rss_mb, p.pid))
    top_rss = tuple(sorted_procs[:top_n])

    critical_reasons: list[str] = []
    if available_pct < CRITICAL_AVAIL_PCT:
        critical_reasons.append(f"available_pct {available_pct:.1f}% < 10.0%")
    if swap_out_pages_per_s > CRITICAL_SWAP_OUT_PER_S:
        critical_reasons.append(
            f"swap_out {swap_out_pages_per_s:.1f} pages/s > 100.0"
        )

    warning_reasons: list[str] = []
    if available_pct < WARNING_AVAIL_PCT:
        warning_reasons.append(f"available_pct {available_pct:.1f}% < 25.0%")
    if major_faults_per_s > WARNING_MAJOR_FAULTS_PER_S:
        warning_reasons.append(
            f"major_faults {major_faults_per_s:.1f}/s > 100.0"
        )
    ram_threshold_mb = total_mb * WARNING_PROCESS_RAM_FRACTION
    for proc in sorted_procs:
        if proc.rss_mb >= ram_threshold_mb:
            warning_reasons.append(
                f"pid {proc.pid} ({proc.name}) uses {proc.rss_mb:.1f} MB >= 20.0% of RAM"
            )
            break

    if critical_reasons:
        level = "CRITICAL"
        reasons = tuple(critical_reasons)
    elif warning_reasons:
        level = "WARNING"
        reasons = tuple(warning_reasons)
    else:
        level = "OK"
        reasons = ()

    return MemoryReport(
        level=level,
        available_pct=available_pct,
        swap_out_pages_per_s=swap_out_pages_per_s,
        major_faults_per_s=major_faults_per_s,
        top_rss=top_rss,
        reasons=reasons,
    )
