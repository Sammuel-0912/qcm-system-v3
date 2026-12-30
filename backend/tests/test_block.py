"""1pcs 異常停線（Block，v2.66，spec §70）與維修短期、長期對策的修改。

- 不良發生前 Level 1／3 才 Block，Level 0／2 不會；沒選偵測方式的用 KPOV 當時的等級。
- 短期對策內容與執行日期都填才解除；清掉就回來；維修件數不變；不看期間。
- 對策修改重新匯入後還在、留修改紀錄、可還原；改善生效日期改了會重算等級。
"""

from __future__ import annotations

import datetime as dt
import io
from types import SimpleNamespace

import openpyxl
import pytest

from app.services.risk import _needs_focus
from tests.test_eight_d_edit import H, V1213, _all, _levels, _post
from tests.test_rbac import ADMIN, V1019, app_ctx, needs_data  # noqa: F401  (app_ctx 為 fixture)
from tests.test_record_create import YESTERDAY

needs_1213 = pytest.mark.skipif(not V1213.exists(), reason="需要數據庫-1213")


def _blocks(su, window="day") -> dict[int, dict]:
    alerts = su.get("/api/v1/broadcast", params={"window": window}, headers=H).json()["alerts"]
    return {a["repairId"]: a for a in alerts if a["kind"] == "block"}


def _station(su, code, window="year") -> dict:
    stations = su.get("/api/v1/station-risk", params={"window": window}, headers=H).json()["stations"]
    return stations.get(code, {"repairs": 0, "blocks": 0})


def _repairs(su) -> int:
    return su.get("/api/v1/repairs", params={"pageSize": 1}, headers=H).json()["total"]


def _clean_kpov(su, level: int) -> dict:
    """沒有維修過、現況等於基準的 KPOV。"""
    used = {(r["kpovNo"], r["equipmentCode"]) for r in _all(su, "/api/v1/repairs")}
    levels = _levels(su)
    options = su.get("/api/v1/records/form-options", headers=H).json()["kpovs"]
    return next(
        k for k in options
        if k["equipmentCode"] and (k["kpovNo"], k["equipmentCode"]) not in used
        and levels.get((k["kpovNo"], k["equipmentCode"])) == (level, level)
    )


def _create(su, kpov: dict, serial: str, **extra) -> int:
    form = {
        "serialNo": serial, "kpovNo": kpov["kpovNo"], "equipmentCode": kpov["equipmentCode"],
        "testedAt": f"{YESTERDAY}T15:30:00+08:00", **extra,
    }
    res = su.post("/api/v1/repairs", json=form, headers=H)
    assert res.status_code == 201, res.text
    return res.json()["id"]


def _save(su, rid: int, **form):
    return su.put(f"/api/v1/repairs/{rid}/eight-d", json=form, headers=H)


@needs_1213
def test_block_opens_and_closes(app_ctx):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    before = _blocks(su)
    methods = su.get("/api/v1/records/form-options", headers=H).json()["methods"]
    worst = max(methods, key=lambda m: m["score"])["name"]

    # 同一種結果（失效後變 Level 3）：看的是發生前的等級
    for level, blocked in ((0, False), (1, True), (2, False), (3, True)):
        kpov = _clean_kpov(su, level)
        code = kpov["equipmentCode"]
        old, total = _station(su, code), _repairs(su)
        rid = _create(su, kpov, f"BLOCK{level}", smallYMethodAfter=worst, bigYMethodAfter=worst)
        now = _station(su, code)
        assert (rid in _blocks(su)) is blocked, level
        assert now["blocks"] == old["blocks"] + blocked
        assert now["repairs"] == old["repairs"] + 1 and _repairs(su) == total + 1
        if blocked:
            alert = _blocks(su)[rid]
            assert (alert["level"], alert["kpovNo"], alert["serialNo"]) == (
                level, kpov["kpovNo"], f"BLOCK{level}",
            )
            # 只填一半不解除
            assert _save(su, rid, emergency_measure="加嚴全檢").status_code == 200
            assert rid in _blocks(su)
            assert _save(su, rid, emergency_measure="", emergency_measure_at=YESTERDAY).status_code == 200
            assert rid in _blocks(su)
            assert _save(su, rid, emergency_measure="加嚴全檢").status_code == 200
            assert rid not in _blocks(su)
            after = _station(su, code)
            assert after["blocks"] == old["blocks"] and after["repairs"] == old["repairs"] + 1
            assert _repairs(su) == total + 1
            # 清掉就回來；刪除維修就跟著消失
            assert _save(su, rid, emergency_measure_at="").status_code == 200
            assert rid in _blocks(su)
        assert su.delete(f"/api/v1/repairs/{rid}", headers=H).status_code in (200, 204)
    assert _blocks(su) == before

    # 沒選偵測方式（沒有等級事件）：用 KPOV 當時的等級；新增時就填好對策的不會 Block
    kpov = _clean_kpov(su, 1)
    rid = _create(su, kpov, "NOMETHOD")
    assert _blocks(su)[rid]["level"] == 1
    done = _create(su, kpov, "DONE1", emergencyMeasure="更換", emergencyMeasureAt=YESTERDAY)
    assert done not in _blocks(su)


