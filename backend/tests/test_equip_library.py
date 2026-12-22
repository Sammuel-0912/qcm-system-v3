"""設備參數等級庫（v2.36，spec §41）：KPIV 參數等級、設備庫品控力等級重算與比對。"""

from __future__ import annotations

import openpyxl
import pytest

from app.services import auth as A
from app.services.equip_library import read_filled_level
from tests.test_rbac import ADMIN, ROOT, _import, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_station_display import WJ2, _minimal_workbook

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
BASE = "/api/v1/equip-levels"
KPIV_HEADER = ["廠區", "產品廠", "線別", "SPU", "站別", "設備名稱", "設備編號", "KPIV參數", "風險等級(下拉菜單選擇)", "Remark"]
QC_HEADER = [
    "線別", "設備編號", "設備型號", "型號描述", "產品類別", "製程單元_繁體", "製程單元_英文",
    "分類", "KPOV", "KPOV 编号", "小y偵測度", "CC/SC原因", "大Y偵測度", "品控力等級",
]
G2, G3, G5 = "2級:人工發起+系統執行修改", "3級:人工修改+系統自動留痕", "5級:人工修改+無任何記錄"
REAL_KPIV = ROOT / "KPIV參數管理分級盤查-WJ1.xlsx"
REAL_QC = ROOT / "設備庫盤點-1218.xlsx"
V1213 = ROOT / "WJ1-DCS-PM1-數據庫-1213.xlsx"


