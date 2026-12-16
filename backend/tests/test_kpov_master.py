"""KPOV 字典（v2.31，spec §36）：總表匯入、差異比對、版本、權限與搜尋。"""

from __future__ import annotations

import io

import pytest
from openpyxl import Workbook

from app.importer.kpov_master import version_label
from app.services.zh_fold import fold
from tests.test_rbac import ADMIN, ROOT, XLSX, _import, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_station_display import WJ2, _minimal_workbook

MASTER = ROOT / "CNE製程單元产品KPOV库汇总表20260806 F00.xlsx"
WJ2_FILE = f"{WJ2}-數據庫-1124.xlsx"
V1213 = ROOT / "WJ1-DCS-PM1-數據庫-1213.xlsx"
URL = "/api/v1/kpov-master"

HEADER = [
    "SPU流水號",
    "SPU (EDMS)",
    "製程類別",
    "製程性質",
    "屬性",
    "屬性1",
    "製程單元_繁體",
    "製程單元_簡體",
    "製程單元_英文",
    "分类",
    "KPOV",
    "KPOV 编号",
    "WJ1",
    "WJ2",
]


def _row(
    no, name, unit=("鎖螺絲", "锁螺丝", "SCREWING"), category="螺丝", group="Main-line General"
):
    return [582, 42, group, "major", "OP", "CTP", *unit, category, name, no, "▲", "/"]


THERMAL = ("散熱膏塗佈", "散热膏涂布", "THML_PST_PRT")
ROWS = [
    _row("K00001", "多螺絲"),
    _row("K00002", "鎖偏"),
    _row("K00003", "漏塗覆", THERMAL, "人工線塗覆面積"),
    _row("K00004", "漏塗覆", THERMAL, "自動線塗覆面積"),
    _row("K00005", "良率<95%", ("包裝", "包装", "PACKING"), None, "PCW"),
    _row("K00006", "IGBT crack"),
]


def _xlsx(rows, sheet="KPOV库", header=HEADER) -> bytes:
    wb = Workbook()
    wb.active.title = "清單"
    ws = wb.create_sheet(sheet)
    ws.append(header)
    for row in rows:
        ws.append(row)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _send(client, rows, name="KPOV总表20260806 F00.xlsx", path="import", data=None, **kw):
    content = rows if isinstance(rows, bytes) else _xlsx(rows, **kw)
    return client.post(f"{URL}/{path}", files={"file": (name, content, XLSX)}, data=data or {})


def _search(client, q="", headers=None, **params):
    res = client.get(f"{URL}/search", params={"q": q, **params}, headers=headers)
    assert res.status_code == 200, res.text
    return res.json()


def _numbers(result):
    return [i["kpovNo"] for i in result["items"]]


def test_fold_and_version_label():
    assert fold("鎖 螺絲") == fold("锁螺丝") == "锁螺丝"
    assert fold("ＩＧＢＴ Crack") == "igbtcrack"
    assert fold("漏接綫") == fold("漏接線") == "漏接线"
    assert fold(None) == ""
    assert version_label("CNE製程單元产品KPOV库汇总表20260806 F00.xlsx") == "20260806 F00"
    assert version_label("總表_20260901.xlsx") == "20260901"
    assert version_label("KPOV總表.xlsx") == "KPOV總表"


def test_empty_dictionary(app_ctx):
    su = app_ctx(ADMIN)
    assert su.get(URL).json() == {"version": None, "processCategories": []}
    empty = _search(su, "螺絲")
    assert empty["version"] is None and empty["total"] == 0 and empty["items"] == []