@needs_1213
def test_block_ignores_period(app_ctx):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    kpov = _clean_kpov(su, 3)
    rid = _create(su, kpov, "OLD1", testedAt="2025-01-05T10:00:00+08:00")
    for window in ("day", "week", "month", "year"):
        assert rid in _blocks(su, window)
        assert _station(su, kpov["equipmentCode"], window)["blocks"] == 1
    # 重新匯入 Excel 後系統新增的維修還在，Block 也還在
    _post(su, V1213.read_bytes())
    assert "OLD1" in {a["serialNo"] for a in _blocks(su).values()}


@needs_data
def test_import_triggers_block(app_ctx):
    """Excel 匯入就判斷：每一筆 Block 都是 Level 1／3 且短期對策沒填完整。"""
    su = app_ctx(ADMIN)
    _post(su, V1019.read_bytes(), "WJ1-DCS-PM1-數據庫-1019.xlsx")
    blocks = _blocks(su)
    levels = _levels(su)
    for row in _all(su, "/api/v1/repairs"):
        d = su.get(f"/api/v1/repairs/{row['id']}", headers=H).json()
        filled = bool(d["emergencyMeasure"]) and bool(d["emergencyMeasureAt"])
        if row["id"] in blocks:
            assert not filled and blocks[row["id"]]["level"] in (1, 3)
        elif not filled and (d["kpovNo"], d["equipmentCode"]) in levels:
            base, _ = levels[(d["kpovNo"], d["equipmentCode"])]
            assert base in (0, 2) or su.get(
                "/api/v1/repairs", params={"kpovNo": d["kpovNo"], "pageSize": 1}, headers=H
            ).json()["total"] > 1


@needs_1213
def test_excel_measures_editable(app_ctx):
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    row = next(
        r for r in _all(su, "/api/v1/repairs")
        if (d := su.get(f"/api/v1/repairs/{r['id']}", headers=H).json())["emergencyMeasure"]
        and d["emergencyMeasureAt"] and d["improvementAt"]
    )
    keys = ("emergencyMeasure", "emergencyMeasureAt", "improvement", "improvementAt")

    def detail():
        again = next(
            r for r in _all(su, "/api/v1/repairs")
            if all(r[k] == row[k] for k in ("serialNo", "kpovNo", "equipmentCode"))
        )
        return su.get(f"/api/v1/repairs/{again['id']}", headers=H).json()

    excel = detail()
    levels = _levels(su)
    # 日期原樣送回不算修改
    same = {
        "emergency_measure": excel["emergencyMeasure"],
        "emergency_measure_at": excel["emergencyMeasureAt"][:10],
    }
    _save(su, excel["id"], **same)
    assert not {"emergency_measure", "emergency_measure_at"} & set(detail()["eightDEdit"]["edited"])

    new = {
        "emergency_measure": "系統改的短期", "emergency_measure_at": YESTERDAY,
        "improvement": "系統改的長期", "improvement_effective_at": "2099-12-31",
    }
    assert _save(su, excel["id"], **new).status_code == 200
    expect = ("系統改的短期", YESTERDAY, "系統改的長期", "2099-12-31")

    def values(d):
        return tuple((d[k] or "")[:10] if k.endswith("At") else d[k] for k in keys)

    assert values(detail()) == expect
    moved = _levels(su)
    _post(su, raw)
    out = detail()
    assert values(out) == expect and set(new) <= set(out["eightDEdit"]["edited"])
    assert _levels(su) == moved  # 重新匯入後等級也以系統改的日期算
    logged = {c["field"]: c["new"] for log in out["eightDEdit"]["log"] for c in log["changes"]}
    assert {k: logged[k] for k in new} == new

    # 表單沒帶對策欄位（舊版前端）不會洗掉
    assert _save(su, out["id"], cause_occur="測試").status_code == 200
    assert values(detail()) == expect

    # 還原回 Excel 的值與等級
    assert su.delete(f"/api/v1/repairs/{out['id']}/eight-d/edit", headers=H).status_code == 200
    assert {k: detail()[k] for k in keys} == {k: excel[k] for k in keys}
    assert _levels(su) == levels
    # 再匯入一次不會被算成內容有變
    assert _post(su, raw)["rowCounts"]["repairsUpdated"] == 0


