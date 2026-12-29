"""Excel 填寫檢查（v2.29，spec §34）：以小型合成的數據庫 Excel 驗證各項檢查。"""

from __future__ import annotations

import datetime as dt
import io

import openpyxl

from app.importer.excel import _to_datetime
from app.importer.precheck import precheck_workbook
from app.services import auth as A
from tests.test_rbac import ADMIN, app_ctx  # noqa: F401  (app_ctx 為 fixture)

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
NAME = "WJ8-MS-AT01-數據庫-1124.xlsx"
DICTIONARY = [
    ("未建立", 10),
    ("人工檢測(未證實可靠)", 8),
    ("機器偵測(已證實可靠)", 5),
    ("失效模式不會實際發生", 1),
]


def build(path, *, dictionary=True, shifted_check=True) -> None:
    recent = dt.datetime.now() - dt.timedelta(days=3)
    wb = openpyxl.Workbook()
    kpov = wb.active
    kpov.title = "KPOV-by 站"
    kpov.append(
        ["站別", "屬性1", "KPOV", "KPOV 编号", "設備ID", "小y偵測度", "大Y偵測度", "品控力等級"]
    )
    kpov.append(["組合", "CTP", "線圈放歪", "K01", "E1", 6, 6, "Level3"])  # 寫法不同不算不一致
    kpov.append(["組合", "CTP", "線圈放歪", "K01", "E2", 6, 6, "Level 3"])  # 同站第二台設備
    kpov.append(["點膠", "CTP", "漏膠", "K02", "E3", 6, 3, "level0"])  # 實際是 Level 2
    kpov.append(["點膠", "CTP", "鐵芯破", "K03", "E3", None, 3, None])  # 缺小y

    repair = wb.create_sheet("修護報表")
    header = [
        "序號",
        "測試時間",
        "站別",
        "設備ID",
        "KPOV 编号",
        "小y偵測方式",
        "大y偵測方式",
        "小y偵測方式(變化後)",
        "大y偵測方式(變化後)",
        "改善時間",
    ]
    repair.append(header)
    rows = [
        [
            "S1",
            recent,
            "組合",
            "E1",
            "K01",
            "人工檢測(未證實可靠)",
            "機器偵測(已證實可靠)",
            None,
            None,
            None,
        ],
        [
            "S2",
            recent,
            "點膠",
            "E3",
            "K02",
            "人工檢測（未證實可靠）",
            "未建立",
            "機器偵測(已證實可靠)",
            None,
            None,
        ],
        ["S3", None, "組合", "E9", "K01", "未建立", "未建立", None, None, None],
    ]
    for i, row in enumerate(rows):
        if dictionary and i < len(DICTIONARY):
            row = row + [None, *DICTIONARY[i]]
        repair.append(row)
    if dictionary:
        for name, score in DICTIONARY[len(rows) :]:
            repair.append([None] * (len(header) + 1) + [name, score])

    ref = wb.create_sheet("設備對應參考")
    ref.append(["站別", "屬性", "設備名稱", "設備ID"])
    for station, code in (("組合", "E1"), ("組合", "E2"), ("點膠", "E3")):
        ref.append([station, "CTP", f"{station}機", code])

    pcn = wb.create_sheet("PCN 紀錄")
    pcn.append(
        ["切入時間", "內容", "影響站別", "設備ID", "KPOV", "KPOV 编号"]
        + ["小y偵測方式", "大y偵測方式", "品控力等級"] * 2
    )
    pcn.append(
        [
            "2025.12.01",
            "導入自動線",
            "組合",
            "E1",
            "線圈放歪",
            "K01",
            8,
            8,
            "Level 3",
            5,
            5,
            "Level 0",
        ]
    )
    pcn.append(
        ["12月初", "改治具", "組合", "E2", "線圈放歪", "K01", 8, 8, "Level 3", 5, 5, "Level 0"]
    )

    check = wb.create_sheet("高風險項點檢")
    check.append(["站別", "屬性1", "KPOV", "KPOV 编号", "設備ID", "KPIV(x) 點檢內容", "點檢頻率"])
    data = ["組合", "CTP", "線圈放歪", "K01", "E1", "溫度", "1次/天"]
    check.append([None, *data] if shifted_check else data)
    wb.save(path)


def titles(result, level=None) -> list[str]:
    return [i["title"] for i in result["issues"] if level is None or i["level"] == level]


def issue(result, title_part: str) -> dict:
    return next(i for i in result["issues"] if title_part in i["title"])


def test_date_with_dots_is_parsed():
    assert _to_datetime("2025.12.01") == dt.datetime(2025, 12, 1, tzinfo=dt.timezone.utc)
    # 時分是廠區時間（UTC+8），存成 UTC
    assert _to_datetime("2025.12.01 08:30:00") == dt.datetime(
        2025, 12, 1, 0, 30, tzinfo=dt.timezone.utc
    )


