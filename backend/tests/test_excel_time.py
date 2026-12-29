"""Excel 的時間是廠區時間（REQ-REC-09）：存 UTC、畫面與匯出顯示原本的時間、篩選與分月依廠區日期。

資料由本檔產生，不需要現場的 Excel。只有日期與剛好 08:00 的分辨方式見 services/site_time。
"""

from __future__ import annotations

import datetime as dt
import io
import re

import pytest
from openpyxl import Workbook, load_workbook
from openpyxl.utils import column_index_from_string

from app.importer import mapping as M
from app.importer.excel import _to_datetime
from tests.test_level3 import _image
from tests.test_rbac import ADMIN, XLSX, app_ctx  # noqa: F401  (app_ctx 為 fixture)

UTC = dt.timezone.utc
SITE = dt.timezone(dt.timedelta(hours=8))
H = {"X-QCM-Dataset": "WJ1-SIM-L1"}
KPOVS = [(f"K{i:05d}", f"OT{i:08d}") for i in range(1, 6)]
BAD, GOOD = "隨機稽查", "機器偵測可偵測出失效原因且預防失效模式發生"  # 7 分、2 分
D = dt.datetime


def _book(repairs=(), pcns=(), complaints=(), alarms=()) -> bytes:
    """repairs：(序號, 第幾個 KPOV, 測試時間, 其他欄位)；基準都是 Level 0，維修後 Level 3。"""
    wb = Workbook()
    ws = wb.active
    ws.title = "設備對應參考"
    ws.append(["站別", "屬性", "設備名稱", "設備ID"])
    for no, code in KPOVS:
        ws.append([f"站{no}", "CTP", f"站{no}", code])
    ws = wb.create_sheet("KPOV-by 站")
    ws.append(["屬性1", "站別", "KPOV", "KPOV 编号", "設備ID", "小y偵測度", "大Y偵測度"])
    for no, code in KPOVS:
        ws.append(["CTP", f"站{no}", f"不良{no}", no, code, 2, 2])
    ws = wb.create_sheet("修護報表")
    extra = ["改善時間", "緊急措施時間", "修復時間", "緊急措施", "改善措施"]
    ws.append(
        ["序號", "測試時間", "站別", "設備ID", "KPOV 编号", "小y偵測方式", "大y偵測方式",
         "小y偵測方式(變化後)", "大y偵測方式(變化後)", *extra]
    )
    for serial, k, tested, more in repairs:
        no, code = KPOVS[k]
        improved = [GOOD, GOOD] if "改善時間" in more else [None, None]
        rest = [more.get(c) for c in extra]
        ws.append([serial, tested, f"站{no}", code, no, BAD, BAD, *improved, *rest])
    if pcns:
        ws = wb.create_sheet("PCN 紀錄")
        axis = ["小y偵測方式", "大y偵測方式", "品控力等級"]
        ws.append(["切入時間", "內容", "影響站別", "設備ID", "KPOV", "KPOV 编号", *axis, *axis])
        for k, at in pcns:
            no, code = KPOVS[k]
            ws.append([at, "變更", f"站{no}", code, f"不良{no}", no, 2, 2, None, 2, 2, None])
    if complaints:
        ws = wb.create_sheet("客訴報表")
        for letter, label in M.COMPLAINT_HEADER_CHECKS.items():
            ws[f"{letter}5"] = label
        for i, label in enumerate(M.COMPLAINT_NAMED_COLUMNS):
            ws.cell(5, column_index_from_string("BA") + i, label)
        for row, (k, at, more) in enumerate(complaints, start=7):
            no, code = KPOVS[k]
            for letter, value in {
                "A": row - 6, "E": at, "F": "客戶甲", "H": "外觀", "AY": code, "AZ": no, **more
            }.items():
                ws[f"{letter}{row}"] = value
    if alarms:
        ws = wb.create_sheet("鎖附設備告警")
        ws.append(["設備代碼", "當次停頓時間", "停頓代碼", "報警內容"])
        for at in alarms:
            ws.append([KPOVS[0][1], at, "E01", "告警"])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _import(client, **book) -> dict:
    res = client.post(
        "/api/v1/import",
        files={"file": ("WJ1-SIM-L1-數據庫-1229.xlsx", _book(**book), XLSX)},
    )
    assert res.status_code == 200, res.text
    return res.json()


