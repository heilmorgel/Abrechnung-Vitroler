"""Sync Home Assistant add-on options into AppSettings (scopes + ww residual)."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from .config import settings
from .models import AppSettings, Method, PercentShares, Scope, ScopeSettings

logger = logging.getLogger(__name__)

SCOPE_KEYS = (
    Scope.FERNWAERME.value,
    Scope.WASSER_ABWASSER.value,
    Scope.STROM.value,
)


def resolve_options_path() -> Path:
    if settings.options_path is not None:
        return Path(settings.options_path)
    return settings.data_dir / "options.json"


def _parse_scope_block(name: str, raw: Any) -> ScopeSettings:
    if not isinstance(raw, dict):
        raise ValueError(f"Add-on-Option '{name}' muss ein Objekt sein")
    method = Method(str(raw.get("method", Method.FIX_PROZENT.value)))
    percent = PercentShares.model_validate(
        {
            "EG": float(raw.get("pct_eg", 50)),
            "1OG": float(raw.get("pct_1og", 25)),
            "2OG": float(raw.get("pct_2og", 25)),
        }
    )
    return ScopeSettings(method=method, percent=percent)


def scopes_from_options(data: dict[str, Any]) -> dict[str, ScopeSettings]:
    scopes: dict[str, ScopeSettings] = {}
    for key in SCOPE_KEYS:
        if key not in data:
            raise ValueError(f"Add-on-Option '{key}' fehlt")
        scopes[key] = _parse_scope_block(key, data[key])
    return scopes


def load_options_file(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    with path.open(encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise ValueError(f"Ungültige Options-Datei {path}: Root muss ein Objekt sein")
    return data


def apply_options_to_settings(current: AppSettings, data: dict[str, Any]) -> AppSettings:
    scopes = scopes_from_options(data)
    ww_residual = bool(data.get("ww_1og_residual", True))
    return AppSettings(
        scopes=scopes,
        entities=current.entities,
        ww_1og_residual=ww_residual,
    )


async def sync_addon_options() -> AppSettings | None:
    """Load options.json and merge into SQLite settings. Returns None if no file."""
    from . import db

    path = resolve_options_path()
    try:
        data = load_options_file(path)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        raise RuntimeError(f"Add-on-Optionen konnten nicht geladen werden ({path}): {exc}") from exc

    if data is None:
        logger.info("Keine Add-on-Optionen unter %s — DB-Defaults für Scopes bleiben", path)
        return None

    current = await db.get_settings()
    try:
        updated = apply_options_to_settings(current, data)
    except ValueError as exc:
        raise RuntimeError(f"Ungültige Add-on-Optionen: {exc}") from exc

    await db.save_settings(updated)
    logger.info("Add-on-Optionen aus %s in AppSettings übernommen", path)
    return updated
