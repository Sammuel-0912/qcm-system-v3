"""產線設定（v2.25 第二階段，spec §30）：班別（帶生效日）、點檢起算日、不生產星期、
站別現場名稱與順序，每條線各自設定。
"""

from __future__ import annotations

import datetime as dt

import pytest

from app.services.check_monitor import SITE_TZ, current_shift, shift_of
from app.services.site_settings import default_settings, parse_shifts
from tests.test_rbac import ADMIN, V1026, _import, app_ctx, needs_data  # noqa: F401  (app_ctx 為 fixture)
from tests.test_station_display import WJ2, _minimal_workbook

THREE_SHIFTS = [
    {"name": "早班", "start": "06:00", "hours": 8},
    {"name": "中班", "start": "14:00", "hours": 8},
    {"name": "晚班", "start": "22:00", "hours": 8, "exportName": "大夜"},
]


def _local(y, m, d, h, minute=0) -> dt.datetime:
    return dt.datetime(y, m, d, h, minute, tzinfo=SITE_TZ).astimezone(dt.timezone.utc)


def test_parse_shifts_validation():
    shifts = parse_shifts(THREE_SHIFTS)
    assert [s.start_text for s in shifts] == ["06:00", "14:00", "22:00"]
    assert shifts[2].export_name == "大夜" and shifts[0].export_name == "早班"
    assert parse_shifts(
        [
            {"name": "日班", "start": "7:30", "hours": 12},
            {"name": "夜班", "start": "19:30", "hours": 12},
        ]
    )
    with pytest.raises(ValueError, match="重疊"):
        parse_shifts(
            [
                {"name": "A", "start": "08:00", "hours": 10},
                {"name": "B", "start": "17:00", "hours": 8},
            ]
        )
    with pytest.raises(ValueError, match="重疊"):  # 最後一班跨午夜蓋到隔天第一班
        parse_shifts(
            [
                {"name": "A", "start": "08:00", "hours": 10},
                {"name": "B", "start": "20:00", "hours": 13},
            ]
        )
    with pytest.raises(ValueError, match="HH:MM"):
        parse_shifts([{"name": "A", "start": "25:00", "hours": 8}])
    with pytest.raises(ValueError, match="重複"):
        parse_shifts(
            [
                {"name": "A", "start": "06:00", "hours": 8},
                {"name": "A", "start": "14:00", "hours": 8},
            ]
        )
    with pytest.raises(ValueError):
        parse_shifts([])


def test_shift_versions_apply_from_effective_date():
    settings = default_settings(WJ2)
    settings.shift_versions = [(dt.date(2026, 11, 20), parse_shifts(THREE_SHIFTS))]
    # 生效日前一天：沿用預設班別（日班 08:00、夜班 20:00）；07:00 在空檔，算剛結束的夜班
    before = current_shift(_local(2026, 11, 19, 7), settings)
    assert before["name"] == "夜班" and before["label"].startswith("夜班 20:00")
    # 生效日凌晨 03:00：前一天（舊版）的夜班還沒結束
    assert current_shift(_local(2026, 11, 20, 3), settings)["name"] == "夜班"
    # 生效日 07:00：新版早班
    assert current_shift(_local(2026, 11, 20, 7), settings)["name"] == "早班"
    # 新版晚班跨午夜：11/21 02:00 歸 11/20 的晚班，匯出名稱用「大夜」
    night = shift_of(_local(2026, 11, 21, 2), settings)
    assert night == {"name": "大夜", "date": dt.date(2026, 11, 20)}
    # 舊版日班匯出仍是「白班」
    assert shift_of(_local(2026, 11, 19, 9), settings)["name"] == "白班"


