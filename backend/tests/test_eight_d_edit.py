"""在系統上新增／修改 8D（v2.37，spec §42）：維修與客訴共用。

- 只把和 Excel 不同的欄位存成修改；品質管控力依偵測度自動算。
- 重新匯入後修改仍在（以系統修改為準）；Excel 改了同一欄也一樣；還原後回到 Excel 的值。
- 等級事件、總覽不受影響；完成率／結案率跟著實際完成時間、改善判定變。
"""

from __future__ import annotations

import io

import openpyxl
import pytest

from app.services import eight_d_edit as E
from app.services.eight_d_rules import DERIVED
from tests.test_rbac import ADMIN, ROOT, XLSX, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_repair_delete import _without_row

PM1 = "WJ1-DCS-PM1"
V1213 = ROOT / "WJ1-DCS-PM1-數據庫-1213.xlsx"
needs_1213 = pytest.mark.skipif(not V1213.exists(), reason="需要數據庫-1213")
H = {"X-QCM-Dataset": PM1}


def test_validate_scores_and_dates():
    ok = E.validate({"small_y_score_after": "3", "big_y_score_after": 8, "done_text": "2026-12-31"})
    assert ok["small_y_score_after"] == 3 and ok["big_y_score_after"] == 8
    assert ok["done_text"] == "2026-12-31" and ok["owner"] is None
    with pytest.raises(E.EightDInvalid) as err:
        E.validate({"small_y_score_after": 11, "big_y_score_before": "2.5", "planned_text": "下週", "done_text": "2026-02-30"})
    assert set(err.value.errors) == {"small_y_score_after", "big_y_score_before", "planned_text", "done_text"}
    # 多項對策的完成時間原文（1.2026/11/3 2.2026/7/30）照收
    assert E.validate({"planned_text": "1.2026/11/3 2.2026/7/30"})["planned_text"] == "1.2026/11/3 2.2026/7/30"
    # Excel 原本就是「待定」、分數 0：沒改就不擋（只檢查有改的欄位）
    src = {"done_text": "待定", "big_y_score_before": 0}
    ok = E.validate({"done_text": "待定", "big_y_score_before": "0", "owner": "王"}, src)
    assert ok["done_text"] == "待定" and ok["big_y_score_before"] == 0
    with pytest.raises(E.EightDInvalid):
        E.validate({"done_text": "下週"}, src)
    # 偵測度有改的那一側，Level 以 compute_level 重算；沒改的一側沿用 Excel
    src = {f: None for f in E.FIELDS} | {"level_before": 2, "small_y_score_after": 3, "big_y_score_after": 3, "level_after": 0}
    out = E.final_values(src, {"small_y_score_after": 8, "big_y_score_after": 8})
    assert out["level_after"] == 3 and out["level_before"] == 2


def test_validate_risk_fields():
    ok = E.validate({"product_qty": "120", "risk_done_text": "2026-12-31", "risk_range": " A~B "})
    assert ok["product_qty"] == 120 and ok["risk_range"] == "A~B"
    assert E.validate({"product_qty": 0})["product_qty"] == 0
    assert E.validate({"product_qty": ""})["product_qty"] is None
    for bad in ("-1", "1.5", "abc", "9999999999"):
        with pytest.raises(E.EightDInvalid) as err:
            E.validate({"product_qty": bad, "risk_done_text": "下週"})
        assert set(err.value.errors) == {"product_qty", "risk_done_text"}


RISK = {
    "risk_check": "已排查庫存", "risk_verdict": "高", "risk_range": "2026/12/01～12/10",
    "product_qty": "0", "risk_assessment": "影響範圍小", "risk_action": "全檢",
    "risk_done_text": "2026-12-20",
}


