"""在系統上新增維修與客訴紀錄（v2.38，spec §43）。

- 系統新增的維修和 Excel 的一樣影響等級；刪除後恢復。
- 必填缺漏 422、同一筆已存在 409；新增者本人或管理者才能刪除、決定。
- 重新匯入後仍在；Excel 也出現同一筆時待決定（清單不重複），
  以系統為主之後不再詢問，以 Excel 為主則改用 Excel 那列並重算等級。
"""

from __future__ import annotations

import datetime as dt
import io

import openpyxl
import pytest

from tests.test_eight_d_edit import H, V1213, _all, _levels, _post
from tests.test_rbac import ADMIN, app_ctx  # noqa: F401  (app_ctx 為 fixture)

needs_1213 = pytest.mark.skipif(not V1213.exists(), reason="需要數據庫-1213")
TODAY = dt.date.today().isoformat()
YESTERDAY = (dt.date.today() - dt.timedelta(days=1)).isoformat()


def _users(su, app_ctx):
    for name in ("op1", "op2"):
        res = su.post(
            "/api/v1/users",
            json={"username": name, "displayName": name.upper(), "password": f"{name}-password", "plant": "WJ1"},
        )
        assert res.status_code in (200, 201), res.text
    return (
        app_ctx({"username": "op1", "password": "op1-password"}),
        app_ctx({"username": "op2", "password": "op2-password"}),
    )


def _list(client, path: str, **params) -> dict:
    return client.get(path, params={"pageSize": 50, **params}, headers=H).json()


def _without_complaint(raw: bytes, report_no: str) -> bytes:
    wb = openpyxl.load_workbook(io.BytesIO(raw))
    ws = next(s for s in wb.worksheets if "客訴" in s.title)
    for row in ws.iter_rows():
        if any(str(c.value).strip() == report_no for c in row if c.value is not None):
            ws.delete_rows(row[0].row)
            break
    else:
        raise AssertionError(report_no)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


