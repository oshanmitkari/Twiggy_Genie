"""Settings loaded from environment / .env (never commit real secrets)."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = REPO_ROOT / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(REPO_ROOT / ".env"), extra="ignore")

    jwt_secret: str = "dev-only-insecure-secret-change-me"
    jwt_expire_minutes: int = 60 * 24
    database_url: str = f"sqlite:///{(REPO_ROOT / 'backend' / 'twiggy.db').as_posix()}"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.5-flash"
    sim_speed: float = 1.0


settings = Settings()