@needs_1213
@pytest.mark.parametrize("kind", ["repairs", "complaints"])
def test_risk_fields_survive_reimport(app_ctx, kind):
    """v2.49：風險欄位只在系統上填，重新匯入後還在；不影響完成時間。"""
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    row = next(r for r in _all(su, f"/api/v1/{kind}") if r["kpovNo"])
    detail = su.get(f"/api/v1/{kind}/{row['id']}", headers=H).json()
    res = su.put(f"/api/v1/{kind}/{row['id']}/eight-d", json={**_form(detail), **RISK}, headers=H)
    assert res.status_code == 200, res.text
    report = _post(su, raw)
    assert report["rowCounts"]["eightDEdits"] == 1
    again = next(
        r for r in _all(su, f"/api/v1/{kind}")
        if (r["serialNo"], r["kpovNo"], r["equipmentCode"], r.get("reportNo"))
        == (row["serialNo"], row["kpovNo"], row["equipmentCode"], row.get("reportNo"))
    )
    out = su.get(f"/api/v1/{kind}/{again['id']}", headers=H).json()
    assert {k: str(v) for k, v in _form(out).items() if k in RISK} == RISK
    # 維修存檔時會一併補上自動判定（v2.64）；客訴不會
    extra = set(out["eightDEdit"]["edited"]) - set(RISK)
    assert set(RISK) <= set(out["eightDEdit"]["edited"])
    assert extra <= (set(DERIVED) if kind == "repairs" else set())
    if detail["eightD"]:
        judged = ("mgmtVerdict", "effectiveness") if kind == "repairs" else ()
        now, old = ({k: v for k, v in x["eightD"]["measures"].items() if k not in judged} for x in (out, detail))
        assert now == old


def _post(su, raw: bytes, name: str = f"{PM1}-數據庫-1213.xlsx"):
    res = su.post("/api/v1/import", files={"file": (name, raw, XLSX)})
    assert res.status_code == 200, res.text
    return res.json()["report"]


def _all(su, path: str) -> list[dict]:
    out, page = [], 1
    while True:
        res = su.get(path, params={"pageSize": 50, "page": page}, headers=H).json()
        out += res["items"]
        if len(out) >= res["total"] or not res["items"]:
            return out
        page += 1


def _levels(su) -> dict:
    items = su.get("/api/v1/kpov", params={"pageSize": 500}, headers=H).json()["items"]
    return {(k["kpovNo"], k["equipmentCode"]): (k["levelBaseline"], k["levelCurrent"]) for k in items}


def _find(items: list[dict], serial: str | None, kpov: str) -> dict:
    return next(r for r in items if r.get("serialNo") == serial and r["kpovNo"] == kpov)


def _form(detail: dict) -> dict:
    """把明細的 8D 換回表單欄位（模擬前端打開編輯後原樣送出）。"""
    d = detail["eightD"]
    if d is None:
        return {}
    side = lambda s, kpov, item: {  # noqa: E731
        f"big_y_item_{s}" if s == "after" else "big_y_item_before": d[s]["bigY"]["item"],
        f"big_y_method_{s}": d[s]["bigY"]["method"],
        f"big_y_score_{s}": d[s]["bigY"]["score"],
        kpov: d[s]["smallY"]["kpov"],
        f"small_y_method_{s}": d[s]["smallY"]["method"],
        f"small_y_score_{s}": d[s]["smallY"]["score"],
        f"kpiv_factor_{s}": d[s]["kpiv"]["factor"],
        f"kpiv_foolproof_{s}": d[s]["kpiv"]["foolproof"],
        f"kpiv_foolproof_desc_{s}": d[s]["kpiv"]["foolproofDesc"],
        f"kpiv_monitor_{s}": d[s]["kpiv"]["monitor"],
        f"kpiv_monitor_desc_{s}": d[s]["kpiv"]["monitorDesc"],
        f"kpiv_level_{s}": d[s]["kpiv"]["level"],
    }
    m = d["measures"]
    return {
        "process_unit": d["processUnit"],
        **side("before", "product_kpov", "big_y_item_before"),
        **side("after", "product_kpov_after", "big_y_item_after"),
        "cause_occur": d["causes"]["occur"],
        "cause_escape": d["causes"]["escape"],
        "risk_check": d["risk"]["check"],
        "risk_verdict": d["risk"]["verdict"],
        "risk_range": d["risk"]["range"],
        "product_qty": d["risk"]["productQty"],
        "risk_assessment": d["risk"]["assessment"],
        "risk_action": d["risk"]["action"],
        "risk_done_text": d["risk"]["doneText"],
        "mgmt_verdict": m["mgmtVerdict"],
        "mgmt_measure": m["mgmt"],
        "tech_ccsc_interception": m["tech"]["ccscInterception"],
        "tech_kpov_design_elimination": m["tech"]["kpovDesignElimination"],
        "tech_kpov_interception": m["tech"]["kpovInterception"],
        "tech_kpiv_foolproof": m["tech"]["kpivFoolproof"],
        "tech_kpiv_smart": m["tech"]["kpivSmart"],
        "countermeasure": m["content"],
        "owner": m["owner"],
        "planned_text": m["plannedText"],
        "done_text": m["doneText"],
        "effectiveness": m["effectiveness"],
        "verdict": d["verdict"],
    }