@needs_1213
def test_create_repair_affects_levels_and_delete_restores(app_ctx):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    op1, op2 = _users(su, app_ctx)
    levels0 = _levels(su)
    options = op1.get("/api/v1/records/form-options", headers=H).json()
    scores = {m["name"]: m["score"] for m in options["methods"]}
    worst = max(scores, key=scores.get)
    kpov = next(
        k for k in options["kpovs"] if levels0.get((k["kpovNo"], k["equipmentCode"]), (3, 3))[1] != 3
    )
    key = (kpov["kpovNo"], kpov["equipmentCode"])

    # 必填缺漏
    res = op1.post("/api/v1/repairs", json={"serialNo": "", "testedAt": ""}, headers=H)
    assert res.status_code == 422
    assert {"serialNo", "testedAt", "kpov"} <= set(res.json()["detail"]["errors"])
    bad = {"serialNo": "SYS0001", "testedAt": TODAY, "kpovNo": kpov["kpovNo"],
           "equipmentCode": kpov["equipmentCode"], "smallYMethodAfter": "亂寫的方式"}
    assert op1.post("/api/v1/repairs", json=bad, headers=H).status_code == 422

    form = {
        "serialNo": "sys0001",
        "testedAt": f"{YESTERDAY}T08:30:00+08:00",
        "kpovNo": kpov["kpovNo"],
        "equipmentCode": kpov["equipmentCode"],
        "productModel": "測試機種",
        "defectDesc": "系統新增測試",
        "smallYMethodAfter": worst,
        "bigYMethodAfter": worst,
    }
    res = op1.post("/api/v1/repairs", json=form, headers=H)
    assert res.status_code == 201, res.text
    rid = res.json()["id"]
    levels1 = _levels(su)
    assert levels1[key][1] == 3  # 失效後兩個偵測方式都最差 → Level 3
    assert {k: v for k, v in levels1.items() if k != key} == {
        k: v for k, v in levels0.items() if k != key
    }

    listing = _list(op1, "/api/v1/repairs", source="system")
    assert listing["total"] == 1 and listing["sourceCounts"]["system"] == 1
    item = listing["items"][0]
    assert item["origin"] == "system" and item["serialNo"] == "SYS0001" and not item["pending"]
    assert item["station"] == kpov["station"]

    # 同一筆再新增 → 409，帶既有的 id
    dup = op1.post("/api/v1/repairs", json=form, headers=H)
    assert dup.status_code == 409 and dup.json()["detail"]["id"] == rid

    detail = op1.get(f"/api/v1/repairs/{rid}", headers=H).json()
    rec = detail["record"]
    assert rec["origin"] == "system" and rec["createdBy"] == "OP1" and rec["canDelete"]
    assert not rec["pending"] and detail["month"] == YESTERDAY[2:4] + YESTERDAY[5:7]
    assert detail["testedAt"].startswith(f"{YESTERDAY}T00:30")  # 當地 08:30 存成 UTC
    future = {**form, "serialNo": "SYS0002", "testedAt": f"{dt.date.today() + dt.timedelta(days=2)}T08:00:00+08:00"}
    assert "testedAt" in op1.post("/api/v1/repairs", json=future, headers=H).json()["detail"]["errors"]
    assert op2.get(f"/api/v1/repairs/{rid}", headers=H).json()["record"]["canDelete"] is False

    # 系統新增的 8D：直接寫進紀錄、Level 由偵測度算、不能還原成 Excel
    res = op1.put(
        f"/api/v1/repairs/{rid}/eight-d",
        json={"small_y_score_after": 3, "big_y_score_after": 3, "owner": "王"},
        headers=H,
    )
    assert res.status_code == 200 and res.json()["edit"]["system"]
    assert res.json()["edit"]["edited"] == [] and res.json()["edit"]["editedBy"] == "OP1"
    d = op1.get(f"/api/v1/repairs/{rid}", headers=H).json()["eightD"]
    assert d["after"]["level"] == 0 and d["measures"]["owner"] == "王"
    assert op1.delete(f"/api/v1/repairs/{rid}/eight-d/edit", headers=H).status_code == 409
    assert _levels(su)[key][1] == 3  # 8D 不影響等級

    # 重新匯入同一份 Excel：系統新增的維修留著
    _post(su, V1213.read_bytes())
    again = _list(op1, "/api/v1/repairs", source="system")["items"]
    assert len(again) == 1 and again[0]["serialNo"] == "SYS0001"
    rid = again[0]["id"]
    assert op1.get(f"/api/v1/repairs/{rid}", headers=H).json()["eightD"]["measures"]["owner"] == "王"
    assert _levels(su)[key][1] == 3

    # 刪除：別人不行、本人可以；刪後等級恢復
    assert op2.delete(f"/api/v1/repairs/{rid}", headers=H).status_code == 403
    excel_row = next(r for r in _all(su, "/api/v1/repairs") if r["origin"] == "excel")
    assert op1.delete(f"/api/v1/repairs/{excel_row['id']}", headers=H).status_code == 403
    assert op1.delete(f"/api/v1/repairs/{rid}", headers=H).status_code == 200
    assert _levels(su) == levels0