def _get(client, path: str, **params):
    res = client.get(f"/api/v1{path}", params=params, headers=H)
    assert res.status_code == 200, res.text
    return res.json()


def _repairs(client, **params) -> dict[str, dict]:
    return {r["serialNo"]: r for r in _get(client, "/repairs", pageSize=50, **params)["items"]}


def _history(client, k: int) -> dict:
    no, code = KPOVS[k]
    return _get(client, f"/kpov/{no}/{code}/history")


def _site(value: str) -> dt.datetime:
    return D.fromisoformat(value).astimezone(SITE).replace(tzinfo=None, microsecond=0)


@pytest.fixture()
def su(app_ctx):
    return app_ctx(ADMIN)


# --------------------------------------------------------------------------- 換算


@pytest.mark.parametrize(
    ("wall", "stored"),
    [
        ("2026-12-19 00:01", "2026-12-18T16:01:00+00:00"),
        ("2026-12-19 07:59", "2026-12-18T23:59:00+00:00"),
        ("2026-12-19 08:00", "2026-12-19T00:00:00.000001+00:00"),  # 和「只有日期」分得開
        ("2026-12-19 08:01", "2026-12-19T00:01:00+00:00"),
        ("2026-12-19 16:00", "2026-12-19T08:00:00+00:00"),
        ("2026-12-19 23:59", "2026-12-19T15:59:00+00:00"),
        ("2026-12-01 03:00", "2026-11-30T19:00:00+00:00"),
        ("2027-01-01 00:01", "2026-12-31T16:01:00+00:00"),
        ("2026-12-31 23:59", "2026-12-31T15:59:00+00:00"),
    ],
)
def test_site_time_to_utc(wall, stored):
    cell = D.fromisoformat(wall)
    for value in (cell, wall, wall.replace("-", "/"), wall.replace("-", ".") + ":00"):
        got = _to_datetime(value)
        assert got.isoformat() == stored

    from app.services.site_time import is_date_only, site_date

    assert not is_date_only(got) and site_date(got) == cell.date()
    # SQLite 讀回不帶時區，結果相同
    assert site_date(got.replace(tzinfo=None)) == cell.date()


def test_date_only_and_aware_values():
    from app.services.site_time import is_date_only, moment, site_date

    for value in (dt.date(2026, 12, 19), D(2026, 12, 19), "2026-12-19", "2026/12/19",
                  "2026.12.19", "2026-12-19 00:00:00"):
        got = _to_datetime(value)
        assert got.isoformat() == "2026-12-19T00:00:00+00:00"
        assert is_date_only(got) and site_date(got) == dt.date(2026, 12, 19)
        assert moment(got) == D(2026, 12, 19, tzinfo=SITE)  # 從廠區當天 00:00 算起
    # 已經帶時區的照它的時區換算
    assert _to_datetime(D(2026, 12, 19, 5, tzinfo=UTC)) == D(2026, 12, 19, 5, tzinfo=UTC)
    tokyo = dt.timezone(dt.timedelta(hours=9))
    assert _to_datetime(D(2026, 12, 19, 5, tzinfo=tokyo)) == D(2026, 12, 18, 20, tzinfo=UTC)
    assert _to_datetime("") is None and _to_datetime("看不懂") is None


# --------------------------------------------------------------------------- 畫面、匯出、篩選

WALLS = {
    "SN-0001": D(2026, 12, 19, 0, 1),
    "SN-0300": D(2026, 12, 19, 3, 0),
    "SN-0759": D(2026, 12, 19, 7, 59),
    "SN-0800": D(2026, 12, 19, 8, 0),
    "SN-1600": D(2026, 12, 19, 16, 0),
    "SN-2000": D(2026, 12, 19, 20, 0),
    "SN-2359": D(2026, 12, 19, 23, 59),
    "SN-MONTH": D(2026, 12, 1, 3, 0),
    "SN-PREV": D(2026, 11, 30, 20, 0),
}