def _book(path, sheet, header, rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet
    for row in [header, *rows]:
        ws.append(row)
    wb.save(path)
    return path


def _upload(client, kind, path, name="x.xlsx", dataset=WJ2):
    with open(path, "rb") as fh:
        return client.post(
            f"{BASE}/{kind}/import", files={"file": (name, fh, XLSX)}, headers={"X-QCM-Dataset": dataset}
        )


@pytest.fixture()
def su(app_ctx, tmp_path):  # noqa: F811
    client = app_ctx(ADMIN)
    res = _import(client, _minimal_workbook(tmp_path / "m.xlsx"), f"{WJ2}-數據庫-1121.xlsx")
    assert res.status_code in (200, 201), res.text
    client.headers["X-QCM-Dataset"] = WJ2
    return client


def test_read_filled_level():
    assert read_filled_level("Level 1") == 1
    assert read_filled_level("level3") == 3
    assert read_filled_level(" L2 ") == 2
    assert read_filled_level("Ｌｅｖｅｌ０") == 0
    assert read_filled_level("Level 4") is None
    assert read_filled_level("高") is None
    assert read_filled_level(None) is None


def test_kpiv_device_counts_take_highest_grade(su, tmp_path):
    rows = [
        ["WJ2", "DCS", "PM1", "鎖螺絲", "鎖PCB", "鎖附機1", "OT1", "扭力", G3, None],
        ["WJ2", "DCS", "PM1", "鎖螺絲", "鎖PCB", "鎖附機1", "OT1", "圈數", G5, None],  # 同台取最高 5
        ["WJ2", "DCS", "PM1", "COATING", "塗覆", "塗覆機", "OT2", "速度", G2, None],
        ["WJ2", "DCS", "PM1", "Coating", "塗覆", "塗覆機B", None, "氣壓", G3, None],  # 無編號：線別＋名稱
        ["WJ2", "EI", "C4", "测试", "測試", "ATS", "OT3", "電壓", "看不懂", None],
        ["WJ9", "DCS", "PM1", "鎖螺絲", "鎖PCB", "他廠", "OT9", "扭力", G5, None],  # 他廠略過
    ]
    assert su.get(f"{BASE}/kpiv").json()["version"] is None
    res = _upload(su, "kpiv", _book(tmp_path / "k.xlsx", "盤查表", KPIV_HEADER, rows))
    assert res.status_code == 200, res.text
    warns = res.json()["version"]["warnings"]
    assert any("略過 1 列" in w for w in warns) and any("第 6 列" in w for w in warns)

    body = su.get(f"{BASE}/kpiv").json()
    assert body["canImport"] is True and body["plant"] == "WJ2"
    assert body["stats"] == {
        "devices": 4,
        "params": 5,
        "grades": {"1": 0, "2": 1, "3": 1, "4": 0, "5": 1},
        "ungraded": 1,
    }
    # 模塊頁：4、5 級設備台數（v2.41）
    assert su.get("/api/v1/modules/kpis").json()["highGradeDevices"] == 1
    # COATING／Coating 合併成一個 SPU 選項
    spus = {o["label"]: o["count"] for o in body["options"]["spus"]}
    assert spus == {"COATING": 2, "测试": 1, "鎖螺絲": 2}
    # 篩選：產品廠、SPU（合併鍵）、等級（依設備最高等級）
    ei = su.get(f"{BASE}/kpiv", params={"productFactory": "EI"}).json()
    assert ei["stats"]["devices"] == 1 and [o["label"] for o in ei["options"]["spus"]] == ["测试"]
    coat = next(o["value"] for o in body["options"]["spus"] if o["label"] == "COATING")
    assert su.get(f"{BASE}/kpiv", params={"spu": coat}).json()["stats"]["devices"] == 2
    g5 = su.get(f"{BASE}/kpiv", params={"grade": 5}).json()
    assert [r["param"] for r in g5["rows"]] == ["扭力", "圈數"] and g5["stats"]["devices"] == 4
    # 第一列是風險最高的設備
    assert body["rows"][0]["deviceGrade"] == 5


def test_qc_level_is_recomputed_not_copied(su, tmp_path):
    rows = [
        ["DCS-PM1", "OT1", "A1", "鎖銅排", "Main", "鎖螺絲", "SCREWING", "螺絲", "浮鎖", "K1", 3, None, 7, "Level 1"],  # 一致
        ["DCS-PM1", "OT1", "A1", "鎖銅排", "Main", "鎖螺絲", "SCREWING", "螺絲", "漏鎖", "K2", 7, None, 7, "Level 0"],  # 算出 3，填 0
        ["DCS-PM1", "OT1", "A1", "鎖銅排", "Main", "鎖螺絲", "SCREWING", "螺絲", "歪斜", "K3", 6, None, 5, "level2"],  # 一致
        ["DCS-MW", "OT2", "A2", "點膠", "Main", "點膠", "DISPENSE", "膠", "溢膠", "K4", 5, None, 5, None],  # 未填
        ["DCS-MW", "OT2", "A2", "點膠", "Main", "點膠", "DISPENSE", "膠", "少膠", "K5", None, None, 5, "Level 1"],  # 算不出
        ["DCS-MW", "OT2", "A2", "點膠", "Main", "點膠", "DISPENSE", "膠", "斷膠", "K6", 11, None, 5, "Level 1"],  # 超出範圍
        ["DCS-MW", "OT2", "A2", "點膠", "Main", "點膠", "DISPENSE", "膠", "拉絲", "K7", 2, None, 2, "高"],  # 看不懂
    ]
    res = _upload(su, "qc", _book(tmp_path / "q.xlsx", "設備庫", QC_HEADER, rows))
    assert res.status_code == 200, res.text
    assert any("共 2 列算不出" in w for w in res.json()["version"]["warnings"])
    body = su.get(f"{BASE}/qc").json()
    assert body["stats"]["levels"] == {"0": 2, "1": 1, "2": 1, "3": 1}
    assert body["stats"]["results"] == {
        "match": 2, "mismatch": 1, "unrated": 2, "unfilled": 1, "unreadable": 1,
    }
    first = body["rows"][0]
    assert first["kpovNo"] == "K2" and first["computedLevel"] == 3 and first["filledLevelValue"] == 0
    assert first["result"] == "mismatch"
    mw = su.get(f"{BASE}/qc", params={"line": "DCS-MW"}).json()
    assert mw["stats"]["rows"] == 4 and mw["stats"]["devices"] == 1
    only = su.get(f"{BASE}/qc", params={"result": "mismatch"}).json()["rows"]
    assert [r["kpovNo"] for r in only] == ["K2"]
    assert [r["kpovNo"] for r in su.get(f"{BASE}/qc", params={"level": 3}).json()["rows"]] == ["K2"]


def test_wrong_file_replace_and_permissions(su, app_ctx, tmp_path):  # noqa: F811
    qc = _book(tmp_path / "q.xlsx", "設備庫", QC_HEADER, [["L", "OT1", "", "", "", "", "", "", "", "K1", 3, None, 3, "Level 0"]])
    kp = _book(tmp_path / "k.xlsx", "盤查表", KPIV_HEADER, [["WJ2", "DCS", "PM1", "S", "站", "機", "OT1", "P", G2, None]])
    # 傳錯檔：盤查表傳到品控力、設備庫傳到參數等級
    bad = _upload(su, "qc", kp)
    assert bad.status_code == 422 and "設備庫盤點" in bad.json()["detail"]
    assert _upload(su, "kpiv", qc).status_code == 422
    assert _upload(su, "kpiv", tmp_path / "q.xlsx", name="x.csv").status_code == 400
    # 只有別廠的資料
    other = _book(tmp_path / "o.xlsx", "盤查表", KPIV_HEADER, [["WJ9", "DCS", "PM1", "S", "站", "機", "OT1", "P", G2, None]])
    assert "沒有 WJ2" in _upload(su, "kpiv", other).json()["detail"]

    # 上傳兩次：後者取代前者，紀錄留兩筆
    assert _upload(su, "qc", qc, name="設備庫盤點-1201.xlsx").status_code == 200
    qc2 = _book(tmp_path / "q2.xlsx", "設備庫", QC_HEADER, [["L", "OT1", "", "", "", "", "", "", "", "K9", 3, None, 7, "Level 1"]] * 2)
    assert _upload(su, "qc", qc2, name="設備庫盤點-1218.xlsx").status_code == 200
    body = su.get(f"{BASE}/qc").json()
    assert body["stats"]["rows"] == 2 and body["version"]["filename"] == "設備庫盤點-1218.xlsx"
    assert [h["isActive"] for h in body["history"]] == [True, False]

    # 一般使用者能看不能匯入；別廠的廠管理者看不到
    for username, role, plant in [("op2", A.ROLE_USER, "WJ2"), ("pa1", A.ROLE_PLANT_ADMIN, "WJ1")]:
        made = su.post("/api/v1/users", json={"username": username, "displayName": username, "password": "pass-1234-x", "role": role, "plant": plant})
        assert made.status_code == 201, made.text
    op = app_ctx({"username": "op2", "password": "pass-1234-x"})
    op.headers["X-QCM-Dataset"] = WJ2
    seen = op.get(f"{BASE}/qc").json()
    assert seen["canImport"] is False and seen["stats"]["rows"] == 2
    assert _upload(op, "qc", qc).status_code == 403
    pa = app_ctx({"username": "pa1", "password": "pass-1234-x"})
    assert pa.get(f"{BASE}/qc", headers={"X-QCM-Dataset": WJ2}).status_code == 403


@pytest.mark.skipif(not (REAL_KPIV.exists() and REAL_QC.exists() and V1213.exists()), reason="沒有實際盤點檔")
def test_real_files(app_ctx):  # noqa: F811
    client = app_ctx(ADMIN)
    assert _import(client, V1213, "WJ1-DCS-PM1-數據庫-1213.xlsx").status_code == 200
    ds = "WJ1-DCS-PM1"
    assert _upload(client, "kpiv", REAL_KPIV, REAL_KPIV.name, ds).status_code == 200
    assert _upload(client, "qc", REAL_QC, REAL_QC.name, ds).status_code == 200
    kp = client.get(f"{BASE}/kpiv", headers={"X-QCM-Dataset": ds}).json()
    assert kp["stats"]["params"] == 451 and kp["version"]["warnings"] == []
    assert sum(kp["stats"]["grades"].values()) + kp["stats"]["ungraded"] == kp["stats"]["devices"]
    qc = client.get(f"{BASE}/qc", headers={"X-QCM-Dataset": ds}).json()
    assert qc["stats"]["rows"] == 196 and qc["version"]["warnings"] == []
    print("kpiv", kp["stats"], "qc", qc["stats"])