@needs_1213
def test_repair_duplicate_with_excel_pending_and_resolve(app_ctx):
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    op1, op2 = _users(su, app_ctx)
    levels0 = _levels(su)
    kpovs = {
        (k["kpovNo"], k["equipmentCode"])
        for k in op1.get("/api/v1/records/form-options", headers=H).json()["kpovs"]
    }
    rows = [r for r in _all(su, "/api/v1/repairs") if r["serialNo"] and (r["kpovNo"], r["equipmentCode"]) in kpovs]
    first = rows[0]
    second = next(r for r in rows if (r["kpovNo"], r["equipmentCode"]) != (first["kpovNo"], first["equipmentCode"]))
    originals = {r["id"]: su.get(f"/api/v1/repairs/{r['id']}", headers=H).json() for r in (first, second)}

    created = []
    for row in (first, second):
        # 管理者把 Excel 那筆刪掉，使用者在系統上新增同一筆（只填必填）
        assert su.delete(f"/api/v1/repairs/{row['id']}", headers=H).status_code == 200
        res = op1.post(
            "/api/v1/repairs",
            json={"serialNo": row["serialNo"], "testedAt": YESTERDAY, "kpovNo": row["kpovNo"],
                  "equipmentCode": row["equipmentCode"]},
            headers=H,
        )
        assert res.status_code == 201, res.text
        created.append(res.json()["id"])

    # Excel 又有這兩筆 → 保留系統那筆、待決定，清單不重複
    report = _post(su, raw)
    assert report["rowCounts"]["repairsPending"] == 2
    assert any("Excel 也有了" in w for w in report["warnings"])
    listing = _list(op1, "/api/v1/repairs", source="pending")
    assert listing["total"] == 2 and listing["sourceCounts"]["pending"] == 2
    same = [r for r in _all(su, "/api/v1/repairs") if (r["serialNo"], r["kpovNo"]) == (first["serialNo"], first["kpovNo"])]
    assert len(same) == 1 and same[0]["origin"] == "system" and same[0]["pending"]

    ids = {r["serialNo"] + r["kpovNo"]: r["id"] for r in listing["items"]}
    id1, id2 = ids[first["serialNo"] + first["kpovNo"]], ids[second["serialNo"] + second["kpovNo"]]
    rec = op1.get(f"/api/v1/repairs/{id1}", headers=H).json()["record"]
    assert rec["canResolve"] and rec["pending"]
    assert any(p["field"] == "tested_at" and p["section"] == "base" for p in rec["pending"])
    assert op2.post(f"/api/v1/repairs/{id1}/resolve", json={"use": "system"}, headers=H).status_code == 403
    assert op1.post(f"/api/v1/repairs/{id1}/resolve", json={"use": "maybe"}, headers=H).status_code == 422

    # 以系統為主：之後匯入不再詢問
    assert op1.post(f"/api/v1/repairs/{id1}/resolve", json={"use": "system"}, headers=H).status_code == 200
    # 以 Excel 為主：改用 Excel 那列，變回一般紀錄，等級重算
    assert op1.post(f"/api/v1/repairs/{id2}/resolve", json={"use": "excel"}, headers=H).status_code == 200
    d2 = su.get(f"/api/v1/repairs/{id2}", headers=H).json()
    o2 = originals[second["id"]]
    assert d2["record"]["origin"] == "excel" and not d2["record"]["pending"]
    for field in ("testedAt", "productModel", "defectDesc", "improvementAt"):
        assert d2[field] == o2[field], field
    key2 = (second["kpovNo"], second["equipmentCode"])
    assert _levels(su)[key2] == levels0[key2]
    assert op1.post(f"/api/v1/repairs/{id2}/resolve", json={"use": "excel"}, headers=H).status_code == 409

    report = _post(su, raw)
    assert "repairsPending" not in report["rowCounts"]
    assert any("已選擇以系統為主" in w for w in report["warnings"])
    assert _list(op1, "/api/v1/repairs", source="pending")["total"] == 0
    assert _list(op1, "/api/v1/repairs", source="system")["total"] == 1