def test_check_then_import_and_info(app_ctx):
    su = app_ctx(ADMIN)
    preview = _send(su, ROWS, path="check").json()
    assert preview["counts"] == {"added": 6, "removed": 0, "renamed": 0, "changed": 0}
    assert su.get(URL).json()["version"] is None  # check 不寫入

    done = _send(su, ROWS)
    assert done.status_code == 200, done.text
    info = su.get(URL).json()
    assert info["version"]["label"] == "20260806 F00" and info["version"]["rowCount"] == 6
    assert info["version"]["importedBy"] == "admin"
    groups = {g["name"]: g for g in info["processCategories"]}
    assert groups["Main-line General"]["count"] == 5 and groups["PCW"]["count"] == 1
    units = {u["name"]: u["count"] for u in groups["Main-line General"]["processUnits"]}
    assert units == {"鎖螺絲": 3, "散熱膏塗佈": 2}

    item = _search(su, "K00003")["items"][0]
    assert item["spuSeq"] == "582" and item["spuEdms"] == "42"
    assert item["category"] == "人工線塗覆面積" and item["processUnitCn"] == "散热膏涂布"
    assert "▲" not in str(item)  # WJ1～WJ8 標記不收


def test_reimport_same_file_keeps_version(app_ctx):
    su = app_ctx(ADMIN)
    first = _send(su, ROWS).json()
    again = _send(su, ROWS).json()
    assert again["unchanged"] is True and again["versionId"] == first["versionId"]
    assert len(su.get(f"{URL}/versions").json()) == 1
    # 內容相同但版次不同：仍建立新版本
    newer = _send(su, ROWS, name="KPOV总表20260901 F01.xlsx").json()
    assert newer["unchanged"] is False and newer["versionId"] != first["versionId"]


def test_diff_and_removed_needs_confirm(app_ctx, tmp_path):
    su = app_ctx(ADMIN)
    _send(su, ROWS)
    assert _import(su, _minimal_workbook(tmp_path / "a.xlsx"), WJ2_FILE).status_code == 200

    rows = [list(r) for r in ROWS if r[11] != "K00002"]
    rows[0][10] = "多螺丝"  # 只是簡繁不同
    rows[1][10] = "完全漏塗"  # K00003 改名
    rows[2][9] = "自動線"  # K00004 改分类
    rows.append(_row("K00007", "新項目"))
    name = "KPOV总表20260901 F01.xlsx"

    blocked = _send(su, rows, name=name)
    assert blocked.status_code == 409
    diff = blocked.json()["detail"]["diff"]
    assert "1 個編號" in blocked.json()["detail"]["message"]
    assert diff["counts"] == {"added": 1, "removed": 1, "renamed": 2, "changed": 1}
    assert diff["currentLabel"] == "20260806 F00"
    assert diff["removed"][0]["kpovNo"] == "K00002"
    assert diff["removed"][0]["usedBy"] == [WJ2]
    assert {r["kpovNo"]: r["variantOnly"] for r in diff["renamed"]} == {
        "K00001": True,
        "K00003": False,
    }
    assert diff["changed"][0]["fields"] == [
        {"field": "分类", "before": "自動線塗覆面積", "after": "自動線"}
    ]
    assert su.get(URL).json()["version"]["label"] == "20260806 F00"  # 沒確認就沒動
    assert _search(su, "K00002")["total"] == 1

    ok = _send(su, rows, name=name, data={"confirmRemoved": "true"})
    assert ok.status_code == 200, ok.text
    assert _search(su, "K00002")["total"] == 0 and _search(su, "K00007")["total"] == 1
    versions = su.get(f"{URL}/versions").json()
    assert [(v["label"], v["isActive"]) for v in versions] == [
        ("20260901 F01", True),
        ("20260806 F00", False),
    ]


def test_bad_rows_reject_whole_file(app_ctx):
    su = app_ctx(ADMIN)
    _send(su, ROWS)
    bad = [
        *ROWS,
        [None] * 14,  # 整列空白：略過
        _row("K00001", "重複"),  # 第 9 列
        _row(None, "沒編號"),
        _row("K123", "格式錯"),
        _row("K00009", None),
    ]
    res = _send(su, bad, name="KPOV总表20260901 F01.xlsx")
    assert res.status_code == 422
    detail = res.json()["detail"]
    for text in (
        "K00001（第 2、9 列）",
        "空白：第 10 列",
        "第 11 列「K123」",
        "名稱空白：第 12 列",
    ):
        assert text in detail, detail
    assert su.get(URL).json()["version"]["label"] == "20260806 F00"
    assert _search(su)["total"] == 6