@needs_1213
def test_measure_dates_validated_and_move_level(app_ctx):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    methods = su.get("/api/v1/records/form-options", headers=H).json()["methods"]
    worst = max(methods, key=lambda m: m["score"])["name"]
    best = min(methods, key=lambda m: m["score"])["name"]
    kpov = _clean_kpov(su, 1)
    key = (kpov["kpovNo"], kpov["equipmentCode"])
    rid = _create(
        su, kpov, "MOVE1", smallYMethodAfter=worst, bigYMethodAfter=worst,
        smallYMethodImproved=best, bigYMethodImproved=best,
    )
    assert _levels(su)[key][1] == 3
    res = _save(su, rid, emergency_measure_at="昨天", improvement_effective_at="1900-01-01")
    assert res.status_code == 422
    assert set(res.json()["detail"]["errors"]) == {"emergency_measure_at", "improvement_effective_at"}
    # 填上改善生效日期（同一天）→ 等級更新成改善後
    assert _save(su, rid, improvement="改治具", improvement_effective_at=YESTERDAY).status_code == 200
    assert _levels(su)[key][1] == 0
    assert _save(su, rid, improvement_effective_at="").status_code == 200
    assert _levels(su)[key][1] == 3


@needs_1213
def test_blank_measure_in_excel_blocks_on_import(app_ctx):
    """Excel 的緊急措施留空：不良前 Level 1／3 的匯入就 Block，0／2 的不會；補填再匯入就解除。"""
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    assert _blocks(su) == {}
    wb = openpyxl.load_workbook(io.BytesIO(raw))
    ws = next(w for w in wb.worksheets if "修護" in w.title or "维修" in w.title or "維修" in w.title)
    cell = next(
        c for row in ws.iter_rows(max_row=6) for c in row if str(c.value or "").strip() == "緊急措施"
    )
    for i in range(cell.row + 1, ws.max_row + 1):
        ws.cell(i, cell.column).value = None
    out = io.BytesIO()
    wb.save(out)
    _post(su, out.getvalue())
    blocks = _blocks(su)
    rows = {r["id"]: r for r in _all(su, "/api/v1/repairs")}
    assert 0 < len(blocks) < len(rows)
    # 和等級歷程記的「不良前」對帳
    from app.db import SessionLocal
    from app.models import FactLevelEvent

    with SessionLocal() as s:
        before = {
            e.repair_id: e.level_before
            for e in s.query(FactLevelEvent).filter(FactLevelEvent.event_type == "DEGRADE")
            if e.repair_id in rows
        }
    assert {i for i, level in before.items() if level in (1, 3)} <= set(blocks)
    assert not {i for i, level in before.items() if level in (0, 2)} & set(blocks)
    _post(su, raw)
    assert _blocks(su) == {}


def _overview(su, window="year") -> dict:
    res = su.get("/api/v1/overview", params={"path": "WJ1/DCS/PM1", "window": window}, headers=H)
    assert res.status_code == 200, res.text
    return res.json()


def _bubbles(su) -> list[dict]:
    return _overview(su)["bubbles"]


@needs_1213
def test_bubble_follows_block(app_ctx):
    """v2.67：Block 的 KPOV 一定在氣泡圖且排最前面；解除後只留 Level 3／惡化中的。"""
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    start = {b["key"] for b in _bubbles(su)}
    ids = {}
    for level in (0, 1, 2, 3):
        kpov = _clean_kpov(su, level)
        ids[level] = (_create(su, kpov, f"BUB{level}"), kpov["kpovNo"], kpov["equipmentCode"])
    bubbles = _bubbles(su)
    assert [b["blocked"] for b in bubbles] == [True, True] + [False] * (len(bubbles) - 2)
    assert {(b["kpovNo"], b["equipmentCode"], b["level"]) for b in bubbles[:2]} == {
        (*ids[1][1:], 1), (*ids[3][1:], 3),
    }
    assert len(bubbles) == len(start) + 1  # Level 3 原本就在，多的是 Level 1 那顆
    # 製程件數（v2.68）：Level 1／3 進來 +1，短期對策下完 -1，不看期間
    assert {_overview(su, w)["openRepairs"] for w in ("day", "week", "month", "year")} == {2}
    for left, level in ((1, 1), (0, 3)):
        assert _save(su, ids[level][0], emergency_measure="全檢").status_code == 200
        assert _overview(su)["openRepairs"] == left + 1
        assert _save(
            su, ids[level][0], emergency_measure="全檢", emergency_measure_at=YESTERDAY
        ).status_code == 200
        assert _overview(su)["openRepairs"] == left
    after = _bubbles(su)
    assert {b["key"] for b in after} == start and not any(b["blocked"] for b in after)