@needs_1213
def test_create_complaint_close_rate_reimport_and_pending(app_ctx):
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    op1, op2 = _users(su, app_ctx)
    options = op1.get("/api/v1/records/form-options", headers=H).json()
    kpovs = {(k["kpovNo"], k["equipmentCode"]) for k in options["kpovs"]}
    rate0 = _list(op1, "/api/v1/complaints")["rate"]

    res = op1.post("/api/v1/complaints", json={"customer": " "}, headers=H)
    assert res.status_code == 422
    assert {"complainedAt", "customer", "kpov"} <= set(res.json()["detail"]["errors"])
    k = options["kpovs"][0]
    bad = {"complainedAt": TODAY, "customer": "客戶甲", "kpovNo": k["kpovNo"],
           "equipmentCode": k["equipmentCode"], "serialNo": "123"}
    assert "serialNo" in op1.post("/api/v1/complaints", json=bad, headers=H).json()["detail"]["errors"]

    form = {"complainedAt": TODAY, "customer": "客戶甲", "kpovNo": k["kpovNo"],
            "equipmentCode": k["equipmentCode"], "item": "外觀刮傷"}
    res = op1.post("/api/v1/complaints", json=form, headers=H)
    assert res.status_code == 201, res.text
    cid = res.json()["id"]
    listing = _list(op1, "/api/v1/complaints", source="system")
    assert listing["total"] == 1 and listing["items"][0]["customer"] == "客戶甲"
    assert _list(op1, "/api/v1/complaints")["rate"]["total"] == rate0["total"] + 1
    # 沒有 8D 編號也沒有產品序號：可以再新增一筆（以新增時間區分）
    res2 = op1.post("/api/v1/complaints", json=form, headers=H)
    assert res2.status_code == 201
    assert op1.delete(f"/api/v1/complaints/{res2.json()['id']}", headers=H).status_code == 200

    assert op1.put(f"/api/v1/complaints/{cid}/eight-d", json={"verdict": "OK"}, headers=H).status_code == 200
    assert _list(op1, "/api/v1/complaints")["rate"]["done"] == rate0["done"] + 1

    # 重新匯入：系統新增的客訴留著（含 8D）
    _post(su, raw)
    kept = _list(op1, "/api/v1/complaints", source="system")["items"]
    assert len(kept) == 1
    cid = kept[0]["id"]
    assert op1.get(f"/api/v1/complaints/{cid}", headers=H).json()["verdict"] == "OK"

    # Excel 的客訴不能從系統刪；系統新增的，別人不行、本人可以
    excel = next(c for c in _all(su, "/api/v1/complaints") if c["origin"] == "excel")
    assert su.delete(f"/api/v1/complaints/{excel['id']}", headers=H).status_code == 409
    assert op2.delete(f"/api/v1/complaints/{cid}", headers=H).status_code == 403
    assert op1.delete(f"/api/v1/complaints/{cid}", headers=H).status_code == 200

    # 和 Excel 重複：Excel 先拿掉一筆，系統新增同一筆，再匯入原檔 → 待決定 → 以 Excel 為主
    target = next(
        c for c in _all(su, "/api/v1/complaints")
        if (c["reportNo"] or c["serialNo"]) and (c["kpovNo"], c["equipmentCode"]) in kpovs
    )
    ident = {"reportNo": target["reportNo"]} if target["reportNo"] else {"serialNo": target["serialNo"]}
    original = su.get(f"/api/v1/complaints/{target['id']}", headers=H).json()
    _post(su, _without_complaint(raw, target["reportNo"] or target["serialNo"]))
    base = {"complainedAt": TODAY, "kpovNo": target["kpovNo"], "equipmentCode": target["equipmentCode"], **ident}
    res = op1.post("/api/v1/complaints", json={**base, "customer": "系統填的客戶"}, headers=H)
    assert res.status_code == 201, res.text
    dup = op1.post("/api/v1/complaints", json={**base, "customer": "x"}, headers=H)
    assert dup.status_code == 409
    report = _post(su, raw)
    assert report["rowCounts"]["complaintsPending"] == 1
    pend = _list(op1, "/api/v1/complaints", source="pending")["items"]
    assert len(pend) == 1 and pend[0]["customer"] == "系統填的客戶"
    same = [
        c for c in _all(su, "/api/v1/complaints")
        if (c["reportNo"], c["serialNo"], c["kpovNo"]) == (target["reportNo"], target["serialNo"], target["kpovNo"])
    ]
    assert len(same) == 1
    rec = op1.get(f"/api/v1/complaints/{pend[0]['id']}", headers=H).json()["record"]
    assert any(p["field"] == "customer" and p["excel"] == original["customer"] for p in rec["pending"])
    assert op1.post(f"/api/v1/complaints/{pend[0]['id']}/resolve", json={"use": "excel"}, headers=H).status_code == 200
    after = op1.get(f"/api/v1/complaints/{pend[0]['id']}", headers=H).json()
    assert after["customer"] == original["customer"] and after["record"]["origin"] == "excel"
    assert after["eightD"] == original["eightD"]
    # 變回 Excel 紀錄後，再匯入就是一般的客訴
    _post(su, raw)
    assert _list(op1, "/api/v1/complaints", source="system")["total"] == 0
    assert _list(op1, "/api/v1/complaints")["total"] == _list(su, "/api/v1/complaints")["total"]


