"""Deterministic offline fallback router for mock mode and LLM failures."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Collection
from pathlib import Path
from typing import Any

import psutil

from backend.agent.gate import ConfirmationGate, DENIED_OBSERVATION, EventEmitter
from backend.tools.guards import PidGuardError, RunPidTracker, validate_target_pid
from backend.tools.registry import SafetyTier, dispatch_tool, get_tool_tier

ToolExecutor = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]

DEADLOCK_KEYWORDS: tuple[str, ...] = ("deadlock", "stuck", "frozen")
LOCK_KEYWORDS: tuple[str, ...] = ("lock", "blocked", "waiting")
CPU_KEYWORDS: tuple[str, ...] = ("cpu", "starv", "schedul", "slow")
MEMORY_KEYWORDS: tuple[str, ...] = ("memory", "ram", "swap", "page")


def classify_goal(goal: str) -> str | None:
    """Match a user goal deterministically using the spec's exact keyword priority."""
    text = goal.lower()
    if any(kw in text for kw in DEADLOCK_KEYWORDS):
        return "deadlock"
    if any(kw in text for kw in LOCK_KEYWORDS):
        return "lock"
    if any(kw in text for kw in CPU_KEYWORDS):
        return "cpu"
    if any(kw in text for kw in MEMORY_KEYWORDS):
        return "memory"
    return None


def goal_requests_kill(goal: str) -> bool:
    """Return True if the user goal explicitly asks to kill a process."""
    return "kill" in goal.lower()


def _lookup_process_name(pid: int | None, fallback: str) -> str:
    if pid is None:
        return fallback
    try:
        return str(psutil.Process(pid).name())
    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
        return fallback


def _extract_victim_name(deadlock_result: dict[str, Any], victim_pid: int) -> str:
    candidates = deadlock_result.get("candidates")
    if isinstance(candidates, list):
        for entry in candidates:
            if isinstance(entry, dict) and entry.get("pid") == victim_pid:
                name = entry.get("name")
                if name:
                    return str(name)
    return _lookup_process_name(victim_pid, f"pid-{victim_pid}")


