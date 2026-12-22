"""Settings loaded from environment / .env (never commit real secrets)."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = REPO_ROOT / "data"
DEV_JWT_SECRET = "dev-only-insecure-secret-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(REPO_ROOT / ".env"), extra="ignore")

    jwt_secret: str = DEV_JWT_SECRET
    jwt_expire_minutes: int = 60 * 24
    database_url: str = f"sqlite:///{(REPO_ROOT / 'backend' / 'twiggy.db').as_posix()}"
    llm_provider: str = "gemini"  # gemini | openai (any OpenAI-compatible API: Groq, OpenRouter, ...)
    llm_api_key: str = ""
    llm_model: str = "gemini-3.5-flash-lite"
    # Tried in order when the primary model is overloaded (429/5xx) before any output
    llm_fallback_models: str = "gemini-3.5-flash"
    llm_base_url: str = "https://api.groq.com/openai/v1"  # only for llm_provider=openai
    # USD per 1M tokens, for the cost column in evals (0 = free tier)
    llm_price_in_per_mtok: float = 0.0
    llm_price_out_per_mtok: float = 0.0
    # Where the Genie agent reaches the MCP server (itself by default)
    mcp_url: str = ""
    port: int = 8000
    sim_speed: float = 1.0

    @property
    def agent_mcp_url(self) -> str:
        return self.mcp_url or f"http://127.0.0.1:{self.port}/mcp"


settings = Settings()
