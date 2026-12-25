"""Runtime configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LLM_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
DEFAULT_LLM_MODEL = "gemini-3.5-flash-lite"
DEFAULT_MODE = "live"
DEFAULT_BANKER_PATH = REPO_ROOT / "demo_scripts" / "banker_state.json"


@dataclass(frozen=True)
class Settings:
    """Application settings resolved from environment variables."""

    aura_token: str
    llm_base_url: str
    llm_model: str
    llm_key: str
    mode: str
    banker_path: Path


def load_settings() -> Settings:
    """Load current settings from os.environ."""
    banker_env = os.environ.get("AURA_BANKER_PATH", "").strip()
    banker_path = Path(banker_env) if banker_env else DEFAULT_BANKER_PATH

    return Settings(
        aura_token=os.environ.get("AURA_TOKEN", ""),
        llm_base_url=os.environ.get("AURA_LLM_BASE_URL", DEFAULT_LLM_BASE_URL).strip(),
        llm_model=os.environ.get("AURA_LLM_MODEL", DEFAULT_LLM_MODEL).strip(),
        llm_key=os.environ.get("AURA_LLM_KEY", ""),
        mode=os.environ.get("AURA_MODE", DEFAULT_MODE).strip().lower() or DEFAULT_MODE,
        banker_path=banker_path,
    )