@needs_1213
def test_create_with_eight_d_in_one_request(app_ctx):
    """全螢幕表單：基本資料與 8D 一次存；任一邊不合格就整筆不存（v2.42）。"""
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    k = su.get("/api/v1/records/form-options", headers=H).json()["kpovs"][0]
    base = {"kpovNo": k["kpovNo"], "equipmentCode": k["equipmentCode"]}
    repair = {**base, "serialNo": "FULL0001", "testedAt": f"{YESTERDAY}T08:30:00+08:00"}
    total = _list(su, "/api/v1/repairs")["total"]

    # 兩邊的錯誤一起回，8D 欄位有前綴；整筆不存
    bad = {**repair, "serialNo": "", "eightD": {"small_y_score_before": "11", "done_text": "待定"}}
    res = su.post("/api/v1/repairs", json=bad, headers=H)
    assert res.status_code == 422
    assert set(res.json()["detail"]["errors"]) == {
        "serialNo", "eightD.small_y_score_before", "eightD.done_text",
    }
    res = su.post("/api/v1/repairs", json={**repair, "eightD": {"done_text": "x"}}, headers=H)
    assert res.status_code == 422
    assert su.post("/api/v1/repairs", json={**repair, "eightD": "x"}, headers=H).status_code == 422
    assert _list(su, "/api/v1/repairs")["total"] == total

    form8 = {
        "small_y_score_before": "8", "big_y_score_before": "5", "small_y_score_after": "5",
        "big_y_score_after": "5", "kpiv_foolproof_before": "X", "countermeasure": "加檔塊",
        "planned_text": YESTERDAY, "done_text": YESTERDAY,
    }
    res = su.post("/api/v1/repairs", json={**repair, "countermeasure": "更換", "eightD": form8}, headers=H)
    assert res.status_code == 201, res.text
    d = su.get(f"/api/v1/repairs/{res.json()['id']}", headers=H).json()
    assert (d["eightD"]["before"]["level"], d["eightD"]["after"]["level"]) == (2, 0)
    assert d["eightD"]["measures"]["content"] == "加檔塊" and d["countermeasure"] == "更換"
    assert len(d["eightDEdit"]["log"]) == 1

    complaint = {**base, "complainedAt": TODAY, "customer": "客戶甲", "eightD": {"verdict": "OK"}}
    done = _list(su, "/api/v1/complaints")["rate"]["done"]
    res = su.post("/api/v1/complaints", json=complaint, headers=H)
    assert res.status_code == 201, res.text
    assert _list(su, "/api/v1/complaints")["rate"]["done"] == done + 1


@needs_1213
def test_repair_new_basic_fields_and_done_date_improves(app_ctx):
    """v2.48：基本資料新欄位；改善生效時間由改善對策的實際完成日帶出。"""
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    options = su.get("/api/v1/records/form-options", headers=H).json()
    scores = {m["name"]: m["score"] for m in options["methods"]}
    worst, best = max(scores, key=scores.get), min(scores, key=scores.get)
    k = options["kpovs"][0]
    key = (k["kpovNo"], k["equipmentCode"])
    fields = {
        "defectCode": "D01", "productDefectCode": "P02", "productDefectDesc": "外觀刮傷",
        "repairPartLocation": "C12", "responsibility": "製程", "defectCause": "治具磨損",
        "remark": "已複測",
    }
    form = {
        **fields, "serialNo": "NEW48A", "kpovNo": key[0], "equipmentCode": key[1],
        "testedAt": f"{YESTERDAY}T15:30:00+08:00", "repairedAt": f"{YESTERDAY}T14:00:00+08:00",
        "smallYMethodAfter": worst, "bigYMethodAfter": worst,
        "smallYMethodImproved": best, "bigYMethodImproved": best,
    }
    res = su.post("/api/v1/repairs", json=form, headers=H)
    assert res.status_code == 422
    assert set(res.json()["detail"]["errors"]) == {"repairedAt"}
    form["repairedAt"] = f"{YESTERDAY}T16:00:00+08:00"

    # 沒有實際完成日：停在失效後的 Level
    res = su.post("/api/v1/repairs", json=form, headers=H)
    assert res.status_code == 201, res.text
    d = su.get(f"/api/v1/repairs/{res.json()['id']}", headers=H).json()
    assert {f: d[f] for f in fields} == fields
    assert d["repairedAt"].startswith(f"{YESTERDAY}T08:00") and d["station"] == k["station"]
    assert d["improvementAt"] is None and _levels(su)[key][1] == 3
    assert su.delete(f"/api/v1/repairs/{d['id']}", headers=H).status_code == 200

    # 同一天完成：改善排在失效之後，Level 變成改善後
    pairs = {"countermeasure": "1. 換治具\n2. 加檔塊", "owner": "1. 甲\n2. 乙"}
    form["eightD"] = {**pairs, "done_text": YESTERDAY}
    res = su.post("/api/v1/repairs", json=form, headers=H)
    assert res.status_code == 201, res.text
    d = su.get(f"/api/v1/repairs/{res.json()['id']}", headers=H).json()
    assert d["improvementAt"] == d["testedAt"] and _levels(su)[key][1] == 0
    assert d["eightD"]["measures"]["content"] == pairs["countermeasure"]
    assert d["eightD"]["measures"]["owner"] == pairs["owner"]
