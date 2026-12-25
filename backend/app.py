"""FastAPI server for AURA OS with token auth, SSE run events, and parent-PID watchdog."""

from __future__ import annotations

import asyncio
import hmac
import json
import os
import signal
import time
import uuid
from collections import OrderedDict
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import psutil
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from backend.agent.gate import (
    ActionAlreadyResolvedError,
    ActionNotFoundError,
    ConfirmationGate,
)
from backend.agent.loop import run_agent
from backend.config import load_settings
from backend.core.sync import find_flock_contention
from backend.tools.guards import collect_protected_pids

PARENT_WATCHDOG_INTERVAL_S = 1.0
MAX_RETAINED_RUNS = 20
_PROC_LOCKS_PATH = Path("/proc/locks")


class CreateRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    goal: str = Field(min_length=1, max_length=2000)


class ActionDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    approve: bool


@dataclass
class RunSession:
    """In-memory state for a single agent run and its SSE subscribers."""

    run_id: str
    goal: str
    gate: ConfirmationGate = field(default_factory=ConfirmationGate)
    events: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    subscribers: list[asyncio.Queue[tuple[str, dict[str, Any]] | None]] = field(default_factory=list)
    done: bool = False
    task: asyncio.Task[Any] | None = None

    async def emit(self, event_type: str, data: dict[str, Any]) -> None:
        item = (event_type, data)
        self.events.append(item)
        for queue in list(self.subscribers):
            await queue.put(item)

    async def finish(self) -> None:
        self.done = True
        for queue in list(self.subscribers):
            await queue.put(None)

    def subscribe(self) -> tuple[list[tuple[str, dict[str, Any]]], asyncio.Queue[tuple[str, dict[str, Any]] | None]]:
        queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()
        backlog = list(self.events)
        if not self.done:
            self.subscribers.append(queue)
        return backlog, queue

    def unsubscribe(self, queue: asyncio.Queue[tuple[str, dict[str, Any]] | None]) -> None:
        if queue in self.subscribers:
            self.subscribers.remove(queue)


def _format_sse(event_type: str, data: dict[str, Any]) -> str:
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event_type}\ndata: {payload}\n\n"


def _default_parent_changed_handler() -> None:
    sig = getattr(signal, "SIGTERM", None)
    if sig is not None:
        os.kill(os.getpid(), sig)
    else:
        raise SystemExit(0)


async def _parent_pid_watchdog(
    initial_ppid: int,
    *,
    get_ppid: Callable[[], int] = os.getppid,
    on_parent_changed: Callable[[], None] = _default_parent_changed_handler,
    interval_s: float = PARENT_WATCHDOG_INTERVAL_S,
) -> None:
    """Exit cleanly if the parent PID changes so no orphan process holds port 8765."""
    while True:
        await asyncio.sleep(interval_s)
        if get_ppid() != initial_ppid:
            on_parent_changed()
            return


def _collect_telemetry_snapshot() -> dict[str, Any]:
    cpu_percent = round(float(psutil.cpu_percent(interval=None)), 1)
    vm = psutil.virtual_memory()
    swap = psutil.swap_memory()

    flock_contention_count = 0
    if _PROC_LOCKS_PATH.exists():
        try:
            raw_locks = _PROC_LOCKS_PATH.read_text(encoding="utf-8", errors="replace")
            flock_contention_count = len(find_flock_contention(raw_locks))
        except OSError:
            flock_contention_count = 0

    proc_count = len(psutil.pids())
    return {
        "timestamp": time.time(),
        "cpu": {
            "percent": cpu_percent,
            "cores": psutil.cpu_count(logical=True) or 1,
        },
        "memory": {
            "percent": round(float(vm.percent), 1),
            "available_mb": round(float(vm.available) / (1024.0 * 1024.0), 1),
            "total_mb": round(float(vm.total) / (1024.0 * 1024.0), 1),
            "swap_percent": round(float(swap.percent), 1),
        },
        "locks": {
            "contended_flocks": flock_contention_count,
        },
        "processes": {
            "count": proc_count,
        },
    }


def _detect_electron_pid() -> int | None:
    raw = os.environ.get("AURA_ELECTRON_PID", "").strip()
    if raw.isdigit():
        return int(raw)
    ppid = os.getppid()
    return ppid if ppid > 1 else None


def _require_token(x_aura_token: str | None = Header(default=None, alias="X-Aura-Token")) -> None:
    expected = load_settings().aura_token
    if not expected or x_aura_token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or unconfigured authentication token",
        )
    if not hmac.compare_digest(x_aura_token.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid authentication token",
        )


