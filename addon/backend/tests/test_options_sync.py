"""Add-on options sync into AppSettings."""

from pathlib import Path

import pytest

from backend.app.config import settings
from backend.app.models import AppSettings, EntityMapping, Method
from backend.app.options_sync import apply_options_to_settings, sync_addon_options


def test_apply_options_preserves_entities():
    current = AppSettings(
        entities=EntityMapping(strom_eg="sensor.strom_eg"),
        ww_1og_residual=False,
    )
    data = {
        "fernwaerme": {
            "method": "verbrauch",
            "pct_eg": 50,
            "pct_1og": 25,
            "pct_2og": 25,
        },
        "wasser_abwasser": {
            "method": "fix_prozent",
            "pct_eg": 50,
            "pct_1og": 25,
            "pct_2og": 25,
        },
        "strom": {
            "method": "fix_prozent",
            "pct_eg": 40,
            "pct_1og": 30,
            "pct_2og": 30,
        },
        "ww_1og_residual": True,
    }
    updated = apply_options_to_settings(current, data)
    assert updated.entities.strom_eg == "sensor.strom_eg"
    assert updated.ww_1og_residual is True
    assert updated.scopes["strom"].method == Method.FIX_PROZENT
    assert updated.scopes["strom"].percent.EG == 40


def test_apply_options_rejects_bad_percent_sum():
    current = AppSettings()
    data = {
        "fernwaerme": {
            "method": "fix_prozent",
            "pct_eg": 10,
            "pct_1og": 10,
            "pct_2og": 10,
        },
        "wasser_abwasser": {
            "method": "fix_prozent",
            "pct_eg": 50,
            "pct_1og": 25,
            "pct_2og": 25,
        },
        "strom": {
            "method": "fix_prozent",
            "pct_eg": 50,
            "pct_1og": 25,
            "pct_2og": 25,
        },
        "ww_1og_residual": True,
    }
    with pytest.raises(ValueError, match="100"):
        apply_options_to_settings(current, data)


@pytest.mark.asyncio
async def test_sync_reads_options_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    monkeypatch.setattr(settings, "options_path", tmp_path / "options.json")
    (tmp_path / "options.json").write_text(
        """
        {
          "fernwaerme": {"method": "verbrauch", "pct_eg": 50, "pct_1og": 25, "pct_2og": 25},
          "wasser_abwasser": {"method": "fix_prozent", "pct_eg": 50, "pct_1og": 25, "pct_2og": 25},
          "strom": {"method": "fix_prozent", "pct_eg": 40, "pct_1og": 30, "pct_2og": 30},
          "ww_1og_residual": false
        }
        """,
        encoding="utf-8",
    )

    from backend.app import db

    await db.init_db()
    before = await db.get_settings()
    before.entities.strom_eg = "sensor.keep"
    await db.save_settings(before)

    updated = await sync_addon_options()
    assert updated is not None
    assert updated.entities.strom_eg == "sensor.keep"
    assert updated.ww_1og_residual is False
    assert updated.scopes["strom"].percent.as_unit_dict() == {
        "EG": 40.0,
        "1OG": 30.0,
        "2OG": 30.0,
    }
