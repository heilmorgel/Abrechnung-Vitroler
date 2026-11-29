"""Smoke test: options sync + entity PUT + fixed-percent invoice roundtrip."""
import json
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from backend.app.config import settings


@pytest.mark.asyncio
async def test_health_and_fixed_invoice(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    monkeypatch.setattr(settings, "allow_all_hosts", True)
    monkeypatch.setattr(settings, "static_dir", tmp_path / "missing-static")
    monkeypatch.setattr(settings, "options_path", tmp_path / "options.json")

    (tmp_path / "options.json").write_text(
        json.dumps(
            {
                "fernwaerme": {
                    "method": "fix_prozent",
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
        ),
        encoding="utf-8",
    )

    from backend.app import db
    from backend.app.main import app
    from backend.app.options_sync import sync_addon_options

    await db.init_db()
    await sync_addon_options()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        r = await client.put(
            "/api/settings",
            json={"entities": {"strom_eg": "sensor.strom_eg"}},
        )
        assert r.status_code == 200, r.text
        saved = r.json()
        assert saved["entities"]["strom_eg"] == "sensor.strom_eg"
        assert saved["scopes"]["strom"]["percent"]["EG"] == 40

        # Extra fields are ignored; scopes / WW residual stay from add-on options.
        r = await client.put(
            "/api/settings",
            json={
                "scopes": {
                    "strom": {
                        "method": "verbrauch",
                        "percent": {"EG": 10, "1OG": 10, "2OG": 80},
                    }
                },
                "entities": {"strom_eg": "sensor.strom_eg"},
                "ww_1og_residual": False,
            },
        )
        assert r.status_code == 200, r.text
        after = r.json()
        assert after["ww_1og_residual"] is True
        assert after["scopes"]["strom"]["percent"]["EG"] == 40
        assert after["entities"]["strom_eg"] == "sensor.strom_eg"

        r = await client.post(
            "/api/invoices/json",
            json={
                "scope": "strom",
                "invoice_date": "2024-06-01",
                "period_start": "2024-01-01",
                "period_end": "2024-03-31",
                "amount": 100,
                "number": "S-1",
            },
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["allocation"]["amounts"]["EG"] == 40.0
        assert data["allocation"]["amounts"]["1OG"] == 30.0
        assert data["allocation"]["amounts"]["2OG"] == 30.0

        r = await client.get("/api/summary")
        assert r.status_code == 200
        assert r.json()["count"] == 1


@pytest.mark.asyncio
async def test_preview_prompts_manual_when_entity_unassigned(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    monkeypatch.setattr(settings, "allow_all_hosts", True)
    monkeypatch.setattr(settings, "static_dir", tmp_path / "missing-static")
    monkeypatch.setattr(settings, "options_path", tmp_path / "options.json")
    (tmp_path / "options.json").write_text(
        json.dumps(
            {
                "strom": {
                    "method": "verbrauch",
                    "pct_eg": 40,
                    "pct_1og": 30,
                    "pct_2og": 30,
                },
                "fernwaerme": {"method": "fix_prozent", "pct_eg": 50, "pct_1og": 25, "pct_2og": 25},
                "wasser_abwasser": {
                    "method": "fix_prozent",
                    "pct_eg": 50,
                    "pct_1og": 25,
                    "pct_2og": 25,
                },
                "ww_1og_residual": True,
            }
        ),
        encoding="utf-8",
    )

    from backend.app import db
    from backend.app.ha_client import MockHaClient
    from backend.app.main import app
    from backend.app.options_sync import sync_addon_options

    await db.init_db()
    await sync_addon_options()
    monkeypatch.setattr("backend.app.api.ha_client", lambda: MockHaClient({}))

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.post(
            "/api/allocate/preview",
            json={
                "scope": "strom",
                "period_start": "2024-01-01",
                "period_end": "2024-03-31",
                "amount": 100,
            },
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["error"] == "missing_readings"
        assert "strom_eg_start@2024-01-01" in body["missing"]
        assert "strom_1og_end@2024-03-31" in body["missing"]

        r = await client.post(
            "/api/allocate/preview",
            json={
                "scope": "strom",
                "period_start": "2024-01-01",
                "period_end": "2024-03-31",
                "amount": 100,
                "manual_readings": {
                    "strom_eg_start": {"value": 0},
                    "strom_eg_end": {"value": 10},
                    "strom_1og_start": {"value": 0},
                    "strom_1og_end": {"value": 30},
                    "strom_2og_start": {"value": 0},
                    "strom_2og_end": {"value": 60},
                },
            },
        )
        assert r.status_code == 200, r.text
        alloc = r.json()
        assert alloc["amounts"] == {"EG": 10.0, "1OG": 30.0, "2OG": 60.0}
