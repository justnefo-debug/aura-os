"""CLI smoke tester for running a single AURA OS tool and printing JSON."""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any

from pydantic import ValidationError

from backend.tools.guards import PidGuardError, RunPidTracker, collect_protected_pids
from backend.tools.registry import TOOL_REGISTRY, dispatch_tool


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m backend.smoke",
        description="Run a single registered AURA OS tool and print indented JSON.",
    )
    parser.add_argument("tool_name", choices=sorted(TOOL_REGISTRY.keys()))
    parser.add_argument("--pid", type=int, default=None, help="Target PID for action tools.")
    parser.add_argument("--nice", type=int, default=None, help="Target nice value (0-19).")
    parser.add_argument("--reason", type=str, default=None, help="Reason for kill_process.")
    parser.add_argument("--name", type=str, default=None, help="Preset command name for run_command.")
    parser.add_argument("--sample-s", type=float, default=None, help="Sampling duration in seconds.")
    parser.add_argument("--top-n", type=int, default=None, help="Top RSS process count.")
    parser.add_argument(
        "--seed-pid",
        action="store_true",
        help="Seed RunPidTracker with --pid before calling action tools.",
    )
    return parser


def _build_tool_args(args: argparse.Namespace) -> dict[str, Any]:
    tool_args: dict[str, Any] = {}
    if args.pid is not None:
        tool_args["pid"] = args.pid
    if args.nice is not None:
        tool_args["nice"] = args.nice
    if args.reason is not None:
        tool_args["reason"] = args.reason
    if args.name is not None:
        tool_args["name"] = args.name
    if args.sample_s is not None:
        tool_args["sample_s"] = args.sample_s
    if args.top_n is not None:
        tool_args["top_n"] = args.top_n
    return tool_args


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    tracker = RunPidTracker()
    if args.seed_pid and args.pid is not None:
        tracker.record_pid(args.pid)

    protected_pids = collect_protected_pids()
    tool_args = _build_tool_args(args)

    try:
        result = dispatch_tool(
            args.tool_name,
            tool_args,
            tracker=tracker,
            protected_pids=protected_pids,
        )
    except (PidGuardError, ValidationError, KeyError, RuntimeError, ValueError, OSError) as exc:
        print(
            json.dumps(
                {"error": str(exc), "type": type(exc).__name__},
                indent=2,
            )
        )
        return 1

    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
