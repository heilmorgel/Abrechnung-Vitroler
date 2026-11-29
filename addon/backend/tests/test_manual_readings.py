"""Verbrauch allocation from manual boundary readings, without Home Assistant history."""

from datetime import date

import pytest

from backend.app.calc.engine import allocate
from backend.app.ha_client import MockHaClient
from backend.app.models import (
    AppSettings,
    EntityMapping,
    ManualReadingInput,
    Method,
    MissingReadingError,
    Scope,
    ScopeSettings,
)


@pytest.mark.asyncio
async def test_allocate_strom_with_manual_readings_without_history():
    app_settings = AppSettings(
        scopes={"strom": ScopeSettings(method=Method.VERBRAUCH)},
        entities=EntityMapping(
            strom_eg="sensor.strom_eg",
            strom_1og="sensor.strom_1og",
            strom_2og="sensor.strom_2og",
        ),
    )
    result = await allocate(
        scope=Scope.STROM,
        amount=100,
        period_start=date(2024, 1, 1),
        period_end=date(2024, 3, 31),
        app_settings=app_settings,
        ha=MockHaClient({}),
        manual_readings={
            "strom_eg_start": ManualReadingInput(value=0),
            "strom_eg_end": ManualReadingInput(value=10),
            "strom_1og_start": ManualReadingInput(value=0),
            "strom_1og_end": ManualReadingInput(value=30, interpolated=True),
            "strom_2og_start": ManualReadingInput(value=0),
            "strom_2og_end": ManualReadingInput(value=60),
        },
    )
    assert result.method == Method.VERBRAUCH
    assert result.amounts == {"EG": 10.0, "1OG": 30.0, "2OG": 60.0}
    assert result.interpolated is True
    end = next(reading for reading in result.readings if reading.role == "strom_1og_end")
    assert end.value == 30
    assert end.interpolated is True


@pytest.mark.asyncio
async def test_unassigned_entity_raises_missing_readings():
    app_settings = AppSettings(
        scopes={"strom": ScopeSettings(method=Method.VERBRAUCH)},
        entities=EntityMapping(
            strom_eg="sensor.strom_eg",
            strom_1og="",
            strom_2og="sensor.strom_2og",
        ),
    )
    with pytest.raises(MissingReadingError) as exc:
        await allocate(
            scope=Scope.STROM,
            amount=100,
            period_start=date(2024, 1, 1),
            period_end=date(2024, 3, 31),
            app_settings=app_settings,
            ha=MockHaClient({}),
            manual_readings={
                "strom_eg_start": ManualReadingInput(value=0),
                "strom_eg_end": ManualReadingInput(value=10),
                "strom_2og_start": ManualReadingInput(value=0),
                "strom_2og_end": ManualReadingInput(value=60),
            },
        )
    assert "strom_1og_start@2024-01-01" in exc.value.missing
    assert "strom_1og_end@2024-03-31" in exc.value.missing


@pytest.mark.asyncio
async def test_allocate_strom_with_unassigned_entity_and_manual_readings():
    app_settings = AppSettings(
        scopes={"strom": ScopeSettings(method=Method.VERBRAUCH)},
        entities=EntityMapping(
            strom_eg="",
            strom_1og="",
            strom_2og="",
        ),
    )
    result = await allocate(
        scope=Scope.STROM,
        amount=100,
        period_start=date(2024, 1, 1),
        period_end=date(2024, 3, 31),
        app_settings=app_settings,
        ha=MockHaClient({}),
        manual_readings={
            "strom_eg_start": ManualReadingInput(value=0),
            "strom_eg_end": ManualReadingInput(value=10),
            "strom_1og_start": ManualReadingInput(value=0),
            "strom_1og_end": ManualReadingInput(value=30),
            "strom_2og_start": ManualReadingInput(value=0),
            "strom_2og_end": ManualReadingInput(value=60),
        },
    )
    assert result.amounts == {"EG": 10.0, "1OG": 30.0, "2OG": 60.0}
    assert all(r.entity_id == "manual" for r in result.readings)