@needs_1213
def test_open_complaints_count(app_ctx):
    """客訴筆數（v2.68）：短期對策的內容、日期少一個就算，補齊再匯入就不算；不看期間。"""
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    rows = _all(su, "/api/v1/complaints")
    assert rows
    details = [su.get(f"/api/v1/complaints/{r['id']}", headers=H).json() for r in rows]
    start = sum(not (d["emergencyMeasure"] and d["emergencyMeasureAt"]) for d in details)
    assert _overview(su)["openComplaints"] == start
    wb = openpyxl.load_workbook(io.BytesIO(raw))
    ws = next(w for w in wb.worksheets if "客訴" in w.title or "客诉" in w.title)
    cell = next(
        c for row in ws.iter_rows(max_row=6) for c in row if str(c.value or "").strip() == "緊急措施"
    )
    for i in range(cell.row + 1, ws.max_row + 1):
        ws.cell(i, cell.column).value = None
    out = io.BytesIO()
    wb.save(out)
    _post(su, out.getvalue())
    assert {_overview(su, w)["openComplaints"] for w in ("day", "week", "month", "year")} == {len(rows)}
    _post(su, raw)
    assert _overview(su)["openComplaints"] == start < len(rows)


@needs_1213
def test_bubble_leaves_once_contained(app_ctx):
    """v2.69：維修把等級拉高的，短期對策內容、日期都填完泡泡就消失，不必等長期對策；清掉就回來。"""
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    methods = su.get("/api/v1/records/form-options", headers=H).json()["methods"]
    worst = max(methods, key=lambda m: m["score"])["name"]
    start = {b["key"] for b in _bubbles(su)}
    for level in (0, 1, 2, 3):
        kpov = _clean_kpov(su, level)
        target = (kpov["kpovNo"], kpov["equipmentCode"])

        def shown(target=target):
            return target in {(b["kpovNo"], b["equipmentCode"]) for b in _bubbles(su)}

        rid = _create(su, kpov, f"GONE{level}", smallYMethodAfter=worst, bigYMethodAfter=worst)
        after = _levels(su)[target]
        assert shown()
        assert _save(su, rid, emergency_measure="全檢").status_code == 200
        assert shown()  # 只填內容還不算
        done = {"emergency_measure": "全檢", "emergency_measure_at": YESTERDAY}
        assert _save(su, rid, **done).status_code == 200
        assert shown() == (level == 3)  # 原本就是 Level 3 的留著
        assert _levels(su)[target] == after  # 等級不受短期對策影響
        assert _save(su, rid, emergency_measure="").status_code == 200
        assert shown()
        assert _save(su, rid, **done).status_code == 200
    assert {b["key"] for b in _bubbles(su)} == start


def test_needs_focus_rules():
    """只有「短期對策已填完的維修失效」可以往回看；PCN 變差、更早還沒處理的失效都留著。"""
    now = dt.datetime(2026, 3, 1, tzinfo=dt.timezone.utc)

    def event(day, before, after, kind="DEGRADE", repair_id=None):
        return SimpleNamespace(
            effective_at=dt.datetime(2026, 1, day, tzinfo=dt.timezone.utc),
            event_type=kind, repair_id=repair_id, level_before=before, level_after=after,
        )

    def focus(base, *events, done=(1,)):
        current = events[-1].level_after
        return _needs_focus(
            SimpleNamespace(
                level_baseline=base, level_current=current,
                is_escalated_open=current > base, events=list(events),
            ), now, set(done),
        )

    assert not focus(1, event(1, 1, 3, repair_id=1))
    assert focus(1, event(1, 1, 3, repair_id=1), done=())
    assert focus(3, event(1, 3, 3, repair_id=1))
    assert focus(1, event(1, 1, 2, kind="PCN"))
    assert focus(1, event(1, 1, 2, kind="PCN"), event(2, 2, 3, repair_id=1))
    assert focus(1, event(1, 1, 3, repair_id=2), event(2, 3, 3, repair_id=1))
    assert not focus(1, event(1, 1, 3, repair_id=2), event(2, 3, 3, repair_id=1), done=(1, 2))
