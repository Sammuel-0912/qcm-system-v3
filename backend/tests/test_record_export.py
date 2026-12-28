"""維修紀錄／客訴下載 Excel（v2.58，spec §63）。"""

from __future__ import annotations

import io
from urllib.parse import unquote

import openpyxl
import pytest

from app.importer.mapping import EIGHT_D_FIELDS
from app.models import FactComplaint, FactRepair
from app.services import record_export as X
from tests.test_eight_d_edit import H, V1213, _all, _post, needs_1213
from tests.test_rbac import ADMIN, app_ctx  # noqa: F401


def test_columns_cover_all_eight_d_fields():
    fields = [f for _, cols in X.EIGHT_D for _, f, _ in cols]
    assert sorted(fields) == sorted(EIGHT_D_FIELDS)
    for model, basic in ((FactRepair, X.REPAIR_BASIC), (FactComplaint, X.COMPLAINT_BASIC)):
        assert all(f.startswith("@") or hasattr(model, f) for _, f, _ in [*basic, *X.MEASURES])


def _sheet(res):
    assert res.status_code == 200, res.text
    wb = openpyxl.load_workbook(io.BytesIO(res.content))
    assert len(wb.sheetnames) == 1
    ws = wb.active
    names = [c.value for c in ws[2]]
    return ws, names, [[c.value for c in row] for row in ws.iter_rows(min_row=3)]


@needs_1213
@pytest.mark.parametrize("kind", ["repairs", "complaints"])
def test_export_matches_list(app_ctx, kind):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    items = _all(su, f"/api/v1/{kind}")
    res = su.get(f"/api/v1/{kind}/export", headers=H)
    ws, names, rows = _sheet(res)
    title = "製程風險管理" if kind == "repairs" else "客訴案件管理"
    assert f"{title}_WJ1-DCS-PM1_" in unquote(res.headers["content-disposition"])
    # 全部筆數、順序同清單
    assert items and len(rows) == len(items)
    if kind == "repairs":
        assert len(items) > 10  # 超過清單一頁
    serial = names.index("序號" if kind == "repairs" else "產品序號")
    assert [r[serial] or None for r in rows] == [i["serialNo"] or None for i in items]
    assert [r[names.index("站別")] for r in rows] == [i["station"] for i in items]
    # 沒有等級歷程
    heads = [c.value for c in ws[1] if c.value] + names
    assert not any(w in h for h in heads for w in ("歷程", "基準", "現況"))
    # 篩選：站別
    station = items[0]["station"]
    want = [i for i in items if i["station"] == station]
    _, _, some = _sheet(su.get(f"/api/v1/{kind}/export", params={"station": station}, headers=H))
    assert len(some) == len(want)
    none = su.get(f"/api/v1/{kind}/export", params={"station": "沒有這站"}, headers=H)
    assert none.status_code == 404
    assert su.get(f"/api/v1/{kind}/export", headers={"X-QCM-Dataset": "WJ9-X-X"}).status_code >= 400


@needs_1213
def test_export_system_record_values(app_ctx):
    """系統新增的紀錄、8D 內容、廠區時間；「=」開頭的文字不變成公式。"""
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    k = su.get("/api/v1/records/form-options", headers=H).json()["kpovs"][0]
    body = {
        "kpovNo": k["kpovNo"], "equipmentCode": k["equipmentCode"], "serialNo": "EXPORT1",
        "testedAt": "2026-12-19T23:30:00+00:00", "defectDesc": "=1+1", "remark": "a\x0bb",
        "eightD": {"small_y_score_before": 8, "big_y_score_before": 8, "kpiv_foolproof_before": "X",
                   "kpiv_monitor_before": "無", "countermeasure": "加檔塊", "product_qty": 12},
    }
    assert su.post("/api/v1/repairs", json=body, headers=H).status_code == 201
    ws, names, rows = _sheet(su.get("/api/v1/repairs/export", params={"source": "system"}, headers=H))
    assert len(rows) == 1
    got = dict(zip(reversed(names), reversed(rows[0])))  # 同名欄取前面的（現狀）
    assert got["測試時間"].isoformat() == "2026-12-20T07:30:00"
    assert got["不良描述"] == "=1+1" and ws.cell(3, names.index("不良描述") + 1).data_type == "s"
    assert got["維修備註"] == "ab"
    assert (got["品質管控力"], got["x 管控等級"], got["管理解・判定"]) == ("Level 3", "F", "選填")
    assert got["對策內容"] == "加檔塊" and got["產品數量"] == 12
