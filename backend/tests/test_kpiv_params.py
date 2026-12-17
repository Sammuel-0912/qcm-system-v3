"""設備參數管理等級（v2.34，spec §39）：隨數據庫匯入，並接到 Level 3 點檢項目。"""

from __future__ import annotations

import io
from collections import Counter

import openpyxl
import pytest

from app.importer.excel import read_kpiv_level
from app.importer.precheck import precheck_workbook
from tests.test_rbac import ADMIN, ROOT, _import, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_station_display import WJ2, _minimal_workbook

URL = "/api/v1/kpiv-params"
V1213 = ROOT / "WJ1-DCS-PM1-數據庫-1213.xlsx"
WJ4 = ROOT / "WJ4-MS-AT01-數據庫-1124.xlsx"
HEADER = [
    "廠區",
    "產品廠",
    "線別",
    "SPU",
    "站別",
    "設備名稱",
    "設備編號",
    "KPIV參數",
    "風險等級(下拉菜單選擇)",
    "Remark",
]
L2 = "2級:人工發起+系統執行修改"
L3 = "3級:人工修改+系統自動留痕"
L4 = "4級:人工修改+紙本(無系統留痕)"
L5 = "5級:人工修改+無任何記錄"


def _row(station, code, param, level, line="PM1", plant="WJ2"):
    return [plant, "DCS", line, "鎖螺絲", station, "智能電鎖", code, param, level, None]


def _workbook(path, rows=None):
    _minimal_workbook(path)
    if rows is not None:
        wb = openpyxl.load_workbook(path)
        ws = wb.create_sheet("KPIV 參數管理")
        for row in [HEADER, *rows]:
            ws.append(row)
        wb.save(path)
    return path


@pytest.fixture()
def load(app_ctx, tmp_path):  # noqa: F811
    su = app_ctx(ADMIN)

    def run(rows=None):
        res = _import(su, _workbook(tmp_path / "a.xlsx", rows), f"{WJ2}-數據庫-1121.xlsx")
        assert res.status_code in (200, 201), res.text
        return su.get(URL).json(), res.json()["report"]

    return run


@pytest.mark.parametrize(
    ("text", "level"),
    [
        (L3, 3),
        ("５級：無記錄", 5),
        (" 4 级", 4),
        ("2", 2),
        ("", None),
        (None, None),
        ("6級", None),
        ("高風險", None),
        ("30級", None),
        ("3.5", None),
    ],
)
def test_read_level(text, level):
    assert read_kpiv_level(text) == level


def test_highest_level_by_station_name(load):
    """人工站沒有設備編號，用站名對；最高等級取各參數中最高的一級；兩項點檢內容併成一列。"""
    body, report = load(
        [_row("插線", None, p, v) for p, v in (("扭力", L3), ("圈數", L5), ("速度", L4))]
    )
    assert body["dataset"] == WJ2
    (item,) = body["items"]
    assert (item["station"], item["equipmentCode"], item["kpovNo"]) == ("插線", "A0001", "K00003")
    assert item["checkContents"] == ["確認端子插到底", "目視端子位置"]
    assert item["level"] == 5 and item["audited"]
    assert [p["level"] for p in item["params"]] == [5, 4, 3]
    assert report["rowCounts"]["kpivParams"] == 3
    assert [d["level"] for d in body["definitions"]] == [1, 2, 3, 4, 5]


def test_only_own_line_and_code_wins(load):
    """只收這條線的列；有設備編號時以編號為準，不看站名。"""
    body, report = load(
        [
            _row("寫錯的站名", "OT20000001", "扭力", L4),
            _row("插線", None, "扭力", L5, line="MW"),
            _row("插線", None, "扭力", L5, plant="WJ1"),
        ]
    )
    (param,) = body["params"]
    assert (param["station"], param["equipmentCode"], param["level"]) == (
        "鎖銅排",
        "OT20000001",
        4,
    )
    # 別條線的 5 級不可以算到這條線頭上
    assert body["items"][0]["level"] is None and not body["items"][0]["audited"]
    assert any("WJ2-DCS-MW 1 筆、WJ1-DCS-PM1 1 筆" in w for w in report["warnings"])


def test_similar_station_name_is_not_matched(load):
    """站名只差一個字就是不同站：不代用，但仍留在整線盤查表。"""
    body, report = load([_row("插線板", None, "扭力", L4), _row("ATS-T1", None, "程式版本", L2)])
    assert not body["items"][0]["audited"]
    assert [(p["station"], p["level"]) for p in body["params"]] == [("插線板", 4), ("ATS-T1", 2)]
    assert all(p["equipmentCode"] is None for p in body["params"])
    assert any("插線板、ATS-T1" in w for w in report["warnings"])