def test_wrong_files(app_ctx, tmp_path):
    su = app_ctx(ADMIN)
    # 各廠檔案的工作表「KPOV库-by 站」不可被當成總表
    plant = _send(su, ROWS, sheet="KPOV库-by 站")
    assert plant.status_code == 422 and "找不到工作表" in plant.json()["detail"]
    missing = _send(su, [r[:11] for r in ROWS], header=HEADER[:11])
    assert missing.status_code == 422 and "KPOV 编号" in missing.json()["detail"]
    assert _send(su, b"not an excel").status_code == 422
    assert _send(su, ROWS, name="a.csv").status_code == 400
    # 工作表名稱用繁體也收
    assert _send(su, ROWS, sheet="KPOV庫").status_code == 200


def test_failed_write_keeps_old_version(app_ctx, monkeypatch):
    from app.db import SessionLocal
    from app.importer import kpov_master as KM

    su = app_ctx(ADMIN)
    _send(su, ROWS)

    def boom(_):
        raise RuntimeError("寫到一半失敗")

    master = KM.MasterFile("X", "x.xlsx", {"K00008": {f: "x" for f in KM.FIELDS}})
    monkeypatch.setattr(KM, "fold", boom)
    with SessionLocal() as session, pytest.raises(RuntimeError):
        KM.import_master(session, master, confirm_removed=True)
    monkeypatch.undo()
    assert len(su.get(f"{URL}/versions").json()) == 1
    assert _search(su)["total"] == 6


def test_search(app_ctx):
    su = app_ctx(ADMIN)
    _send(su, ROWS)
    assert _numbers(_search(su, "锁螺丝")) == _numbers(_search(su, "鎖螺絲"))
    assert set(_numbers(_search(su, "鎖螺絲"))) == {"K00001", "K00002", "K00006"}
    assert _numbers(_search(su, "k00002")) == ["K00002"]
    # 同名多號靠分类分辨；多個關鍵字都要符合
    assert _numbers(_search(su, "漏塗覆")) == ["K00003", "K00004"]
    assert _numbers(_search(su, "漏涂覆 自動線")) == ["K00004"]
    assert _search(su, "漏塗覆 包裝")["total"] == 0
    # % _ 是一般字元
    assert _numbers(_search(su, "95%")) == ["K00005"]
    assert _search(su, "%")["total"] == 1
    assert set(_numbers(_search(su, "_"))) == {"K00003", "K00004"}  # 只有 THML_PST_PRT
    assert _numbers(_search(su, "igbt crack"))[0] == "K00006"
    # 關鍵字不會跨欄比對（名稱尾＋分类頭）
    assert _search(su, "多螺絲螺絲")["total"] == 0
    # 篩選：簡繁皆可
    assert _search(su, processUnit="散热膏涂布")["total"] == 2
    assert _search(su, processCategory="PCW")["total"] == 1
    assert _numbers(_search(su, category="人工线涂覆面积")) == ["K00003"]
    # 分頁
    page = _search(su, page=2, pageSize=4)
    assert page["total"] == 6 and _numbers(page) == ["K00005", "K00006"]
    assert su.get(f"{URL}/search", params={"pageSize": 201}).status_code == 422


def test_search_ranking(app_ctx):
    su = app_ctx(ADMIN)
    _send(
        su,
        [
            _row("K00001", "零件", category="歪斜類"),
            _row("K00002", "歪斜/偏移"),
            _row("K00003", "歪斜"),
            _row("K00004", "组歪斜"),
        ],
    )
    assert _numbers(_search(su, "歪斜")) == ["K00003", "K00002", "K00001", "K00004"]


