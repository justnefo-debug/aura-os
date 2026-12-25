"""Central PID safety guards and subprocess environment sanitization."""

from __future__ import annotations

import os
from collections.abc import Collection

import psutil

PROTECTED_PROCESS_NAMES: frozenset[str] = frozenset(
    {
        "gnome-shell",
        "gnome-session-binary",
        "xfwm4",
        "xfce4-session",
        "xfdesktop",
        "lightdm",
        "Xorg",
        "systemd",
        "dbus-daemon",
        "pipewire",
    }
)

_SENSITIVE_ENV_VARS: tuple[str, ...] = ("AURA_LLM_KEY", "AURA_TOKEN")
_CREATE_TIME_TOLERANCE_S = 0.01


class PidGuardError(PermissionError):
    """Raised when a PID fails safety validation before kill or renice."""


class RunPidTracker:
    """Tracks {pid: create_time} strictly for PIDs returned by analyzers in a run."""

    def __init__(self) -> None:
        self._seen: dict[int, float] = {}

    def record(self, pid: int, create_time: float) -> None:
        """Record an analyzer-observed PID and its creation timestamp."""
        if pid > 1:
            self._seen[pid] = float(create_time)

    def record_pid(self, pid: int) -> bool:
        """Look up and record live create_time for pid. Returns True if recorded."""
        if pid <= 1:
            return False
        try:
            create_time = psutil.Process(pid).create_time()
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            return False
        self._seen[pid] = float(create_time)
        return True

    def get_create_time(self, pid: int) -> float | None:
        """Return the recorded create_time for pid, or None if unseen."""
        return self._seen.get(pid)

    def contains(self, pid: int) -> bool:
        """Return True if pid was recorded in this run."""
        return pid in self._seen

    def snapshot(self) -> dict[int, float]:
        """Return a shallow copy of tracked PIDs and create_times."""
        return dict(self._seen)

    def clear(self) -> None:
        """Clear all recorded PIDs."""
        self._seen.clear()


def collect_protected_pids(
    electron_pid: int | None = None,
    fastapi_pid: int | None = None,
) -> set[int]:
    """Collect PIDs that must never be targeted by kill or renice."""
    protected: set[int] = {1, os.getpid()}
    if fastapi_pid is not None and fastapi_pid > 0:
        protected.add(fastapi_pid)

    if electron_pid is not None and electron_pid > 1:
        protected.add(electron_pid)
        try:
            electron_proc = psutil.Process(electron_pid)
            for parent in electron_proc.parents():
                protected.add(parent.pid)
            for child in electron_proc.children(recursive=True):
                protected.add(child.pid)
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            pass

    for proc in psutil.process_iter(["pid", "name"]):
        try:
            name = proc.info.get("name") or ""
            pid = proc.info.get("pid")
            if pid is not None and name in PROTECTED_PROCESS_NAMES:
                protected.add(int(pid))
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue

    return protected


def validate_target_pid(
    pid: int,
    tracker: RunPidTracker,
    protected_pids: Collection[int],
    current_uid: int | None = None,
) -> psutil.Process:
    """Validate that pid is safe to kill or renice and return its Process handle."""
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 1:
        raise PidGuardError(f"Refusing target PID {pid}: PID must be an integer > 1")

    if pid in protected_pids:
        raise PidGuardError(f"Refusing target PID {pid}: PID is protected")

    recorded_create_time = tracker.get_create_time(pid)
    if recorded_create_time is None:
        raise PidGuardError(
            f"Refusing target PID {pid}: PID was not returned by an analyzer in this run"
        )

    try:
        proc = psutil.Process(pid)
        proc_name = proc.name()
        live_create_time = proc.create_time()
    except psutil.NoSuchProcess as exc:
        raise PidGuardError(f"Refusing target PID {pid}: process no longer exists") from exc
    except (psutil.AccessDenied, psutil.ZombieProcess) as exc:
        raise PidGuardError(f"Refusing target PID {pid}: cannot inspect process ({exc})") from exc

    if proc_name in PROTECTED_PROCESS_NAMES:
        raise PidGuardError(
            f"Refusing target PID {pid}: process '{proc_name}' is a protected session process"
        )

    if abs(live_create_time - recorded_create_time) > _CREATE_TIME_TOLERANCE_S:
        raise PidGuardError(
            f"Refusing target PID {pid}: create_time mismatch (possible PID reuse)"
        )

    if current_uid is None:
        getuid = getattr(os, "getuid", None)
        if getuid is None:
            raise PidGuardError(
                f"Refusing target PID {pid}: cannot determine current UID on this platform"
            )
        current_uid = int(getuid())

    uids_fn = getattr(proc, "uids", None)
    if uids_fn is None:
        raise PidGuardError(
            f"Refusing target PID {pid}: process owner UID check unavailable on this platform"
        )
    try:
        real_uid = int(uids_fn().real)
    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess) as exc:
        raise PidGuardError(
            f"Refusing target PID {pid}: cannot verify process owner ({exc})"
        ) from exc

    if real_uid != current_uid:
        raise PidGuardError(
            f"Refusing target PID {pid}: owned by uid {real_uid}, expected uid {current_uid}"
        )

    return proc


def safe_subprocess_env() -> dict[str, str]:
    """Return a copy of os.environ with secret keys removed."""
    env = dict(os.environ)
    for key in _SENSITIVE_ENV_VARS:
        env.pop(key, None)
    return env