def test_unreadable_level_is_not_guessed(load, tmp_path):
    rows = [_row("插線", None, "扭力", "高"), _row("插線", None, "圈數", None)]
    body, report = load(rows)
    item = body["items"][0]
    assert item["audited"] and item["level"] is None
    assert any("KPIV 參數管理第 2、3 列" in w for w in report["warnings"])
    # 填寫檢查也會指出來，且不重複列在「其他提醒」
    check = precheck_workbook(
        str(_workbook(tmp_path / "b.xlsx", rows)), f"{WJ2}-數據庫-1121.xlsx"
    )
    found = [i for i in check["issues"] if "風險等級" in str(i)]
    assert len(found) == 1 and found[0]["level"] == "warn"


def test_carry_over_when_sheet_missing(load):
    _, report = load()
    assert report["rowCounts"]["kpivParams"] == 0
    assert not any("KPIV" in w for w in report["warnings"])  # 本來就沒有，不提示
    load([_row("插線", None, "扭力", L4)])
    body, report = load()
    assert body["items"][0]["level"] == 4
    assert any("未提供「KPIV 參數管理」" in w for w in report["warnings"])


def test_permissions(load, app_ctx):  # noqa: F811
    load([_row("插線", None, "扭力", L4)])
    assert app_ctx().get(URL).status_code == 401
    su = app_ctx(ADMIN)
    su.post(
        "/api/v1/users",
        json={
            "username": "op1",
            "displayName": "op1",
            "password": "op1-password",
            "plant": "WJ1",
        },
    )
    op1 = app_ctx({"username": "op1", "password": "op1-password"})
    assert op1.get(URL, headers={"X-QCM-Dataset": WJ2}).status_code == 403


@pytest.mark.skipif(not (V1213.exists() and WJ4.exists()), reason="需要數據庫-1213 與 WJ4-1124")
def test_real_files(app_ctx):  # noqa: F811
    su = app_ctx(ADMIN)
    assert _import(su, V1213, V1213.name).status_code in (200, 201)
    assert _import(su, WJ4, WJ4.name).status_code in (200, 201)
    body = su.get(URL, headers={"X-QCM-Dataset": "WJ1-DCS-PM1"}).json()
    assert Counter(p["level"] for p in body["params"]) == {3: 34, 4: 3}
    assert {p["station"] for p in body["params"] if p["level"] == 4} == {
        next(p["station"] for p in body["params"] if p["equipmentCode"] == "OT00400010")
    }
    levels = {(i["equipmentCode"], i["kpovNo"]): i["level"] for i in body["items"]}
    assert levels == {
        ("OT00420112", "K00026"): 3,
        ("OT00420110", "K00020"): 3,
        ("OT00420108", "K00020"): 3,
        ("A0006", "K00026"): 3,
        ("A0007", "K00048"): None,  # 盤查表沒有這一站；「鎖PWB板」A0008 不可代用
        ("A0007", "K00053"): None,
    }
    other = su.get(URL, headers={"X-QCM-Dataset": "WJ4-MS-AT01"}).json()
    assert other["params"] == [] and other["items"]
    assert not any(i["audited"] for i in other["items"])


def test_level3_page_and_export(load, app_ctx):  # noqa: F811
    """Level 3 管理頁與匯出也帶出設備參數管理等級；沒匯入過和沒盤查到要分得出來。"""
    su = app_ctx(ADMIN)

    def view():
        body = su.get("/api/v1/level3").json()
        item = next(i for i in body["items"] if i["kpovNo"] == "K00003")
        res = su.get("/api/v1/level3/export", params={"dataset": WJ2})
        # 總覽的 Level 3 項目點檢監控帶出同一份等級
        monitor = su.get("/api/v1/check-monitor").json()
        assert monitor["hasKpiv"] == body["hasKpiv"]
        assert len(monitor["items"]) == 2
        assert all(row["kpiv"] == item["kpiv"] for row in monitor["items"])
        rows = openpyxl.load_workbook(io.BytesIO(res.content)).active.iter_rows(values_only=True)
        return body["hasKpiv"], item["kpiv"], next(r for r in rows if r[2] == "K00003")[6:8]

    none = {"level": None, "risk": None, "audited": False, "params": []}
    load()
    assert view() == (False, none, ("尚無盤查資料", None))
    load([_row("鎖銅排", "OT20000001", "扭力", L4)])
    assert view() == (True, none, ("未盤查", None))
    load([_row("插線", None, "扭力", L3), _row("插線", None, "圈數", L5)])
    has, device, cells = view()
    assert has and (device["level"], device["risk"]) == (5, "極高風險")
    assert cells == ("5級 極高風險", "圈數 5級\n扭力 3級")
    load([_row("插線", None, "扭力", "高")])
    assert view()[2] == ("未判定", "扭力 未判定")