def create_app() -> FastAPI:
    """Create the AURA OS FastAPI application with docs disabled and no CORS."""

    @asynccontextmanager
    async def lifespan(fastapi_app: FastAPI) -> AsyncIterator[None]:
        initial_ppid = os.getppid()
        fastapi_app.state.initial_ppid = initial_ppid
        watchdog_task = asyncio.create_task(_parent_pid_watchdog(initial_ppid))
        fastapi_app.state.watchdog_task = watchdog_task
        try:
            yield
        finally:
            watchdog_task.cancel()
            try:
                await watchdog_task
            except asyncio.CancelledError:
                pass
            active = fastapi_app.state.active_run
            if active is not None and active.task is not None and not active.task.done():
                active.gate.cancel_all()
                active.task.cancel()
                try:
                    await active.task
                except asyncio.CancelledError:
                    pass

    fastapi_app = FastAPI(
        title="AURA OS Backend",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    fastapi_app.state.runs = OrderedDict()
    fastapi_app.state.active_run = None
    fastapi_app.state.run_runner = run_agent

    def _get_active_run_id() -> str | None:
        active: RunSession | None = fastapi_app.state.active_run
        if active is not None and active.task is not None and not active.task.done():
            return active.run_id
        return None

    async def _execute_run(session: RunSession) -> None:
        try:
            settings = load_settings()
            protected = collect_protected_pids(
                electron_pid=_detect_electron_pid(),
                fastapi_pid=os.getpid(),
            )
            runner = fastapi_app.state.run_runner
            await runner(
                session.goal,
                emit=session.emit,
                gate=session.gate,
                settings=settings,
                protected_pids=protected,
            )
        except asyncio.CancelledError:
            session.gate.cancel_all()
            raise
        except Exception as exc:
            await session.emit(
                "error",
                {"error": str(exc), "type": type(exc).__name__},
            )
        finally:
            session.gate.cancel_all()
            if fastapi_app.state.active_run is session:
                fastapi_app.state.active_run = None
            await session.finish()

    @fastapi_app.get("/health", dependencies=[Depends(_require_token)])
    async def health() -> dict[str, Any]:
        settings = load_settings()
        return {
            "status": "ok",
            "mode": settings.mode,
            "active_run_id": _get_active_run_id(),
        }

    @fastapi_app.get("/telemetry", dependencies=[Depends(_require_token)])
    async def telemetry() -> dict[str, Any]:
        return await asyncio.to_thread(_collect_telemetry_snapshot)

    @fastapi_app.post("/runs", dependencies=[Depends(_require_token)])
    async def create_run(payload: CreateRunRequest) -> dict[str, str]:
        if _get_active_run_id() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A run is already active",
            )

        run_id = uuid.uuid4().hex
        session = RunSession(run_id=run_id, goal=payload.goal)
        runs: OrderedDict[str, RunSession] = fastapi_app.state.runs
        runs[run_id] = session
        while len(runs) > MAX_RETAINED_RUNS:
            oldest_id, oldest_session = next(iter(runs.items()))
            if oldest_session is fastapi_app.state.active_run:
                break
            runs.pop(oldest_id, None)

        fastapi_app.state.active_run = session
        session.task = asyncio.create_task(_execute_run(session))
        return {"run_id": run_id}

    @fastapi_app.get("/runs/{run_id}/events", dependencies=[Depends(_require_token)])
    async def stream_run_events(run_id: str) -> StreamingResponse:
        runs: OrderedDict[str, RunSession] = fastapi_app.state.runs
        session = runs.get(run_id)
        if session is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Unknown run '{run_id}'",
            )

        backlog, queue = session.subscribe()

        async def _event_stream() -> AsyncIterator[str]:
            try:
                for event_type, data in backlog:
                    yield _format_sse(event_type, data)
                if session.done:
                    return
                while True:
                    item = await queue.get()
                    if item is None:
                        break
                    event_type, data = item
                    yield _format_sse(event_type, data)
            finally:
                session.unsubscribe(queue)

        return StreamingResponse(
            _event_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    @fastapi_app.post(
        "/runs/{run_id}/actions/{action_id}",
        dependencies=[Depends(_require_token)],
    )
    async def resolve_run_action(
        run_id: str,
        action_id: str,
        payload: ActionDecisionRequest,
    ) -> dict[str, Any]:
        runs: OrderedDict[str, RunSession] = fastapi_app.state.runs
        session = runs.get(run_id)
        if session is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Unknown run '{run_id}'",
            )

        try:
            approved = session.gate.resolve(action_id, payload.approve)
        except ActionNotFoundError as exc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=str(exc),
            ) from exc
        except ActionAlreadyResolvedError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=str(exc),
            ) from exc

        return {
            "run_id": run_id,
            "action_id": action_id,
            "approved": approved,
        }

    return fastapi_app


app = create_app()