async def _run_auto_tool(
    tool_name: str,
    args: dict[str, Any],
    *,
    emit: EventEmitter,
    execute_tool: ToolExecutor,
    executed_actions: set[tuple[str, int | None]],
    cached_results: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    pid_key = args.get("pid") if isinstance(args.get("pid"), int) else None
    action_key = (tool_name, pid_key)
    if action_key in executed_actions:
        return cached_results.get(tool_name)

    tier = get_tool_tier(tool_name)
    await emit(
        "tool_call",
        {
            "tool": tool_name,
            "args": args,
            "tier": tier.value,
            "mode": "offline",
        },
    )
    try:
        result = await execute_tool(tool_name, args)
    except (PidGuardError, KeyError, RuntimeError, ValueError, OSError) as exc:
        await emit(
            "observation",
            {
                "tool": tool_name,
                "result": {"error": str(exc), "type": type(exc).__name__},
                "ok": False,
                "mode": "offline",
            },
        )
        return None

    executed_actions.add(action_key)
    cached_results[tool_name] = result
    await emit(
        "observation",
        {
            "tool": tool_name,
            "result": result,
            "ok": True,
            "mode": "offline",
        },
    )
    return result


async def _propose_confirm_kill(
    *,
    pid: int,
    name: str,
    reason: str,
    gate: ConfirmationGate,
    emit: EventEmitter,
    execute_tool: ToolExecutor,
    executed_actions: set[tuple[str, int | None]],
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
) -> tuple[bool, dict[str, Any] | str]:
    tool_name = "kill_process"
    action_key = (tool_name, pid)
    if action_key in executed_actions or gate.is_blocked(tool_name, pid):
        return False, "skipped (already executed or denied)"

    tier = get_tool_tier(tool_name)
    if tier != SafetyTier.CONFIRM:
        raise RuntimeError(f"Expected CONFIRM tier for {tool_name}, got {tier}")

    args = {"pid": pid, "reason": reason[:200]}
    await emit(
        "tool_call",
        {
            "tool": tool_name,
            "args": args,
            "tier": tier.value,
            "mode": "offline",
        },
    )

    decision = await gate.request_confirmation(
        tool=tool_name,
        pid=pid,
        name=name,
        reason=args["reason"],
        emit=emit,
    )
    if not decision.approved:
        await emit(
            "observation",
            {
                "tool": tool_name,
                "result": DENIED_OBSERVATION,
                "ok": False,
                "mode": "offline",
            },
        )
        return False, DENIED_OBSERVATION

    # Re-run all PID safety guards after approval before executing.
    try:
        validate_target_pid(pid, tracker, protected_pids, current_uid)
        result = await execute_tool(tool_name, args)
    except (PidGuardError, KeyError, RuntimeError, ValueError, OSError) as exc:
        err_payload = {"error": str(exc), "type": type(exc).__name__}
        await emit(
            "observation",
            {
                "tool": tool_name,
                "result": err_payload,
                "ok": False,
                "mode": "offline",
            },
        )
        return False, err_payload

    executed_actions.add(action_key)
    await emit(
        "observation",
        {
            "tool": tool_name,
            "result": result,
            "ok": True,
            "mode": "offline",
        },
    )
    return True, result


async def run_offline_fallback(
    goal: str,
    *,
    reason: str,
    emit: EventEmitter,
    gate: ConfirmationGate,
    tracker: RunPidTracker,
    protected_pids: Collection[int] = (),
    current_uid: int | None = None,
    banker_path: Path | None = None,
    executed_actions: set[tuple[str, int | None]] | None = None,
    cached_results: dict[str, dict[str, Any]] | None = None,
    tool_executor: ToolExecutor | None = None,
) -> dict[str, Any]:
    """Execute the deterministic offline plan and emit a final offline event."""
    executed = set() if executed_actions is None else set(executed_actions)
    cached = {} if cached_results is None else dict(cached_results)

    async def _default_execute(name: str, args: dict[str, Any]) -> dict[str, Any]:
        return await asyncio.to_thread(
            dispatch_tool,
            name,
            args,
            tracker=tracker,
            protected_pids=protected_pids,
            current_uid=current_uid,
            banker_path=banker_path,
        )

    execute = tool_executor if tool_executor is not None else _default_execute
    route = classify_goal(goal)

    await emit(
        "thought",
        {
            "message": f"Switching to offline fallback ({reason}). Route: {route or 'unmatched'}.",
            "mode": "offline",
        },
    )

    summary = "Offline fallback completed with no matching diagnostic plan."

    if route == "deadlock":
        result = await _run_auto_tool(
            "check_deadlock",
            {},
            emit=emit,
            execute_tool=execute,
            executed_actions=executed,
            cached_results=cached,
        )
        if result is None:
            summary = "Offline deadlock check failed."
        elif result.get("has_cycle") and isinstance(result.get("victim_pid"), int):
            victim_pid = int(result["victim_pid"])
            victim_name = _extract_victim_name(result, victim_pid)
            ok, outcome = await _propose_confirm_kill(
                pid=victim_pid,
                name=victim_name,
                reason=f"Break detected FLOCK deadlock cycle (victim PID {victim_pid})",
                gate=gate,
                emit=emit,
                execute_tool=execute,
                executed_actions=executed,
                tracker=tracker,
                protected_pids=protected_pids,
                current_uid=current_uid,
            )
            if ok:
                summary = f"Detected deadlock cycle and terminated victim PID {victim_pid} ({victim_name})."
            elif outcome == DENIED_OBSERVATION:
                summary = f"Detected deadlock cycle; terminating victim PID {victim_pid} was {DENIED_OBSERVATION}."
            else:
                summary = f"Detected deadlock cycle; victim PID {victim_pid} kill was {outcome}."
        elif result.get("has_cycle"):
            summary = "Detected deadlock cycle, but no eligible unprotected victim PID was found."
        else:
            summary = "No FLOCK deadlock cycle detected."

    elif route == "lock":
        result = await _run_auto_tool(
            "inspect_locks",
            {},
            emit=emit,
            execute_tool=execute,
            executed_actions=executed,
            cached_results=cached,
        )
        if result is None:
            summary = "Offline lock inspection failed."
        else:
            count = int(result.get("count", 0))
            summary = f"Inspected /proc/locks: found {count} contended FLOCK entr{'y' if count == 1 else 'ies'}."

    elif route == "cpu":
        result = await _run_auto_tool(
            "analyze_scheduling",
            {"sample_s": 2.0},
            emit=emit,
            execute_tool=execute,
            executed_actions=executed,
            cached_results=cached,
        )
        if result is None:
            summary = "Offline scheduling analysis failed."
        else:
            pairs = result.get("pairs")
            if isinstance(pairs, list) and pairs:
                pair = pairs[0]
                hog_pid = int(pair["hog_pid"])
                starved_pid = int(pair["starved_pid"])
                suggested_nice = max(0, min(19, int(pair.get("suggested_nice", 0))))
                if ("renice_process", hog_pid) in executed or gate.is_blocked("renice_process", hog_pid):
                    summary = (
                        f"Detected starvation on PID {starved_pid} from hog PID {hog_pid}; "
                        "renice was skipped (already executed or denied)."
                    )
                else:
                    renice_res = await _run_auto_tool(
                        "renice_process",
                        {"pid": hog_pid, "nice": suggested_nice},
                        emit=emit,
                        execute_tool=execute,
                        executed_actions=executed,
                        cached_results=cached,
                    )
                    if renice_res is not None:
                        summary = (
                            f"Detected starvation of PID {starved_pid} by hog PID {hog_pid}; "
                            f"reniced PID {hog_pid} to nice {renice_res.get('new_nice', suggested_nice)}."
                        )
                    else:
                        summary = (
                            f"Detected starvation of PID {starved_pid} by hog PID {hog_pid}, "
                            f"but renice failed."
                        )
            else:
                summary = "Analyzed CPU scheduling: no single-core starvation pairs detected."

    elif route == "memory":
        result = await _run_auto_tool(
            "analyze_memory",
            {"sample_s": 2.0, "top_n": 5},
            emit=emit,
            execute_tool=execute,
            executed_actions=executed,
            cached_results=cached,
        )
        if result is None:
            summary = "Offline memory analysis failed."
        else:
            level = result.get("level", "UNKNOWN")
            avail = result.get("available_pct", "?")
            summary = f"Memory pressure level is {level} ({avail}% available)."
            top_rss = result.get("top_rss")
            if goal_requests_kill(goal) and isinstance(top_rss, list) and top_rss:
                top_proc = top_rss[0]
                if isinstance(top_proc, dict) and isinstance(top_proc.get("pid"), int):
                    target_pid = int(top_proc["pid"])
                    target_name = str(top_proc.get("name") or _lookup_process_name(target_pid, f"pid-{target_pid}"))
                    ok, outcome = await _propose_confirm_kill(
                        pid=target_pid,
                        name=target_name,
                        reason=f"Top RSS consumer ({top_proc.get('rss_mb', '?')} MB) during memory pressure",
                        gate=gate,
                        emit=emit,
                        execute_tool=execute,
                        executed_actions=executed,
                        tracker=tracker,
                        protected_pids=protected_pids,
                        current_uid=current_uid,
                    )
                    if ok:
                        summary += f" Terminated top RSS process PID {target_pid} ({target_name})."
                    elif outcome == DENIED_OBSERVATION:
                        summary += f" Kill of top RSS process PID {target_pid} was {DENIED_OBSERVATION}."
                    else:
                        summary += f" Kill of top RSS process PID {target_pid} was {outcome}."

    final_payload = {
        "summary": summary,
        "mode": "offline",
        "route": route,
        "reason": reason,
    }
    await emit("final", final_payload)
    return final_payload