def test_settings_api_per_line(app_ctx, tmp_path):
    su = app_ctx(ADMIN)
    path = _minimal_workbook(tmp_path / "min.xlsx")
    assert _import(su, path, f"{WJ2}-數據庫-1121.xlsx").status_code == 200
    h = {"X-QCM-Dataset": WJ2}

    got = su.get("/api/v1/settings", headers=h).json()
    assert got["editable"] and not got["stored"] and got["shiftVersions"] == []
    assert [s["name"] for s in got["todayShifts"]] == ["日班", "夜班"]
    assert [s["equipmentCode"] for s in got["stations"]] == ["OT20000001", "OT20000002", "A0001"]

    # 站名與順序：插線排第一、改名
    body = {
        "checkFrom": "2026-11-01",
        "offWeekdays": [5, 6],
        "stations": [
            {"equipmentCode": "A0001", "displayName": "人工插線"},
            {
                "equipmentCode": "OT20000001",
                "displayName": "鎖銅排",
            },  # 與 KPOV 庫站名相同＝不另外指定
            {"equipmentCode": "OT20000002", "displayName": ""},
        ],
    }
    saved = su.put("/api/v1/settings", headers=h, json=body).json()
    assert (
        saved["stored"] and saved["offWeekdays"] == [5, 6] and saved["checkFrom"] == "2026-11-01"
    )
    kpov = su.get("/api/v1/station-levels/kpov", headers=h).json()["stations"]
    assert [(s["equipmentCode"], s["displayName"]) for s in kpov] == [
        ("A0001", "人工插線"),
        ("OT20000001", "鎖銅排"),
        ("OT20000002", "點膠"),
    ]
    assert (
        su.get("/api/v1/kpov/K00003/A0001/history", headers=h).json()["displayName"] == "人工插線"
    )
    assert su.get("/api/v1/check-inspections/trend", headers=h).json()["countFrom"] == "2026-11-01"

    # 班別版本：格式錯 422；今天生效的三班制立即反映在點檢監控
    bad = su.post(
        "/api/v1/settings/shift-versions",
        headers=h,
        json={
            "effectiveFrom": got["today"],
            "shifts": [
                {"name": "A", "start": "08:00", "hours": 20},
                {"name": "B", "start": "20:00", "hours": 8},
            ],
        },
    )
    assert bad.status_code == 422 and "重疊" in bad.json()["detail"]
    res = su.post(
        "/api/v1/settings/shift-versions",
        headers=h,
        json={"effectiveFrom": got["today"], "shifts": THREE_SHIFTS},
    )
    assert res.status_code == 200, res.text
    assert [s["name"] for s in res.json()["todayShifts"]] == ["早班", "中班", "晚班"]
    label = su.get("/api/v1/check-monitor", headers=h).json()["shift"]["label"]
    assert label.split()[0] in {"早班", "中班", "晚班"}
    # 刪掉這一版就回到預設班別
    back = su.delete(f"/api/v1/settings/shift-versions/{got['today']}", headers=h).json()
    assert [s["name"] for s in back["todayShifts"]] == ["日班", "夜班"]
    assert (
        su.delete(f"/api/v1/settings/shift-versions/{got['today']}", headers=h).status_code == 404
    )

    # 權限：一般使用者可讀不可改；別廠的廠管理者看不到這條線
    su.post(
        "/api/v1/users",
        json={
            "username": "wj2op",
            "displayName": "WJ2",
            "password": "wj2-op-pass",
            "plant": "WJ2",
        },
    )
    su.post(
        "/api/v1/users",
        json={
            "username": "wj3admin",
            "displayName": "WJ3",
            "password": "wj3-admin-pw",
            "role": "plant_admin",
            "plant": "WJ3",
        },
    )
    op = app_ctx({"username": "wj2op", "password": "wj2-op-pass"})
    assert op.get("/api/v1/settings", headers=h).json()["editable"] is False
    assert op.put("/api/v1/settings", headers=h, json=body).status_code == 403
    assert (
        op.post(
            "/api/v1/settings/shift-versions",
            headers=h,
            json={"effectiveFrom": got["today"], "shifts": THREE_SHIFTS},
        ).status_code
        == 403
    )
    other = app_ctx({"username": "wj3admin", "password": "wj3-admin-pw"})
    assert other.put("/api/v1/settings", headers=h, json=body).status_code == 403


@needs_data
def test_pm1_defaults_survive_first_save(app_ctx):
    """PM1 沒存過設定時用現場確認的站名與對調；把畫面上的設定原樣存回去，結果不變。"""
    su = app_ctx(ADMIN)
    assert _import(su, V1026, "WJ1-DCS-PM1-數據庫-1026.xlsx").status_code == 200
    h = {"X-QCM-Dataset": "WJ1-DCS-PM1"}
    before = su.get("/api/v1/station-levels/kpov", headers=h).json()["stations"]
    got = su.get("/api/v1/settings", headers=h).json()
    body = {
        "checkFrom": got["checkFrom"],
        "offWeekdays": got["offWeekdays"],
        "stations": [
            {"equipmentCode": s["equipmentCode"], "displayName": s["displayName"]}
            for s in got["stations"]
        ],
    }
    assert su.put("/api/v1/settings", headers=h, json=body).status_code == 200
    after = su.get("/api/v1/station-levels/kpov", headers=h).json()["stations"]
    key = lambda rows: [(s["equipmentCode"], s["displayName"]) for s in rows]  # noqa: E731
    assert key(after) == key(before)