def test_list_detail_export_and_filter_agree(su):
    rows = [(s, 0, at, {"修復時間": at, "緊急措施時間": at}) for s, at in WALLS.items()]
    rows += [("SN-DATE", 0, D(2026, 12, 19), {}), ("SN-TEXT", 0, "2026/12/19 20:00", {})]
    _import(su, repairs=rows)

    listed = _repairs(su)
    for serial, at in WALLS.items():
        detail = _get(su, f"/repairs/{listed[serial]['id']}")
        assert _site(listed[serial]["testedAt"]) == _site(detail["testedAt"]) == at
        assert _site(detail["repairedAt"]) == _site(detail["emergencyMeasureAt"]) == at
    assert _site(listed["SN-TEXT"]["testedAt"]) == D(2026, 12, 19, 20)
    assert listed["SN-DATE"]["testedAt"] == "2026-12-19T00:00:00+00:00"
    assert listed["SN-0800"]["testedAt"] != listed["SN-DATE"]["testedAt"]

    def days(day: str) -> set[str]:
        return set(_repairs(su, occurredFrom=day, occurredTo=day))

    on_19 = {s for s, at in WALLS.items() if at.date() == dt.date(2026, 12, 19)}
    assert days("2026-12-19") == on_19 | {"SN-DATE", "SN-TEXT"}
    assert days("2026-12-20") == days("2026-12-18") == set()
    assert days("2026-12-01") == {"SN-MONTH"} and days("2026-11-30") == {"SN-PREV"}

    res = su.get(
        "/api/v1/repairs/export",
        params={"occurredFrom": "2026-12-19", "occurredTo": "2026-12-19"},
        headers=H,
    )
    sheet = load_workbook(io.BytesIO(res.content)).active
    head = [c.value for c in sheet[2]]
    out = {r[head.index("序號")].value: r for r in sheet.iter_rows(min_row=3)}
    assert set(out) == on_19 | {"SN-DATE", "SN-TEXT"}
    tested, measure = head.index("測試時間"), head.index("緊急措施時間")
    for serial in on_19:
        shown = out[serial][tested].value.replace(microsecond=0)
        assert shown == WALLS[serial]
        assert out[serial][measure].value.date() == dt.date(2026, 12, 19)
    assert out["SN-0800"][tested].number_format == "yyyy-mm-dd hh:mm"
    assert out["SN-DATE"][tested].number_format == "yyyy-mm-dd"  # 不可顯示成 08:00
    assert out["SN-DATE"][tested].value == D(2026, 12, 19)


def test_trend_groups_by_site_day(su):
    _import(
        su,
        repairs=[
            ("SN-A", 0, D(2026, 11, 30, 20, 0), {}),
            ("SN-B", 1, D(2026, 12, 1, 3, 0), {}),
            ("SN-C", 2, D(2026, 1, 1, 3, 0), {}),
            ("SN-D", 3, D(2025, 12, 31, 20, 0), {}),
            ("SN-E", 4, D(2026, 12, 14, 3, 0), {}),  # 週一凌晨，屬於新的一週
        ],
    )

    def buckets(granularity):
        points = _get(su, "/trend", granularity=granularity)["points"]
        return {p["period"]: p["escalated"] for p in points}

    assert buckets("month") == {"2025-12": 1, "2026-01": 1, "2026-11": 1, "2026-12": 2}
    # 2025-12-31 與 2026-01-01 都在 2026 年第 1 週
    assert buckets("week") == {"2026-W01": 2, "2026-W49": 2, "2026-W51": 1}


def test_level3_last_change_and_alarm_month_use_site_day(su):
    from app.db import SessionLocal
    from app.models import FactAlarm

    _import(su, repairs=[("SN-A", 0, D(2026, 12, 1, 3, 0), {})], alarms=[D(2026, 12, 1, 3, 0)])
    changes = [i["lastChange"] for i in _get(su, "/level3")["items"]]
    assert [c["date"] for c in changes if c] == ["2026-12-01"]
    with SessionLocal() as session:
        assert [a.period for a in session.query(FactAlarm)] == ["202612"]


