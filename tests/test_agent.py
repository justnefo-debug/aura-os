"""Host-safe unit tests for agent harness, LLM client, confirm gate, fallback, and FastAPI app."""

from __future__ import annotations

import asyncio
import copy
import json
from typing import Any
from unittest.mock import patch

import httpx
import pytest

from backend.agent.fallback import classify_goal, goal_requests_kill, run_offline_fallback
from backend.agent.gate import (
    ActionAlreadyResolvedError,
    ActionNotFoundError,
    ConfirmationGate,
    DENIED_OBSERVATION,
)
from backend.agent.llm import LLMHTTPError, LLMTimeoutError, complete_chat
from backend.agent.loop import run_agent
from backend.app import _parent_pid_watchdog, create_app
from backend.config import Settings
from backend.tools.guards import PidGuardError, RunPidTracker


def _make_settings(mode: str = "live", token: str = "test-secret-token") -> Settings:
    return Settings(
        aura_token=token,
        llm_base_url="https://example.test/v1beta/openai/",
        llm_model="gemini-3.5-flash-lite",
        llm_key="fake-api-key",
        mode=mode,
        banker_path=None,  # type: ignore[arg-type]
    )


def test_llm_preserves_thought_signature_and_omits_sampling_params() -> None:
    captured_requests: list[dict[str, Any]] = []
    thought_sig = {"google": {"thought_signature": "sig-abc-123-opaque=="}}
    assistant_turn_1: dict[str, Any] = {
        "role": "assistant",
        "content": None,
        "tool_calls": [
            {
                "id": "call_1",
                "type": "function",
                "function": {"name": "inspect_locks", "arguments": "{}"},
                "extra_content": copy.deepcopy(thought_sig),
            }
        ],
    }
    assistant_turn_2: dict[str, Any] = {
        "role": "assistant",
        "content": "No contended FLOCK locks were found.",
    }
    responses = [assistant_turn_1, assistant_turn_2]

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://example.test/v1beta/openai/chat/completions"
        assert request.headers["Authorization"] == "Bearer fake-api-key"
        body = json.loads(request.content.decode("utf-8"))
        assert body["model"] == "gemini-3.5-flash-lite"
        assert body["stream"] is False
        assert "temperature" not in body
        assert "top_p" not in body
        assert "top_k" not in body
        captured_requests.append(body)
        msg = responses[len(captured_requests) - 1]
        return httpx.Response(200, json={"choices": [{"message": msg}]})

    async def _run() -> dict[str, Any]:
        events: list[tuple[str, dict[str, Any]]] = []

        async def emit(event_type: str, data: dict[str, Any]) -> None:
            events.append((event_type, data))

        async def fake_exec(name: str, args: dict[str, Any]) -> dict[str, Any]:
            assert name == "inspect_locks"
            assert args == {}
            return {"count": 0, "contentions": []}

        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as client:
            result = await run_agent(
                "Check for lock contention",
                emit=emit,
                gate=ConfirmationGate(),
                settings=_make_settings("live"),
                protected_pids={1},
                http_client=client,
                tool_executor=fake_exec,
            )
        assert events[-1][0] == "final"
        assert events[-1][1]["mode"] == "live"
        return result

    asyncio.run(_run())

    assert len(captured_requests) == 2
    follow_up_messages = captured_requests[1]["messages"]
    echoed_assistant = follow_up_messages[2]
    assert echoed_assistant == assistant_turn_1
    assert echoed_assistant["tool_calls"][0]["extra_content"] == thought_sig
    assert follow_up_messages[3]["role"] == "tool"
    assert follow_up_messages[3]["tool_call_id"] == "call_1"


