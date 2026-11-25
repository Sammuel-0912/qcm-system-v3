"""站別清單依資料集產生、PM1 專屬修正只套用在 PM1（v2.25，spec §30）。

其他廠反應：匯入自己的表後，站別風險地圖顯示的仍是 PM1 的 18 站（前端寫死）。
改為後端依該資料集的 KPOV 庫產生站別，PM1 的現場名稱、站序對調、設備ID 修正只在 WJ1-DCS-PM1 生效。
"""

from __future__ import annotations

import datetime as dt
import pathlib

from openpyxl import Workbook

from app.importer.mapping import PM1_DATASET, line_rules
from app.services.site_settings import default_settings
from tests.test_rbac import ADMIN, V1026, _import, app_ctx, needs_data  # noqa: F401  (app_ctx 為 fixture)

WJ2 = "WJ2-DCS-PM1"

_DICTIONARY = [
    ("未建立", 10),
    ("隨機稽查", 9),
    ("人工檢測(未證實可靠)", 8),
    ("機器偵測(未證實可靠)", 7),
    ("人工檢測(已證實可靠)", 6),
    ("機器偵測(已證實可靠)", 5),
    ("機器自動偵測(製程下游)", 4),
    ("機器自動偵測(站內)", 3),
    ("機器偵測可偵測出失效原因且預防失效模式發生", 2),
    ("失效模式不會實際發生", 1),
]


def _minimal_workbook(path: pathlib.Path) -> pathlib.Path:
    """別廠的最小數據庫：站名刻意與 PM1 撞名（鎖銅排、A0001），驗證不會被 PM1 的規則改掉。"""
    wb = Workbook()
    eq = wb.active
    eq.title = "設備對應參考"
    eq.append(["站別", "屬性", "設備名稱", "設備ID"])
    eq.append(["鎖銅排", "CTP", "鎖銅排", "OT20000001"])
    eq.append(["點膠", "CTP", "點膠", "OT20000002"])
    eq.append(["插線", "OP", "插線", "A0001"])

    kp = wb.create_sheet("KPOV-by 站")
    kp.append(["屬性1", "站別", "KPOV", "KPOV 编号", "設備ID", "小y偵測度", "大Y偵測度"])
    kp.append(["CTP", "鎖銅排", "浮鎖", "K00001", "OT20000001", 3, 5])
    kp.append(["CTP", "點膠", "膠量不足", "K00002", "OT20000002", 7, 5])
    kp.append(["OP", "插線", "端子未插到位", "K00003", "A0001", 8, 8])

    rp = wb.create_sheet("修護報表")
    rp.append(["序號", "測試時間", "站別", "設備ID", "KPOV 编号", "小y偵測方式", "大y偵測方式"])
    rp.append(
        [
            "SN1",
            dt.datetime(2026, 11, 3, 9, 30),
            "鎖銅排",
            "OT20000001",
            "K00001",
            "機器偵測(未證實可靠)",
            "機器偵測(已證實可靠)",
        ]
    )
    for i, (name, score) in enumerate(_DICTIONARY, 2):
        rp.cell(row=i, column=16, value=name)
        rp.cell(row=i, column=17, value=score)

    ck = wb.create_sheet("高風險項點檢")
    ck.append([])
    ck.append(["屬性1", "站別", "KPOV", "KPOV 编号", "設備ID", "KPIV(x) 點檢內容", "點檢頻率"])
    ck.append(["OP", "插線", "端子未插到位", "K00003", None, "確認端子插到底", "依需求"])
    ck.append(["OP", "插線", "端子未插到位", "K00003", None, "目視端子位置", "巡檢: 2h/次"])
    wb.save(path)
    return path


def test_presets_only_for_pm1():
    assert line_rules(PM1_DATASET).equipment_overrides == {"鎖銅排": "OT00420118"}
    assert line_rules(PM1_DATASET).default_op_equipment
    for other in (WJ2, "WJ1-DCS-PM2", None):
        rules = line_rules(other)
        assert (
            not rules.equipment_overrides
            and not rules.default_op_equipment
            and not rules.station_aliases_op
        )
        assert (
            not default_settings(other).station_names and not default_settings(other).order_swaps
        )


def test_other_plant_sees_its_own_stations(app_ctx, tmp_path):
    su = app_ctx(ADMIN)
    path = _minimal_workbook(tmp_path / "min.xlsx")
    res = _import(su, path, f"{WJ2}-數據庫-1121.xlsx")
    assert res.status_code == 200, res.text
    report = res.json()["report"]
    # 點檢頻率讀不懂要提出警告，不再默默當 2 小時；讀得懂的那列不警告
    assert any("依需求" in w and "無法解讀" in w for w in report["warnings"]), report["warnings"]
    assert not any("巡檢" in w for w in report["warnings"])
    # 鎖銅排不會被改成 PM1 的 OT00420118（同一份檔案匯入成 PM1 才會修正）
    assert not any("依現場確認改為" in w for w in report["warnings"])
    pm1 = _import(su, path, "WJ1-DCS-PM1-數據庫-1121.xlsx").json()["report"]
    assert any("依現場確認改為 OT00420118" in w for w in pm1["warnings"]), pm1["warnings"]

    h = {"X-QCM-Dataset": WJ2}
    kpov = su.get("/api/v1/station-levels/kpov", headers=h).json()
    assert [(s["equipmentCode"], s["displayName"], s["attribute"]) for s in kpov["stations"]] == [
        ("OT20000001", "鎖銅排", "CTP"),
        ("OT20000002", "點膠", "CTP"),
        ("A0001", "插線", "OP"),  # 不會變成 PM1 的「插線/理線」
    ]
    events = su.get("/api/v1/station-levels/events", headers=h, params={"window": "year"}).json()
    assert [s["displayName"] for s in events["stations"]] == ["鎖銅排", "點膠", "插線"]
    history = su.get("/api/v1/kpov/K00003/A0001/history", headers=h).json()
    assert history["displayName"] == history["station"] == "插線"


@needs_data
def test_pm1_keeps_site_names_and_order(app_ctx):
    su = app_ctx(ADMIN)
    assert _import(su, V1026, "WJ1-DCS-PM1-數據庫-1026.xlsx").status_code == 200
    assert _import(su, V1026, f"{WJ2}-數據庫-1026.xlsx").status_code == 200

    pm1 = su.get("/api/v1/station-levels/kpov", headers={"X-QCM-Dataset": PM1_DATASET}).json()[
        "stations"
    ]
    names = {s["equipmentCode"]: s["displayName"] for s in pm1}
    assert names["OT00420112"] == "鎖PWB板機1" and names["A0003"] == "鎖後蓋（人工三）"
    codes = [s["equipmentCode"] for s in pm1]
    assert codes.index("OT00420118") < codes.index("OT00420104")  # 鎖電感排在鎖銅排前（現場順序）

    # 同一份檔案匯入成別廠：站名就是 KPOV 庫的站名，順序就是 KPOV 庫列序
    wj2 = su.get("/api/v1/station-levels/kpov", headers={"X-QCM-Dataset": WJ2}).json()["stations"]
    assert all(s["displayName"] == s["station"] for s in wj2)