# --------------------------------------------------------------------------- 現況與近期


def test_repair_one_hour_ago_counts_now(su):
    ago = D.now(SITE).replace(tzinfo=None, second=0, microsecond=0) - dt.timedelta(hours=1)
    if ago.time() == dt.time.min:  # 剛好 00:00 會被當成只有日期
        ago += dt.timedelta(minutes=1)
    _import(su, repairs=[("SN-NOW", 0, ago, {})])
    assert _history(su, 0)["current"]["level"] == 3
    risk = _get(su, "/station-risk", window="day")["stations"]
    assert risk[KPOVS[0][1]]["repairs"] == 1
    assert _get(su, "/level-changes", window="day", kind="escalated")["total"] == 1
    assert _get(su, "/process/summary", window="day")["total"] == 1
    assert not _get(su, "/events")["items"][0]["planned"]
    assert len(_get(su, "/broadcast", window="day")["escalations"]) == 1


# --------------------------------------------------------------------------- 同一天的先後


@pytest.mark.parametrize("hour", [3, 8, 14])
def test_same_day_date_only_pcn_comes_before_repair(su, hour):
    """只填日期的 PCN 從當天 00:00 算起：變更先切入，之後才觀察到不良（spec §25）。"""
    _import(
        su,
        repairs=[("SN-A", 0, D(2026, 12, 10, hour, 0), {})],
        pcns=[(0, D(2026, 12, 10)), (1, D(2026, 12, 10))],
    )
    history = _history(su, 0)
    assert history["current"]["level"] == 3  # 不良在 PCN 之後
    assert history["events"][0]["levelBefore"] == 0


@pytest.mark.parametrize("hour", [3, 8, 14])
def test_improvement_dated_same_day_follows_its_own_repair(su, hour):
    _import(su, repairs=[("SN-A", 0, D(2026, 12, 10, hour, 0), {"改善時間": D(2026, 12, 10)})])
    history = _history(su, 0)
    assert [e["type"] for e in history["events"]] == ["DEGRADE", "IMPROVE"]
    assert history["current"]["level"] == 0


def test_timed_events_keep_wall_clock_order(su):
    _import(
        su,
        repairs=[
            ("SN-A", 0, D(2026, 12, 10, 3, 0), {}),
            ("SN-B", 1, D(2026, 12, 10, 14, 0), {}),
        ],
        pcns=[(0, D(2026, 12, 10, 9, 0)), (1, D(2026, 12, 10, 9, 0))],
    )
    assert _history(su, 0)["current"]["level"] == 0  # 03:00 不良，09:00 才變更
    assert _history(su, 1)["current"]["level"] == 3


# --------------------------------------------------------------------------- 系統新增與重複匯入


@pytest.mark.parametrize("clock", ["00:00", "03:00", "08:00", "20:00"])
def test_system_record_then_excel_has_no_time_difference(su, clock):
    _import(su)
    no, code = KPOVS[0]
    site = D.fromisoformat(f"2026-12-19T{clock}:00")
    sent = site.replace(tzinfo=SITE).astimezone(UTC).isoformat().replace("+00:00", ".000Z")
    form = {"serialNo": "SYS-0001", "testedAt": sent, "kpovNo": no, "equipmentCode": code,
            "emergencyMeasureAt": "2026-12-19", "smallYMethodAfter": BAD, "bigYMethodAfter": BAD}
    res = su.post("/api/v1/repairs", json=form, headers=H)
    assert res.status_code == 201, res.text
    _import(su, repairs=[("SYS-0001", 0, site, {"緊急措施時間": D(2026, 12, 19)})])
    row = _repairs(su)["SYS-0001"]
    record = _get(su, f"/repairs/{row['id']}")["record"]
    assert row["pending"] and _site(row["testedAt"]) == site
    times = ("tested_at", "emergency_measure_at", "repaired_at")
    assert [p for p in record["pending"] if p["field"] in times] == []
    # 時間真的不同時仍然要列出來，而且是廠區時間
    _import(su, repairs=[("SYS-0001", 0, D(2026, 12, 18, 8, 0), {})])
    row = _repairs(su)["SYS-0001"]
    pending = _get(su, f"/repairs/{row['id']}")["record"]["pending"]
    diff = next(p for p in pending if p["field"] == "tested_at")
    assert (diff["system"], diff["excel"]) == (f"2026-12-19 {clock}", "2026-12-18 08:00")