def _set_cell(raw: bytes, sheet_word: str, serial: str, header_word: str, value) -> bytes:
    """在指定工作表找到含 serial 的列，把表頭含 header_word 的欄改成 value。"""
    wb = openpyxl.load_workbook(io.BytesIO(raw))
    ws = next(s for s in wb.worksheets if sheet_word in s.title)
    col = None
    for row in ws.iter_rows(max_row=8):
        for c in row:
            if c.value and header_word in str(c.value).replace("\n", ""):
                col = c.column
    assert col, header_word
    for row in ws.iter_rows():
        if any(str(c.value).strip() == serial for c in row if c.value is not None):
            ws.cell(row=row[0].row, column=col, value=value)
            break
    else:
        raise AssertionError(serial)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


@needs_1213
def test_repair_eight_d_edit_survives_reimport(app_ctx):
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    levels = _levels(su)
    repairs = _all(su, "/api/v1/repairs")
    rate0 = su.get("/api/v1/repairs", headers=H).json()["rate"]
    # 挑一筆有 8D 的維修；已完成的就清掉實際完成時間，未完成的就補上
    target = None
    for r in repairs:
        d = su.get(f"/api/v1/repairs/{r['id']}", headers=H).json()
        if d["eightD"] and r["serialNo"]:
            target = d
            break
    assert target, "1213 應有 8D"
    was_done = target["eightD"]["measures"]["doneAt"] is not None
    new_done = None if was_done else "2026-12-31"
    serial, kpov = target["serialNo"], target["kpovNo"]
    assert target["eightDEdit"] == {"edited": [], "editedBy": None, "editedAt": None, "log": [], "system": False}

    form = _form(target)
    # 原樣送出：第一次只補自動判定（v2.64），之後沒有變動
    su.put(f"/api/v1/repairs/{target['id']}/eight-d", json=form, headers=H)
    judged = su.get(f"/api/v1/repairs/{target['id']}", headers=H).json()
    assert set(judged["eightDEdit"]["edited"]) <= set(DERIVED)
    first = len(judged["eightDEdit"]["log"])
    form = _form(judged)
    res = su.put(f"/api/v1/repairs/{target['id']}/eight-d", json=form, headers=H)
    assert res.status_code == 200 and res.json()["changed"] is False
    # 不合格
    bad = su.put(f"/api/v1/repairs/{target['id']}/eight-d", json={**form, "big_y_score_after": 11}, headers=H)
    assert bad.status_code == 422 and "big_y_score_after" in bad.json()["detail"]["errors"]

    form.update(countermeasure="系統上補的對策", small_y_score_after=8, big_y_score_after=8, done_text=new_done)
    res = su.put(f"/api/v1/repairs/{target['id']}/eight-d", json=form, headers=H)
    assert res.status_code == 200 and res.json()["changed"] is True
    d = su.get(f"/api/v1/repairs/{target['id']}", headers=H).json()
    assert d["eightD"]["measures"]["content"] == "系統上補的對策"
    assert d["eightD"]["after"]["level"] == 3  # 8／8 → Level 3，自動算
    assert (d["eightD"]["measures"]["doneAt"] is None) if was_done else d["eightD"]["measures"]["doneAt"].startswith("2026-12-31")
    edit = d["eightDEdit"]
    assert {"countermeasure", "small_y_score_after", "big_y_score_after", "done_text", "level_after"} <= set(edit["edited"])
    assert edit["editedBy"] and len(edit["log"]) == first + 1 and edit["log"][0]["action"] == "save"
    # 完成率跟著變；等級事件、總覽不變
    assert su.get("/api/v1/repairs", headers=H).json()["rate"]["done"] == rate0["done"] + (-1 if was_done else 1)
    assert _levels(su) == levels

    # 重新匯入同一份：修改仍在，維修不會被算成「內容有變」
    report = _post(su, raw)
    assert report["rowCounts"]["eightDEdits"] == 1
    assert report["rowCounts"]["repairsUpdated"] == 0
    again = _find(_all(su, "/api/v1/repairs"), serial, kpov)
    d = su.get(f"/api/v1/repairs/{again['id']}", headers=H).json()
    assert d["eightD"]["measures"]["content"] == "系統上補的對策" and d["eightD"]["after"]["level"] == 3
    assert _levels(su) == levels

    # Excel 改了同一欄：仍以系統修改為準；還原後回到新的 Excel 值
    changed = _set_cell(raw, "修護", serial, "改善對策總結", "Excel 新寫的對策")
    _post(su, changed)
    again = _find(_all(su, "/api/v1/repairs"), serial, kpov)
    d = su.get(f"/api/v1/repairs/{again['id']}", headers=H).json()
    assert d["eightD"]["measures"]["content"] == "系統上補的對策"
    res = su.delete(f"/api/v1/repairs/{again['id']}/eight-d/edit", headers=H)
    assert res.status_code == 200
    d = su.get(f"/api/v1/repairs/{again['id']}", headers=H).json()
    assert d["eightD"]["measures"]["content"] == "Excel 新寫的對策"
    # openpyxl 另存會丟掉公式的快取值，所以這裡不比 Level 原值，只確認不再是系統算的 8／8 → 3
    assert d["eightD"]["after"]["level"] != 3 or target["eightD"]["after"]["level"] == 3
    assert d["eightDEdit"]["edited"] == [] and [x["action"] for x in d["eightDEdit"]["log"]] == ["revert", "save"] + ["save"] * first
    assert su.delete(f"/api/v1/repairs/{again['id']}/eight-d/edit", headers=H).status_code == 409
    assert su.get("/api/v1/repairs", headers=H).json()["rate"]["done"] == rate0["done"]

    # 改過的維修被刪掉、新檔也沒有這一列：修改保留並提出警告
    su.put(f"/api/v1/repairs/{again['id']}/eight-d", json={**_form(d), "owner": "測試責任人"}, headers=H)
    assert su.delete(f"/api/v1/repairs/{again['id']}", headers=H).status_code == 200
    report = _post(su, _without_row(changed, serial, kpov))
    assert any("找不到" in w and serial in w for w in report["warnings"])


