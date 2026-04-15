"""Typed env loader via pydantic-settings."""

from typing import Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    port: int = 3005
    grpc_port: int = 50055
    # Async URL (asyncpg) used by the application's hot path. Compose
    # passes ``postgresql+asyncpg://nucleus_services:...@postgres:5432/...``
    # so the running container is RLS-bound under nucleus_services.
    database_url: str = Field(..., alias="DATABASE_URL")
    # Sync owner URL used only by tests (rebuilds owner_session_scope
    # against a separate engine because nucleus_services has no SET ROLE
    # rights to nucleus_owner). Optional in prod; only the test conftest
    # consumes it.
    database_url_admin: Optional[str] = Field(default=None, alias="DATABASE_URL_ADMIN")

    auth_gateway_jwks_url: str = Field(..., alias="AUTH_GATEWAY_JWKS_URL")
    # JWT validation knobs — both already exist in .env.example. The
    # staff JWT verifier in app/lib/auth/jwt.py validates iss + aud
    # against these.
    jwt_issuer: str = Field(..., alias="JWT_ISSUER")
    jwt_audience: str = Field(..., alias="JWT_AUDIENCE")

    fulfillment_core_grpc_url: str = Field(..., alias="FULFILLMENT_CORE_GRPC_URL")
    cors_origin: str = Field(default="http://localhost:5173", alias="CORS_ORIGIN")


settings = Settings()  # type: ignore[call-arg]