def test_precheck_finds_missing_and_wrong_fields(tmp_path):
    path = tmp_path / NAME
    build(path)
    result = precheck_workbook(str(path), NAME)

    assert result["importable"] and result["dataset"] == "WJ8-MS-AT01"

    multi = issue(result, "掛在多台設備上")
    assert multi["level"] == "error" and multi["where"] == "第 3 列"
    assert "E1、E2" in multi["items"][0]

    mismatch = issue(result, "品控力等級與偵測度算出的不同")
    assert mismatch["where"] == "第 4 列"  # 第 2 列只差在寫法（Level3），不算
    assert issue(result, "偵測度空白")["where"] == "第 5 列"

    # 全形括號對不到字典；列號以 Excel 為準（表頭在第 1 列，資料從第 2 列起）
    method = issue(result, "人工檢測（未證實可靠）")
    assert method["level"] == "error" and method["where"] == "第 3 列"
    assert issue(result, "維修的 KPOV × 設備在 KPOV 庫找不到")["where"] == "第 4 列"
    assert issue(result, "測試時間空白")["where"] == "第 4 列"
    assert issue(result, "改善時間空白")["where"] == "第 3 列"

    # PCN：點分隔日期讀得到，「12月初」讀不到；E2 是因同站多台設備被略過
    pcn_time = issue(result, "切入時間空白或格式讀不到")
    assert pcn_time["where"] == "第 3 列" and "12月初" in pcn_time["items"][0]
    pcn_unmatched = issue(result, "PCN 的 KPOV × 設備")
    assert "同站多台設備" in pcn_unmatched["items"][0]

    shift = issue(result, "資料與表頭錯開了一欄")
    assert shift["sheet"] == "高風險項點檢" and "往右偏 1 欄" in shift["detail"]

    status = {f["key"]: f["status"] for f in result["features"]}
    assert status["history"] == "blocked" and status["check"] == "blocked"
    assert status["complaint_chart"] == "nodata"
    assert result["summary"]["error"] == len(titles(result, "error"))


def test_excel_without_dictionary_uses_fixed_one(tmp_path):
    """偵測方式字典全廠固定（系統內建），Excel 沒放字典照樣算得出等級事件。"""
    path = tmp_path / NAME
    build(path, dictionary=False, shifted_check=False)
    result = precheck_workbook(str(path), NAME)
    assert [d["method"] for d in result["dictionary"]][:2] == ["未建立", "隨機稽查"]
    assert len(result["dictionary"]) == 9
    assert not any("字典" in t for t in titles(result) if "人工檢測（" not in t)
    assert "資料與表頭錯開了一欄" not in titles(result)
    assert result["levelEvents"]["total"] > 0


def test_bad_filename_and_broken_file(tmp_path):
    path = tmp_path / "數據庫.xlsx"
    build(path)
    result = precheck_workbook(str(path), path.name)
    assert not result["importable"] and "檔名格式不對" in titles(result, "error")[0]


def test_check_api_does_not_touch_real_data(app_ctx, tmp_path):
    path = tmp_path / NAME
    build(path)
    anon = app_ctx()
    with path.open("rb") as fh:
        assert (
            anon.post("/api/v1/import/check", files={"file": (NAME, fh, XLSX)}).status_code == 401
        )

    su = app_ctx(ADMIN)
    created = su.post(
        "/api/v1/users",
        json={
            "username": "wj8op",
            "displayName": "WJ8 作業員",
            "password": "wj8-op-pass",
            "role": A.ROLE_USER,
            "plant": "WJ1",
        },
    )
    assert created.status_code == 201, created.text
    user = app_ctx({"username": "wj8op", "password": "wj8-op-pass"})  # 一般使用者也能檢查
    with path.open("rb") as fh:
        res = user.post("/api/v1/import/check", files={"file": (NAME, fh, XLSX)})
    assert res.status_code == 200, res.text
    assert res.json()["summary"]["error"] > 0
    assert su.get("/api/v1/import/history").json() == []  # 沒有產生任何匯入批次

    broken = user.post(
        "/api/v1/import/check", files={"file": (NAME, io.BytesIO(b"not excel"), XLSX)}
    )
    assert broken.status_code == 422
    assert (
        user.post(
            "/api/v1/import/check", files={"file": ("a.csv", io.BytesIO(b"x"), "text/csv")}
        ).status_code
        == 400
    )


def test_consecutive_checks_do_not_affect_each_other(tmp_path):
    """多條線輪流檢查：每次都是全新的暫存資料庫，後一份的結果與單獨檢查時完全相同。"""
    first = tmp_path / NAME
    build(first)
    second_name = "WJ7-MS-AT02-數據庫-1124.xlsx"
    second = tmp_path / second_name
    build(second, dictionary=False, shifted_check=False)

    def strip(r):
        return {k: v for k, v in r.items() if k != "checkedAt"}

    alone = strip(precheck_workbook(str(second), second_name))
    precheck_workbook(str(first), NAME)
    after_first = strip(precheck_workbook(str(second), second_name))
    assert after_first == alone
    assert after_first["dataset"] == "WJ7-MS-AT02"
    assert strip(precheck_workbook(str(first), NAME))["dataset"] == "WJ8-MS-AT01"