@needs_1213
def test_complaint_eight_d_edit_and_close_rate(app_ctx):
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    complaints = _all(su, "/api/v1/complaints")
    assert complaints, "1213 應有客訴"
    c = complaints[0]
    rate0 = su.get("/api/v1/complaints", headers=H).json()["rate"]
    d = su.get(f"/api/v1/complaints/{c['id']}", headers=H).json()
    form = _form(d) or {}
    new_verdict = "NG" if (form.get("verdict") or "").upper() == "OK" else "OK"
    res = su.put(
        f"/api/v1/complaints/{c['id']}/eight-d",
        json={**form, "verdict": new_verdict, "small_y_score_before": 2, "big_y_score_before": 9},
        headers=H,
    )
    assert res.status_code == 200 and res.json()["changed"] is True
    d = su.get(f"/api/v1/complaints/{c['id']}", headers=H).json()
    assert d["eightD"]["verdict"] == new_verdict and d["eightD"]["before"]["level"] == 1
    assert "verdict" in d["eightDEdit"]["edited"] and "level_before" in d["eightDEdit"]["edited"]
    delta = 1 if new_verdict == "OK" else -1
    assert su.get("/api/v1/complaints", headers=H).json()["rate"]["done"] == rate0["done"] + delta

    # 客訴每次整份換新：重新匯入後仍以系統修改為準
    report = _post(su, raw)
    assert report["rowCounts"]["eightDEdits"] == 1
    c2 = _all(su, "/api/v1/complaints")[0]
    d = su.get(f"/api/v1/complaints/{c2['id']}", headers=H).json()
    assert d["eightD"]["verdict"] == new_verdict and d["eightD"]["before"]["level"] == 1
    assert su.delete(f"/api/v1/complaints/{c2['id']}/eight-d/edit", headers=H).status_code == 200
    assert su.get("/api/v1/complaints", headers=H).json()["rate"]["done"] == rate0["done"]


@needs_1213
def test_user_can_edit_and_other_dataset_cannot(app_ctx):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    r = _all(su, "/api/v1/repairs")[0]
    # 別條線看不到這筆（404）
    other = su.put(f"/api/v1/repairs/{r['id']}/eight-d", json={"owner": "x"}, headers={"X-QCM-Dataset": "WJ1-DCS-PM2"})
    assert other.status_code in (403, 404)
    assert su.put("/api/v1/repairs/999999/eight-d", json={}, headers=H).status_code == 404