def test_permissions(app_ctx, tmp_path):
    su = app_ctx(ADMIN)
    _send(su, ROWS)
    assert _import(su, _minimal_workbook(tmp_path / "a.xlsx"), WJ2_FILE).status_code == 200
    anon = app_ctx()
    assert anon.get(URL).status_code == 401
    assert anon.get(f"{URL}/search").status_code == 401
    assert _send(anon, ROWS).status_code == 401
    for username, role, plant in (("pa2", "plant_admin", "WJ2"), ("op1", "user", "WJ1")):
        res = su.post(
            "/api/v1/users",
            json={
                "username": username,
                "displayName": username,
                "password": "12345678",
                "role": role,
                "plant": plant,
            },
        )
        assert res.status_code == 201, res.text
        client = app_ctx({"username": username, "password": "12345678"})
        assert _send(client, ROWS).status_code == 403
        assert _send(client, ROWS, path="check").status_code == 403
        assert client.get(f"{URL}/versions").status_code == 403
        assert client.get(URL).json()["version"]["rowCount"] == 6
        assert _search(client, "多螺絲")["total"] == 1
    # op1 屬於 WJ1，看不到 WJ2 的使用狀況；自己的廠沒有資料時字典照樣能查
    headers = {"X-QCM-Dataset": WJ2}
    assert client.get(f"{URL}/search", headers=headers).status_code == 403
    assert _search(client, "多螺絲")["items"][0]["usage"] is None


def test_usage_on_current_line(app_ctx, tmp_path):
    su = app_ctx(ADMIN)
    _send(su, ROWS)
    assert _search(su, "K00001")["items"][0]["usage"] is None  # 還沒有任何線
    assert _import(su, _minimal_workbook(tmp_path / "a.xlsx"), WJ2_FILE).status_code == 200
    result = _search(su, "K0000")
    by_no = {i["kpovNo"]: i["usage"] for i in result["items"]}
    assert result["dataset"] == WJ2
    assert by_no["K00006"] == []
    (use,) = by_no["K00001"]
    assert use["station"] == "鎖銅排" and use["equipmentCode"] == "OT20000001"
    assert use["kpovName"] == "浮鎖" and use["levelBaseline"] is not None


def _all_kpov(client) -> list[dict]:
    rows: list[dict] = []
    while True:
        page = len(rows) // 100 + 1
        body = client.get("/api/v1/kpov", params={"page": page, "pageSize": 100}).json()
        rows += body["items"]
        if not body["items"] or len(rows) >= body["total"]:
            return rows


@pytest.mark.skipif(not (MASTER.exists() and V1213.exists()), reason="需要 KPOV 總表與 1213")
def test_real_master_with_1213(app_ctx):
    su = app_ctx(ADMIN)
    assert _import(su, V1213, V1213.name).status_code == 200
    before = _all_kpov(su)

    res = _send(su, MASTER.read_bytes(), name=MASTER.name)
    assert res.status_code == 200, res.text
    assert res.json()["counts"]["added"] == 2679
    info = su.get(URL).json()
    assert info["version"]["label"] == "20260806 F00"
    assert len(info["processCategories"]) == 10
    assert _all_kpov(su) == before  # 各線資料不受影響

    found = {i["kpovNo"]: i["category"] for i in _search(su, "漏塗覆 散熱膏")["items"]}
    assert found["K00288"] == "人工線塗覆面積" and found["K00298"] == "自動線塗覆面積"

    # 1213 用到的每個編號都查得到，Level 與 KPOV 清單一致
    expected: dict[str, set] = {}
    for row in before:
        if row["kpovNo"]:
            expected.setdefault(row["kpovNo"], set()).add(
                (row["equipmentCode"], row["levelBaseline"], row["levelCurrent"])
            )
    assert len(expected) == 45
    for number, want in expected.items():
        (item,) = _search(su, number)["items"]
        got = {(u["equipmentCode"], u["levelBaseline"], u["levelCurrent"]) for u in item["usage"]}
        assert got == want, number
