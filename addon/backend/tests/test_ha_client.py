from datetime import date, datetime, timezone
from typing import Any

import pytest

from backend.app.ha_client import MockHaClient
from backend.app.models import MissingReadingError


class StatefulMockHa(MockHaClient):
    def __init__(self, states: list[dict[str, Any]]):
        super().__init__({})
        self._states = states

    async def list_states(self) -> list[dict[str, Any]]:
        return self._states


@pytest.mark.asyncio
async def test_search_entities_filters_domains_and_query():
    ha = StatefulMockHa(
        [
            {
                "entity_id": "sensor.wmz_eg",
                "attributes": {"friendly_name": "WMZ EG"},
            },
            {
                "entity_id": "light.kitchen",
                "attributes": {"friendly_name": "Kitchen"},
            },
            {
                "entity_id": "input_number.ww_eg",
                "attributes": {"friendly_name": "WW EG"},
            },
        ]
    )
    found = await ha.search_entities(q="ww")
    assert [row["entity_id"] for row in found] == ["input_number.ww_eg"]
    found = await ha.search_entities(q="wmz")
    assert found[0]["name"] == "WMZ EG"


@pytest.mark.asyncio
async def test_delta_from_history():
    series = {
        "sensor.wmz_eg": [
            (datetime(2024, 1, 1, tzinfo=timezone.utc), 100.0),
            (datetime(2024, 2, 1, tzinfo=timezone.utc), 150.0),
        ]
    }
    ha = MockHaClient(series)
    points, interp = await ha.get_deltas(
        {"wmz_eg": "sensor.wmz_eg"},
        datetime(2024, 1, 1).date(),
        datetime(2024, 2, 1).date(),
        allow_interpolation=False,
    )
    assert points["wmz_eg"].delta == 50.0
    assert interp is False


@pytest.mark.asyncio
async def test_missing_asks_for_interpolation():
    ha = MockHaClient({"sensor.x": []})
    with pytest.raises(MissingReadingError) as exc:
        await ha.get_deltas(
            {"wmz_eg": "sensor.x"},
            datetime(2024, 1, 1).date(),
            datetime(2024, 2, 1).date(),
            allow_interpolation=False,
        )
    assert "Interpolation" in exc.value.message
    assert exc.value.missing == ["wmz_eg_start@2024-01-01", "wmz_eg_end@2024-02-01"]


@pytest.mark.asyncio
async def test_interpolation_when_gap_outside_default_lookback():
    """Reading before target is older than 90d lookback; wider 365d window interpolates."""
    series = {
        "sensor.wmz_eg": [
            # Outside 90d lookback from 2020-02-01, but inside 365d wider window
            (datetime(2019, 6, 1, tzinfo=timezone.utc), 0.0),
            (datetime(2020, 3, 1, tzinfo=timezone.utc), 100.0),
        ]
    }
    ha = MockHaClient(series)
    reading = await ha.state_at(
        "sensor.wmz_eg",
        datetime(2020, 2, 1, tzinfo=timezone.utc),
        allow_interpolation=True,
        role="wmz_eg",
    )
    assert reading.interpolated is True
    assert 0 < reading.value < 100


@pytest.mark.asyncio
async def test_override_delta_without_history():
    ha = MockHaClient({})
    points, interp = await ha.get_deltas(
        {"wmz_eg": "sensor.wmz_eg"},
        date(2024, 1, 1),
        date(2024, 2, 1),
        overrides={
            "wmz_eg_start": (100.0, False),
            "wmz_eg_end": (180.0, True),
        },
    )
    assert points["wmz_eg"].delta == 80.0
    assert interp is True
    assert points["wmz_eg"].start.value == 100.0
    assert points["wmz_eg"].start.interpolated is False
    assert points["wmz_eg"].end.interpolated is True
    assert points["wmz_eg"].start.at == datetime(2024, 1, 1, tzinfo=timezone.utc)


@pytest.mark.asyncio
async def test_empty_entity_asks_for_manual_readings():
    ha = MockHaClient({})
    with pytest.raises(MissingReadingError) as exc:
        await ha.get_deltas(
            {"strom_eg": ""},
            date(2024, 1, 1),
            date(2024, 2, 1),
        )
    assert exc.value.missing == ["strom_eg_start@2024-01-01", "strom_eg_end@2024-02-01"]


@pytest.mark.asyncio
async def test_empty_entity_with_overrides():
    ha = MockHaClient({})
    points, interp = await ha.get_deltas(
        {"strom_eg": ""},
        date(2024, 1, 1),
        date(2024, 2, 1),
        overrides={
            "strom_eg_start": (0.0, False),
            "strom_eg_end": (25.0, False),
        },
    )
    assert points["strom_eg"].delta == 25.0
    assert points["strom_eg"].start.entity_id == "manual"
    assert interp is False


@pytest.mark.asyncio
async def test_suggest_returns_partial_results():
    series = {
        "sensor.wmz_eg": [
            (datetime(2019, 6, 1, tzinfo=timezone.utc), 0.0),
            (datetime(2020, 3, 1, tzinfo=timezone.utc), 100.0),
        ]
    }
    ha = MockHaClient(series)
    suggestions = await ha.suggest_boundaries(
        {"wmz_eg": "sensor.wmz_eg", "wmz_1og": "sensor.missing"},
        date(2020, 2, 1),
        date(2020, 2, 28),
        ["wmz_eg_start", "wmz_1og_end"],
    )
    by_key = {item.key: item for item in suggestions}
    assert by_key["wmz_eg_start"].interpolated is True
    assert by_key["wmz_eg_start"].value is not None
    assert 0 < by_key["wmz_eg_start"].value < 100
    assert by_key["wmz_1og_end"].value is None
    assert by_key["wmz_1og_end"].interpolated is False
