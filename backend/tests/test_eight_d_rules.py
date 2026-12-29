"""系統新增的維修：8D 判定公式（v2.57，spec §62）。"""

from __future__ import annotations

import pytest

from app.services import eight_d_edit as E
from app.services import eight_d_rules as R
from app.services.level import compute_level
from tests.test_eight_d_edit import H, V1213, _all, _form, _post, needs_1213
from tests.test_rbac import ADMIN, app_ctx  # noqa: F401


def test_formulas_match_excel():
    grid = {("V", "智能"): "A", ("V", "人工"): "B", ("V", "無"): "C", ("X", "智能"): "D", ("X", "人工"): "E", ("X", "無"): "F"}
    assert {k: R.x_level(*k) for k in grid} == grid
    assert R.x_level("X", None) is None and R.x_level(None, "無") is None
    # 管理解：只有 Level 3 且 E、F 是選填
    optional = {(lv, x) for lv in range(4) for x in "ABCDEF" if R.mgmt_verdict(lv, x) == "選填"}
    assert optional == {(3, "E"), (3, "F")}
    # 改善判定：只有 Level 3 且 C、E、F 是 NG
    ng = {(lv, x) for lv in range(4) for x in "ABCDEF" if R.improve_verdict(lv, x) == "NG"}
    assert ng == {(3, "C"), (3, "E"), (3, "F")}
    assert R.mgmt_verdict(None, "F") is None and R.improve_verdict(3, None) is None
    # 有效性：選填要有任一技術解；必填要有管理對策
    none = [None] * 5
    assert R.effectiveness("選填", "有管理對策", none) == "NG"
    assert all(R.effectiveness("選填", None, [*none[:i], "x", *none[i + 1:]]) == "OK" for i in range(5))
    assert R.effectiveness("必填", None, ["x"] * 5) == "NG"
    assert R.effectiveness("必填", "x", none) == "OK"
    assert R.effectiveness("必填", "  ", none) == "NG" and R.effectiveness(None, "x", none) is None
    # 1228 表單第 8 列：O=7、L=10、X／無，只填對策內容 → Level 3、F、選填、NG
    assert compute_level(7, 10) == 3 and R.mgmt_verdict(3, "F") == "選填"


@needs_1213
@pytest.mark.parametrize("how", ["create", "edit"])
def test_system_repair_is_judged_by_formula(app_ctx, how):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    k = su.get("/api/v1/records/form-options", headers=H).json()["kpovs"][0]
    body = {"kpovNo": k["kpovNo"], "equipmentCode": k["equipmentCode"], "serialNo": "RULE1", "testedAt": "2026-12-20T08:30:00+08:00"}
    form = {
        "small_y_score_before": 8, "big_y_score_before": 8, "kpiv_foolproof_before": "X", "kpiv_monitor_before": "人工",
        "small_y_score_after": 8, "big_y_score_after": 8, "kpiv_foolproof_after": "V", "kpiv_monitor_after": "無",
        "mgmt_measure": "只填管理對策",
        # 手填的判定不採用
        "kpiv_level_before": "A", "mgmt_verdict": "必填", "effectiveness": "OK", "verdict": "OK",
    }
    res = su.post("/api/v1/repairs", json=body | ({"eightD": form} if how == "create" else {}), headers=H)
    assert res.status_code == 201, res.text
    url = f"/api/v1/repairs/{res.json()['id']}"
    if how == "edit":
        assert su.put(f"{url}/eight-d", json=form, headers=H).status_code == 200

    def judged():
        d = su.get(url, headers=H).json()["eightD"]
        return (d["before"]["kpiv"]["level"], d["measures"]["mgmtVerdict"], d["measures"]["effectiveness"],
                d["after"]["kpiv"]["level"], d["verdict"])

    assert judged() == ("E", "選填", "NG", "C", "NG")
    su.put(f"{url}/eight-d", json={**_form(su.get(url, headers=H).json()), "tech_kpiv_smart": "加 CCD", "small_y_score_after": 3}, headers=H)
    assert judged() == ("E", "選填", "OK", "C", "OK")
    # 清掉監控方式：算不出來就空白
    su.put(f"{url}/eight-d", json={**_form(su.get(url, headers=H).json()), "kpiv_monitor_before": ""}, headers=H)
    assert judged() == (None, None, None, "C", "OK")


@needs_1213
def test_excel_repair_is_judged_like_system(app_ctx):
    """v2.64：Excel 匯入的維修，儲存 8D 時也由公式判定；手填的不採用，還原後回到 Excel 的值。"""
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    for r in _all(su, "/api/v1/repairs"):
        d = su.get(f"/api/v1/repairs/{r['id']}", headers=H).json()
        if r["serialNo"] and d["eightD"] and not d["eightD"]["before"]["kpiv"]["monitor"]:
            break
    url = f"/api/v1/repairs/{r['id']}"
    original = d["eightD"]

    def verdicts():
        d = su.get(url, headers=H).json()["eightD"]
        return d["measures"]["mgmtVerdict"], d["measures"]["effectiveness"], d["verdict"]

    # 沒有監控方式，Level 2 → 必填；改善後 Level 0 → OK
    form = {**_form(d), "small_y_score_before": 8, "big_y_score_before": 5, "small_y_score_after": 3,
            "big_y_score_after": 5, "mgmt_measure": "流程優化", "mgmt_verdict": "選填", "verdict": "NG"}
    assert su.put(f"{url}/eight-d", json=form, headers=H).status_code == 200
    assert verdicts() == ("必填", "OK", "OK")
    # 再存一次沒有變動；重新匯入後仍在
    assert su.put(f"{url}/eight-d", json=_form(su.get(url, headers=H).json()), headers=H).json()["changed"] is False
    _post(su, raw)
    again = next(x for x in _all(su, "/api/v1/repairs") if x["serialNo"] == r["serialNo"] and x["kpovNo"] == r["kpovNo"])
    url = f"/api/v1/repairs/{again['id']}"
    assert verdicts() == ("必填", "OK", "OK")
    # Level 3：沒有監控方式判不出來；補上人工 → 選填，沒有技術解 → NG
    form = {**_form(su.get(url, headers=H).json()), "big_y_score_before": 8, "kpiv_foolproof_before": "X"}
    su.put(f"{url}/eight-d", json=form, headers=H)
    assert verdicts() == (None, None, "OK")
    su.put(f"{url}/eight-d", json={**form, "kpiv_monitor_before": "人工", "tech_kpiv_smart": ""}, headers=H)
    assert verdicts()[0] == "選填"
    assert su.delete(f"{url}/eight-d/edit", headers=H).status_code == 200
    assert su.get(url, headers=H).json()["eightD"] == original