def test_llm_timeout_and_http_error_raise_typed_errors() -> None:
    async def _run() -> None:
        def err_handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(503, json={"error": "unavailable"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(err_handler)) as client:
            with pytest.raises(LLMHTTPError):
                await complete_chat([], [], settings=_make_settings("live"), client=client)

        async def slow_handler(request: httpx.Request) -> httpx.Response:
            await asyncio.sleep(0.2)
            return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": "ok"}}]})

        async with httpx.AsyncClient(transport=httpx.MockTransport(slow_handler)) as client:
            with pytest.raises(LLMTimeoutError):
                await complete_chat(
                    [],
                    [],
                    settings=_make_settings("live"),
                    client=client,
                    timeout_s=0.02,
                )

    asyncio.run(_run())


def test_app_auth_docs_disabled_no_cors_and_active_run_conflict(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURA_TOKEN", "secret-123")
    monkeypatch.setenv("AURA_MODE", "mock")

    app = create_app()
    started = asyncio.Event()
    release = asyncio.Event()

    async def blocking_runner(goal: str, *, emit: Any, gate: ConfirmationGate, **kwargs: Any) -> dict[str, Any]:
        started.set()
        await emit("thought", {"message": f"working on {goal}"})
        await release.wait()
        final = {"summary": "done", "mode": "offline"}
        await emit("final", final)
        return final

    app.state.run_runner = blocking_runner

    async def _run() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            # Missing / wrong token rejected with 401 / 403
            r_missing = await client.get("/health")
            assert r_missing.status_code == 401

            r_wrong = await client.get("/health", headers={"X-Aura-Token": "wrong-token"})
            assert r_wrong.status_code == 403

            # OpenAPI/docs disabled
            for docs_path in ("/docs", "/redoc", "/openapi.json"):
                r_doc = await client.get(docs_path)
                assert r_doc.status_code == 404

            # No CORS middleware headers
            r_ok = await client.get(
                "/health",
                headers={"X-Aura-Token": "secret-123", "Origin": "https://evil.example"},
            )
            assert r_ok.status_code == 200
            assert "access-control-allow-origin" not in {k.lower() for k in r_ok.headers}

            # Start first run -> 200
            r_run1 = await client.post(
                "/runs",
                headers={"X-Aura-Token": "secret-123"},
                json={"goal": "inspect locks"},
            )
            assert r_run1.status_code == 200
            run_id = r_run1.json()["run_id"]
            await asyncio.wait_for(started.wait(), timeout=2.0)

            # Second concurrent run -> 409
            r_run2 = await client.post(
                "/runs",
                headers={"X-Aura-Token": "secret-123"},
                json={"goal": "check cpu"},
            )
            assert r_run2.status_code == 409

            # Unknown action ID -> 404
            r_bad_action = await client.post(
                f"/runs/{run_id}/actions/nonexistent",
                headers={"X-Aura-Token": "secret-123"},
                json={"approve": True},
            )
            assert r_bad_action.status_code == 404

            # Finish run and verify SSE stream emits events
            release.set()
            r_events = await client.get(
                f"/runs/{run_id}/events",
                headers={"X-Aura-Token": "secret-123"},
            )
            assert r_events.status_code == 200
            assert "event: thought" in r_events.text
            assert "event: final" in r_events.text

            # Wait briefly for task cleanup so next run succeeds
            await asyncio.sleep(0.05)
            r_run3 = await client.post(
                "/runs",
                headers={"X-Aura-Token": "secret-123"},
                json={"goal": "memory check"},
            )
            assert r_run3.status_code == 200

            # Unconfigured AURA_TOKEN fails closed with 401
            monkeypatch.setenv("AURA_TOKEN", "")
            r_unconf = await client.get("/health", headers={"X-Aura-Token": "secret-123"})
            assert r_unconf.status_code == 401

    asyncio.run(_run())


def test_app_action_endpoint_single_use_and_watchdog() -> None:
    async def _run() -> None:
        gate = ConfirmationGate(timeout_s=5.0)
        emitted: list[tuple[str, dict[str, Any]]] = []

        async def emit(event_type: str, data: dict[str, Any]) -> None:
            emitted.append((event_type, data))

        # Approve flow
        task = asyncio.create_task(
            gate.request_confirmation(
                tool="kill_process",
                pid=4242,
                name="worker",
                reason="deadlock victim",
                emit=emit,
            )
        )
        await asyncio.sleep(0.02)
        action_id = emitted[0][1]["action_id"]
        assert emitted[0][0] == "confirm_required"
        assert emitted[0][1]["pid"] == 4242

        with pytest.raises(ActionNotFoundError):
            gate.resolve("unknown-id", True)

        assert gate.resolve(action_id, True) is True
        decision = await task
        assert decision.approved is True

        # Single-use rejection on second resolve
        with pytest.raises(ActionAlreadyResolvedError):
            gate.resolve(action_id, False)

        # Parent-PID watchdog fires once when ppid changes
        calls = iter([100, 100, 1])
        triggered: list[bool] = []
        await asyncio.wait_for(
            _parent_pid_watchdog(
                100,
                get_ppid=lambda: next(calls),
                on_parent_changed=lambda: triggered.append(True),
                interval_s=0.01,
            ),
            timeout=1.0,
        )
        assert triggered == [True]

    asyncio.run(_run())


def test_confirm_gate_deny_blocks_reproposal_and_timeout() -> None:
    async def _run() -> None:
        gate = ConfirmationGate(timeout_s=0.05)
        emitted: list[tuple[str, dict[str, Any]]] = []

        async def emit(event_type: str, data: dict[str, Any]) -> None:
            emitted.append((event_type, data))

        # Deny flow records (tool, pid) in blocklist
        task = asyncio.create_task(
            gate.request_confirmation(
                tool="kill_process",
                pid=5001,
                name="victim",
                reason="break cycle",
                emit=emit,
            )
        )
        await asyncio.sleep(0.01)
        action_id = emitted[0][1]["action_id"]
        gate.resolve(action_id, False)
        deny_decision = await task
        assert deny_decision.approved is False
        assert deny_decision.observation == DENIED_OBSERVATION
        assert gate.is_blocked("kill_process", 5001) is True
        assert gate.is_blocked("kill_process", 5002) is False

        # Re-proposing same (tool, pid) does NOT emit confirm_required again
        emitted_count = len(emitted)
        blocked_decision = await gate.request_confirmation(
            tool="kill_process",
            pid=5001,
            name="victim",
            reason="retry",
            emit=emit,
        )
        assert blocked_decision.approved is False
        assert blocked_decision.blocked is True
        assert blocked_decision.observation == DENIED_OBSERVATION
        assert len(emitted) == emitted_count

        # Timeout flow denies and blocks (tool, pid)
        timeout_decision = await gate.request_confirmation(
            tool="kill_process",
            pid=6001,
            name="slow_victim",
            reason="break cycle",
            emit=emit,
        )
        assert timeout_decision.approved is False
        assert timeout_decision.timed_out is True
        assert timeout_decision.observation == DENIED_OBSERVATION
        assert gate.is_blocked("kill_process", 6001) is True

        # Late resolve after timeout is rejected as already resolved (409)
        assert timeout_decision.action_id is not None
        with pytest.raises(ActionAlreadyResolvedError):
            gate.resolve(timeout_decision.action_id, True)

    asyncio.run(_run())


def test_loop_reruns_guards_on_approve_and_falls_back_on_second_invalid_output() -> None:
    async def _run() -> None:
        # 1. Guards re-run after confirmation approval blocks execution
        events: list[tuple[str, dict[str, Any]]] = []
        executed: list[str] = []
        gate = ConfirmationGate(timeout_s=5.0)
        tracker = RunPidTracker()
        tracker.record(7777, 100.0)

        turn = 0

        async def llm_confirm(messages: Any, tools: Any, **kwargs: Any) -> dict[str, Any]:
            nonlocal turn
            turn += 1
            if turn == 1:
                return {
                    "role": "assistant",
                    "content": "Proposing kill",
                    "tool_calls": [
                        {
                            "id": "c1",
                            "type": "function",
                            "function": {
                                "name": "kill_process",
                                "arguments": json.dumps({"pid": 7777, "reason": "deadlock victim"}),
                            },
                        }
                    ],
                }
            return {"role": "assistant", "content": "Guard prevented kill."}

        async def emit_auto_approve(event_type: str, data: dict[str, Any]) -> None:
            events.append((event_type, data))
            if event_type == "confirm_required":
                gate.resolve(data["action_id"], True)

        async def exec_spy(name: str, args: dict[str, Any]) -> dict[str, Any]:
            executed.append(name)
            return {"ok": True}

        with patch("backend.agent.loop.validate_target_pid", side_effect=PidGuardError("PID reused")):
            res = await run_agent(
                "break deadlock",
                emit=emit_auto_approve,
                gate=gate,
                settings=_make_settings("live"),
                tracker=tracker,
                protected_pids={1},
                llm_caller=llm_confirm,
                tool_executor=exec_spy,
            )
        assert executed == []
        assert any(
            ev == "observation" and not payload.get("ok") and "PID reused" in json.dumps(payload)
            for ev, payload in events
        )
        assert res["mode"] == "live"

        # 2. Second invalid tool output triggers offline fallback without returning to Gemini
        bad_calls = 0
        fallback_events: list[tuple[str, dict[str, Any]]] = []
        fallback_tools: list[str] = []

        async def llm_bad_args(messages: Any, tools: Any, **kwargs: Any) -> dict[str, Any]:
            nonlocal bad_calls
            bad_calls += 1
            return {
                "role": "assistant",
                "content": None,
                "tool_calls": [
                    {
                        "id": f"bad_{bad_calls}",
                        "type": "function",
                        "function": {
                            "name": "analyze_memory",
                            "arguments": '{"extra_bad_field": 1}',
                        },
                    }
                ],
            }

        async def emit_fb(event_type: str, data: dict[str, Any]) -> None:
            fallback_events.append((event_type, data))

        async def exec_fb(name: str, args: dict[str, Any]) -> dict[str, Any]:
            fallback_tools.append(name)
            return {"count": 1, "contentions": []}

        fb_res = await run_agent(
            "process waiting on lock",
            emit=emit_fb,
            gate=ConfirmationGate(),
            settings=_make_settings("live"),
            protected_pids={1},
            llm_caller=llm_bad_args,
            tool_executor=exec_fb,
        )
        assert bad_calls == 2
        assert fallback_tools == ["inspect_locks"]
        assert fb_res["mode"] == "offline"
        assert fallback_events[-1][0] == "final"
        assert fallback_events[-1][1]["mode"] == "offline"

    asyncio.run(_run())


def test_offline_fallback_priority_order_and_memory_kill_gating() -> None:
    # Exact keyword priority order: deadlock > lock > cpu > memory
    assert classify_goal("deadlock waiting on slow cpu memory") == "deadlock"
    assert classify_goal("system is frozen and blocked") == "deadlock"
    assert classify_goal("stuck process with high ram") == "deadlock"

    assert classify_goal("waiting on blocked lock with slow cpu") == "lock"
    assert classify_goal("process blocked on ram") == "lock"

    assert classify_goal("cpu is slow due to high memory") == "cpu"
    assert classify_goal("starved scheduling and page faults") == "cpu"

    assert classify_goal("high memory usage") == "memory"
    assert classify_goal("ram swap page thrashing") == "memory"
    assert classify_goal("hello world") is None

    assert goal_requests_kill("high memory usage") is False
    assert goal_requests_kill("high memory, kill top process") is True

    async def _run() -> None:
        # Memory goal WITHOUT 'kill' runs analyze_memory only
        events_no_kill: list[tuple[str, dict[str, Any]]] = []
        calls_no_kill: list[tuple[str, dict[str, Any]]] = []

        async def exec_mem(name: str, args: dict[str, Any]) -> dict[str, Any]:
            calls_no_kill.append((name, args))
            return {
                "level": "WARNING",
                "available_pct": 18.0,
                "top_rss": [{"pid": 9001, "name": "memhog", "rss_mb": 512.0}],
            }

        async def emit_no_kill(event_type: str, data: dict[str, Any]) -> None:
            events_no_kill.append((event_type, data))

        res_no_kill = await run_offline_fallback(
            "high memory usage and swap",
            reason="mock",
            emit=emit_no_kill,
            gate=ConfirmationGate(),
            tracker=RunPidTracker(),
            tool_executor=exec_mem,
        )
        assert [c[0] for c in calls_no_kill] == ["analyze_memory"]
        assert not any(ev == "confirm_required" for ev, _ in events_no_kill)
        assert res_no_kill["mode"] == "offline"

        # Memory goal WITH 'kill' proposes kill_process via gate
        events_kill: list[tuple[str, dict[str, Any]]] = []
        calls_kill: list[tuple[str, dict[str, Any]]] = []
        gate_kill = ConfirmationGate(timeout_s=5.0)
        tracker_kill = RunPidTracker()
        tracker_kill.record(9001, 100.0)

        async def exec_mem_kill(name: str, args: dict[str, Any]) -> dict[str, Any]:
            calls_kill.append((name, args))
            if name == "analyze_memory":
                return {
                    "level": "CRITICAL",
                    "available_pct": 5.0,
                    "top_rss": [{"pid": 9001, "name": "memhog", "rss_mb": 900.0}],
                }
            return {"pid": 9001, "signal_sent": "SIGTERM", "exit_status": 0}

        async def emit_kill(event_type: str, data: dict[str, Any]) -> None:
            events_kill.append((event_type, data))
            if event_type == "confirm_required":
                gate_kill.resolve(data["action_id"], True)

        with patch("backend.agent.fallback.validate_target_pid"):
            res_kill = await run_offline_fallback(
                "memory critical, kill the hog",
                reason="mock",
                emit=emit_kill,
                gate=gate_kill,
                tracker=tracker_kill,
                tool_executor=exec_mem_kill,
            )
        assert [c[0] for c in calls_kill] == ["analyze_memory", "kill_process"]
        assert any(ev == "confirm_required" and payload["pid"] == 9001 for ev, payload in events_kill)
        assert res_kill["mode"] == "offline"

        # Deadlock fallback reuses cached check_deadlock and skips denied victim kill
        gate_dl = ConfirmationGate(timeout_s=5.0)
        gate_dl.block("kill_process", 3001)
        dl_calls: list[str] = []
        dl_events: list[tuple[str, dict[str, Any]]] = []

        async def exec_dl(name: str, args: dict[str, Any]) -> dict[str, Any]:
            dl_calls.append(name)
            return {"ok": True}

        async def emit_dl(event_type: str, data: dict[str, Any]) -> None:
            dl_events.append((event_type, data))

        await run_offline_fallback(
            "deadlock detected",
            reason="llm timeout",
            emit=emit_dl,
            gate=gate_dl,
            tracker=RunPidTracker(),
            executed_actions={("check_deadlock", None)},
            cached_results={
                "check_deadlock": {
                    "has_cycle": True,
                    "victim_pid": 3001,
                    "candidates": [{"pid": 3001, "name": "p1"}],
                }
            },
            tool_executor=exec_dl,
        )
        assert dl_calls == []
        assert not any(ev == "confirm_required" for ev, _ in dl_events)

        # CPU fallback calls analyze_scheduling then renice_process
        cpu_calls: list[tuple[str, dict[str, Any]]] = []

        async def exec_cpu(name: str, args: dict[str, Any]) -> dict[str, Any]:
            cpu_calls.append((name, args))
            if name == "analyze_scheduling":
                return {
                    "count": 1,
                    "pairs": [
                        {
                            "core": 0,
                            "hog_pid": 1111,
                            "starved_pid": 2222,
                            "suggested_nice": 5,
                        }
                    ],
                }
            return {"pid": 1111, "old_nice": 5, "new_nice": 5}

        await run_offline_fallback(
            "cpu starvation slow",
            reason="mock",
            emit=emit_no_kill,
            gate=ConfirmationGate(),
            tracker=RunPidTracker(),
            tool_executor=exec_cpu,
        )
        assert cpu_calls == [
            ("analyze_scheduling", {"sample_s": 2.0}),
            ("renice_process", {"pid": 1111, "nice": 5}),
        ]

    asyncio.run(_run())
