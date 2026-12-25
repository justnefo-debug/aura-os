"""Single source of truth for AURA OS tool definitions, tiers, and schemas."""

from __future__ import annotations

from collections.abc import Callable, Collection
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.tools import linux
from backend.tools.guards import RunPidTracker


class SafetyTier(str, Enum):
    """Execution safety tier enforced by the agent gate."""

    AUTO = "AUTO"
    CONFIRM = "CONFIRM"


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AnalyzeSchedulingInput(_StrictModel):
    sample_s: float = Field(
        default=2.0,
        ge=0.5,
        le=5.0,
        description="Sampling window in seconds (0.5 to 5.0).",
    )


class InspectLocksInput(_StrictModel):
    pass


class CheckDeadlockInput(_StrictModel):
    pass


class AnalyzeMemoryInput(_StrictModel):
    sample_s: float = Field(
        default=2.0,
        ge=0.5,
        le=5.0,
        description="Sampling window in seconds (0.5 to 5.0).",
    )
    top_n: int = Field(
        default=5,
        ge=1,
        le=10,
        description="Number of top RSS consumers to return (1 to 10).",
    )


class ReniceProcessInput(_StrictModel):
    pid: int = Field(gt=1, description="Target process ID (> 1) observed in this run.")
    nice: int = Field(ge=0, le=19, description="New nice value (0 to 19).")


class KillProcessInput(_StrictModel):
    pid: int = Field(gt=1, description="Target process ID (> 1) observed in this run.")
    reason: str = Field(
        min_length=1,
        max_length=200,
        description="Short reason explaining why this process should be terminated.",
    )


class RunCommandInput(_StrictModel):
    name: Literal["uptime", "free", "df", "vmstat", "lslocks"] = Field(
        description="Allowed read-only preset diagnostic command name."
    )


@dataclass(frozen=True)
class ToolSpec:
    """Registry entry defining a tool's tier, schema, and adapter binding."""

    name: str
    tier: SafetyTier
    description: str
    input_model: type[BaseModel]
    handler: Callable[..., dict[str, Any]]


def _run_analyze_scheduling(
    args: AnalyzeSchedulingInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del protected_pids, current_uid, banker_path
    return linux.analyze_scheduling(sample_s=args.sample_s, tracker=tracker)


def _run_inspect_locks(
    args: InspectLocksInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del args, protected_pids, current_uid, banker_path
    return linux.inspect_locks(tracker=tracker)


def _run_check_deadlock(
    args: CheckDeadlockInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del args, current_uid
    return linux.check_deadlock(
        tracker=tracker,
        protected_pids=protected_pids,
        banker_path=banker_path,
    )


def _run_analyze_memory(
    args: AnalyzeMemoryInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del protected_pids, current_uid, banker_path
    return linux.analyze_memory(
        sample_s=args.sample_s,
        top_n=args.top_n,
        tracker=tracker,
    )


def _run_renice_process(
    args: ReniceProcessInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del banker_path
    return linux.renice_process(
        pid=args.pid,
        nice=args.nice,
        tracker=tracker,
        protected_pids=protected_pids,
        current_uid=current_uid,
    )


def _run_kill_process(
    args: KillProcessInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del banker_path
    return linux.kill_process(
        pid=args.pid,
        reason=args.reason,
        tracker=tracker,
        protected_pids=protected_pids,
        current_uid=current_uid,
    )


def _run_command(
    args: RunCommandInput,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None,
    banker_path: Path | None,
) -> dict[str, Any]:
    del tracker, protected_pids, current_uid, banker_path
    return linux.run_command(name=args.name)


TOOL_REGISTRY: dict[str, ToolSpec] = {
    "analyze_scheduling": ToolSpec(
        name="analyze_scheduling",
        tier=SafetyTier.AUTO,
        description="Sample CPU usage and detect hog/starved process pairs pinned to a single core.",
        input_model=AnalyzeSchedulingInput,
        handler=_run_analyze_scheduling,
    ),
    "inspect_locks": ToolSpec(
        name="inspect_locks",
        tier=SafetyTier.AUTO,
        description="Inspect /proc/locks for contended FLOCK file locks and resolve lock file paths.",
        input_model=InspectLocksInput,
        handler=_run_inspect_locks,
    ),
    "check_deadlock": ToolSpec(
        name="check_deadlock",
        tier=SafetyTier.AUTO,
        description="Detect FLOCK deadlock cycles, pick a lowest-cost victim, and run Banker's on declared matrices.",
        input_model=CheckDeadlockInput,
        handler=_run_check_deadlock,
    ),
    "analyze_memory": ToolSpec(
        name="analyze_memory",
        tier=SafetyTier.AUTO,
        description="Classify memory pressure from /proc/meminfo, /proc/vmstat, and top RSS processes.",
        input_model=AnalyzeMemoryInput,
        handler=_run_analyze_memory,
    ),
    "renice_process": ToolSpec(
        name="renice_process",
        tier=SafetyTier.AUTO,
        description="Lower priority (raise nice value) of a hog process observed in this run.",
        input_model=ReniceProcessInput,
        handler=_run_renice_process,
    ),
    "kill_process": ToolSpec(
        name="kill_process",
        tier=SafetyTier.CONFIRM,
        description="Terminate a process observed in this run (SIGTERM, then SIGKILL after 3 s). Requires user confirmation.",
        input_model=KillProcessInput,
        handler=_run_kill_process,
    ),
    "run_command": ToolSpec(
        name="run_command",
        tier=SafetyTier.CONFIRM,
        description="Run a preset read-only diagnostic command (uptime, free, df, vmstat, lslocks). Requires user confirmation.",
        input_model=RunCommandInput,
        handler=_run_command,
    ),
}


def get_tool_tier(name: str) -> SafetyTier:
    """Return the safety tier for a registered tool name."""
    spec = TOOL_REGISTRY.get(name)
    if spec is None:
        raise KeyError(f"Unknown tool '{name}'")
    return spec.tier


def build_openai_tool_schemas() -> list[dict[str, Any]]:
    """Build OpenAI-compatible function tool schemas for all registered tools."""
    schemas: list[dict[str, Any]] = []
    for spec in TOOL_REGISTRY.values():
        parameters = spec.input_model.model_json_schema()
        parameters.pop("title", None)
        schemas.append(
            {
                "type": "function",
                "function": {
                    "name": spec.name,
                    "description": spec.description,
                    "parameters": parameters,
                },
            }
        )
    return schemas


def dispatch_tool(
    name: str,
    raw_args: dict[str, Any] | None,
    *,
    tracker: RunPidTracker,
    protected_pids: Collection[int] = (),
    current_uid: int | None = None,
    banker_path: Path | None = None,
) -> dict[str, Any]:
    """Validate arguments strictly with Pydantic and execute the registered tool."""
    spec = TOOL_REGISTRY.get(name)
    if spec is None:
        raise KeyError(f"Unknown tool '{name}'")
    validated = spec.input_model.model_validate(raw_args or {})
    return spec.handler(validated, tracker, protected_pids, current_uid, banker_path)