def test_import_twice_without_serial_keeps_one_and_its_8d(su):
    book = {
        "repairs": [(None, 0, D(2026, 12, 19, 8, 0), {}), (None, 1, D(2026, 12, 19, 3, 0), {}),
                    (None, 2, D(2026, 12, 19), {})]
    }
    _import(su, **book)
    rows = _get(su, "/repairs")["items"]
    assert len(rows) == 3
    for row in rows:
        res = su.put(
            f"/api/v1/repairs/{row['id']}/eight-d",
            json={"cause_occur": f"原因 {row['kpovNo']}"},
            headers=H,
        )
        assert res.status_code == 200, res.text
        assert res.json()["changed"]
        photo = su.post(
            f"/api/v1/repairs/{row['id']}/photos",
            data={"slot": "short"},
            files={"file": ("a.png", _image(), "image/png")},
            headers=H,
        )
        assert photo.status_code == 201, photo.text
    _import(su, **book)
    rows = _get(su, "/repairs")["items"]
    assert len(rows) == 3
    for row in rows:
        detail = _get(su, f"/repairs/{row['id']}")
        assert detail["eightDEdit"]["edited"] == ["cause_occur"], row["kpovNo"]
        assert len(detail["photos"]) == 1, row["kpovNo"]


# --------------------------------------------------------------------------- API 的時間欄


def test_every_time_field_has_a_timezone(su):
    more = {
        "改善時間": D(2026, 12, 19, 3, 0),
        "緊急措施時間": D(2026, 12, 19),
        "修復時間": D(2026, 12, 19, 9),
    }
    _import(
        su,
        repairs=[("SN-A", 0, D(2026, 12, 18, 3, 0), more)],
        pcns=[(0, D(2026, 12, 10))],
        complaints=[
            (0, D(2026, 12, 19), {"AH": D(2026, 12, 25), "AI": "2026/12/26",
                                 "BB": D(2026, 12, 19), "BC": D(2026, 12, 20, 3, 0)})
        ],
    )
    found: dict[str, set[str]] = {}

    def walk(value, path):
        if isinstance(value, dict):
            for key, item in value.items():
                walk(item, f"{path}.{key}")
        elif isinstance(value, list):
            for item in value:
                walk(item, path)
        elif isinstance(value, str) and re.match(r"^\d{4}-\d\d-\d\dT", value):
            found.setdefault(path, set()).add(value)

    repair = _get(su, "/repairs")["items"][0]["id"]
    complaint = _get(su, "/complaints")["items"][0]
    for path in ("/repairs", f"/repairs/{repair}", "/complaints", f"/complaints/{complaint['id']}",
                 "/kpov", "/events", "/level-changes?window=year&kind=improved", "/broadcast",
                 "/level-changes?window=year", "/process/summary", "/complaints/summary",
                 "/station-risk", "/level3", "/import/history", "/risk/priority",
                 "/overview/plants", "/check-monitor"):
        res = su.get(f"/api/v1{path}", headers=H)
        if res.status_code != 404:
            assert res.status_code == 200, (path, res.text)
            walk(res.json(), path)
    walk(_history(su, 0), "/history")
    assert len(found) > 20
    bad = {p: v for p, v in found.items() for t in v if D.fromisoformat(t).tzinfo is None}
    assert bad == {}
    # 只有日期的欄位，前 10 碼就是那一天
    assert complaint["complainedAt"] == "2026-12-19T00:00:00+00:00"
    assert complaint["plannedAt"][:10] == "2026-12-25" and complaint["doneAt"][:10] == "2026-12-26"
    assert complaint["plannedText"] == "2026-12-25"
    assert _site(complaint["improvementAt"]) == D(2026, 12, 20, 3)
