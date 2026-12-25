"""Single-use confirmation gate and per-run blocklist for CONFIRM tools."""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

DEFAULT_CONFIRM_TIMEOUT_S = 60.0
DENIED_OBSERVATION = "denied by user"

EventEmitter = Callable[[str, dict[str, Any]], Awaitable[None]]


class ActionNotFoundError(KeyError):
    """Raised when attempting to resolve an unknown confirmation action ID."""


class ActionAlreadyResolvedError(RuntimeError):
    """Raised when attempting to resolve an action ID that was already handled."""


@dataclass(frozen=True)
class GateDecision:
    """Outcome of awaiting a CONFIRM action through the confirmation gate."""

    action_id: str | None
    approved: bool
    observation: str
    timed_out: bool = False
    blocked: bool = False


class ConfirmationGate:
    """Coordinates pending user confirmations for a single agent run."""

    def __init__(self, timeout_s: float = DEFAULT_CONFIRM_TIMEOUT_S) -> None:
        self._timeout_s = timeout_s
        self._pending: dict[str, asyncio.Future[bool]] = {}
        self._resolved: set[str] = set()
        self._blocked: set[tuple[str, int | None]] = set()

    @property
    def blocked_actions(self) -> frozenset[tuple[str, int | None]]:
        """Return an immutable snapshot of blocked (tool, pid) pairs."""
        return frozenset(self._blocked)

    def is_blocked(self, tool: str, pid: int | None) -> bool:
        """Return True if (tool, pid) was previously denied or timed out in this run."""
        return (tool, pid) in self._blocked

    def block(self, tool: str, pid: int | None) -> None:
        """Record (tool, pid) in the per-run blocklist."""
        self._blocked.add((tool, pid))

    def has_pending(self) -> bool:
        """Return True if at least one confirmation request is awaiting a decision."""
        return bool(self._pending)

    def resolve(self, action_id: str, approve: bool) -> bool:
        """Resolve a pending action strictly once.

        Raises ActionNotFoundError (404) for unknown IDs and
        ActionAlreadyResolvedError (409) for already-resolved IDs.
        """
        if action_id in self._resolved:
            raise ActionAlreadyResolvedError(f"Action '{action_id}' was already resolved")

        future = self._pending.get(action_id)
        if future is None:
            raise ActionNotFoundError(f"Unknown action '{action_id}'")

        if future.done():
            self._resolved.add(action_id)
            self._pending.pop(action_id, None)
            raise ActionAlreadyResolvedError(f"Action '{action_id}' was already resolved")

        decision = bool(approve)
        self._resolved.add(action_id)
        self._pending.pop(action_id, None)
        future.set_result(decision)
        return decision

    def cancel_all(self) -> None:
        """Deny and clear all pending confirmations (e.g., on run cancellation)."""
        for action_id, future in list(self._pending.items()):
            self._resolved.add(action_id)
            self._pending.pop(action_id, None)
            if not future.done():
                future.set_result(False)

    async def request_confirmation(
        self,
        *,
        tool: str,
        pid: int | None,
        name: str,
        reason: str,
        emit: EventEmitter,
    ) -> GateDecision:
        """Emit confirm_required and wait for a single-use approval or timeout."""
        if self.is_blocked(tool, pid):
            return GateDecision(
                action_id=None,
                approved=False,
                observation=DENIED_OBSERVATION,
                blocked=True,
            )

        action_id = uuid.uuid4().hex
        loop = asyncio.get_running_loop()
        future: asyncio.Future[bool] = loop.create_future()
        self._pending[action_id] = future

        await emit(
            "confirm_required",
            {
                "action_id": action_id,
                "tool": tool,
                "pid": pid,
                "name": name,
                "reason": reason,
            },
        )

        try:
            approved = await asyncio.wait_for(asyncio.shield(future), timeout=self._timeout_s)
        except asyncio.TimeoutError:
            self._pending.pop(action_id, None)
            self._resolved.add(action_id)
            if not future.done():
                future.set_result(False)
            self._blocked.add((tool, pid))
            return GateDecision(
                action_id=action_id,
                approved=False,
                observation=DENIED_OBSERVATION,
                timed_out=True,
            )
        except asyncio.CancelledError:
            self._pending.pop(action_id, None)
            self._resolved.add(action_id)
            if not future.done():
                future.cancel()
            raise

        if not approved:
            self._blocked.add((tool, pid))
            return GateDecision(
                action_id=action_id,
                approved=False,
                observation=DENIED_OBSERVATION,
            )

        return GateDecision(
            action_id=action_id,
            approved=True,
            observation="approved by user",
        )
