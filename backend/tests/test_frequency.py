"""點檢頻率（v2.26，spec §31）：範本下拉選項都讀得懂；每日一次只算當天第一班（使用者選 A）。"""

from __future__ import annotations

import datetime as dt
from types import SimpleNamespace

import pytest

from app.importer.excel import read_interval_hours
from app.services.check_monitor import monitor_rows
from app.services.check_trend import check_trend
from app.services.frequency import FREQUENCY_OPTIONS, frequency_kind
from app.services.site_settings import default_settings, parse_shifts

SITE = dt.timezone(dt.timedelta(hours=8))


@pytest.fixture(autouse=True)
def _no_trial_or_off_days(monkeypatch):
    monkeypatch.setattr("app.services.site_settings.CHECK_MISSED_FROM", dt.date(2026, 1, 1))
    monkeypatch.setattr("app.services.site_settings.CHECK_OFF_WEEKDAYS", frozenset())


def _site(day: int, hour: int) -> dt.datetime:
    return dt.datetime(2026, 10, day, hour, tzinfo=SITE)


def _item(code: str | None, frequency: str):
    return SimpleNamespace(
        id=1,
        station="站",
        attribute1="OP",
        equipment_code=code,
        kpov_no="K1",
        kpov_name="KPOV",
        level_source="Level 3",
        check_content=f"點檢{frequency}",
        kpiv_control_level=None,
        frequency=frequency,
        interval_hours=read_interval_hours(frequency) or 2,
    )


def _rec(item, at: dt.datetime, status: str = "ok"):
    return SimpleNamespace(
        equipment_code=item.equipment_code,
        kpov_no="K1",
        check_content=item.check_content,
        inspected_at=at,
        status=status,
    )


def test_dropdown_options_are_all_readable():
    kinds = {option: frequency_kind(option) for option in FREQUENCY_OPTIONS}
    assert kinds == {
        "每班一次": ("shift", None),
        "每 1 小時": ("hours", 1.0),
        "每 2 小時": ("hours", 2.0),
        "每 4 小時": ("hours", 4.0),
        "每日一次": ("daily", None),
    }
    # 舊檔案的自由文字照舊
    assert frequency_kind("開線/班、巡檢: 2h/次") == ("hours", 2.0)
    assert frequency_kind("開線/班") == ("shift", None)
    assert frequency_kind("每天一次")[0] == "daily" and frequency_kind("1次/日")[0] == "daily"
    assert frequency_kind("依需求") == (None, None)
    assert read_interval_hours("每日一次") == 24.0 and read_interval_hours("依需求") is None


def test_daily_only_due_in_first_shift_of_day():
    daily, per_shift, hourly = (
        _item(None, "每日一次"),
        _item(None, "每班一次"),
        _item(None, "每 2 小時"),
    )
    items = [daily, per_shift, hourly]

    day = {
        r["frequency"]: r for r in monitor_rows(None, items, now=_site(20, 9))
    }  # 日班（當天第一班）
    assert day["每日一次"]["dueThisShift"] and len(day["每日一次"]["slots"]) == 1
    assert len(day["每班一次"]["slots"]) == 1 and len(day["每 2 小時"]["slots"]) == 5

    night = {
        r["frequency"]: r for r in monitor_rows(None, items, now=_site(20, 21))
    }  # 夜班：每日一次免點
    assert night["每日一次"]["dueThisShift"] is False
    assert night["每日一次"]["slots"] == [] and night["每日一次"]["progress"] == 100
    assert len(night["每班一次"]["slots"]) == 1

    # 三班制：第一班是 06:00 的早班；中班、晚班不檢查每日一次
    settings = default_settings()
    settings.shift_versions = [
        (
            dt.date(2026, 1, 1),
            parse_shifts(
                [
                    {"name": "早班", "start": "06:00", "hours": 8},
                    {"name": "中班", "start": "14:00", "hours": 8},
                    {"name": "晚班", "start": "22:00", "hours": 8},
                ]
            ),
        )
    ]
    early = monitor_rows(None, [daily], now=_site(20, 7), settings=settings)[0]
    middle = monitor_rows(None, [daily], now=_site(20, 15), settings=settings)[0]
    assert early["dueThisShift"] and len(early["slots"]) == 1 and not middle["dueThisShift"]


def test_daily_missed_counts_only_first_shift():
    daily, other = _item("D", "每日一次"), _item("S", "每班一次")
    # 10/25 日班有點；10/26 只在夜班點 —— 日班沒點算漏 1 格，夜班的點檢不補算
    # （另一項每班點檢讓 10/26 日班有紀錄：整班沒有任何紀錄視為沒開線，不算漏點檢）
    records = [_rec(daily, _site(25, 9)), _rec(daily, _site(26, 21)), _rec(other, _site(26, 9))]
    out = check_trend([daily], records, days=3, now=_site(27, 7))
    rows = {r["date"]: r for r in out["series"]}
    assert (rows["2026-10-25"]["expected"], rows["2026-10-25"]["missed"]) == (1, 0)
    assert (rows["2026-10-26"]["expected"], rows["2026-10-26"]["missed"]) == (1, 1)
