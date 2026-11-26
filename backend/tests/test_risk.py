"""風險優先分數（spec §33）：計分、強制上榜、分級、成對比較、網格搜尋與 API。"""

from __future__ import annotations

import random

import pytest

from app.services import auth as A
from app.services import risk as R
from tests.test_rbac import ADMIN, V1026, _import, app_ctx, needs_data  # noqa: F401  (app_ctx 為 fixture)

W = R.DEFAULT_WEIGHTS


def factors(**kw) -> dict:
    base = {
        "level": 3,
        "smallY": 6,
        "bigY": 6,
        "depth": 2,
        "repairs": 0,
        "complaints": 0,
        "checkWarn": 0,
        "checkMissed": 0,
        "overdueDays": 0,
        "changes": 0,
        "escalation": None,
    }
    base.update(kw)
    if "smallY" in kw or "bigY" in kw:
        base["depth"] = R.depth_of(base["smallY"], base["bigY"])
    return base


def item(key: str, **kw) -> dict:
    return {
        "key": key,
        "kpovNo": key,
        "kpovName": key,
        "station": "S",
        "equipmentCode": "E",
        "attribute": "CTP",
        "factors": factors(**kw),
    }


# --------------------------------------------------------------------------- 計分


def test_default_weights_total_100():
    assert R.max_score(W) == 100
    assert R.validate_weights({}) == W


def test_depth_counts_only_failing_axes():
    assert R.depth_of(8, 7) == 5  # L3：兩軸都超過切點 5
    assert R.depth_of(8, 3) == 3  # L2：只有小y 不合格
    assert R.depth_of(None, 9) == 4


def test_score_example_from_spec():
    # spec §33 範例 A：Level 3（y7／Y8）＋近 30 天維修 3 筆＋改善逾期 12 天
    f = factors(smallY=7, bigY=8, repairs=3, overdueDays=12)
    score, points = R.score_item(f, W)
    assert points == {
        "level": 25,
        "depth": 5,
        "repair": 15,
        "complaint": 0,
        "check": 0,
        "overdue": 4,
        "pcn": 0,
    }
    assert score == 49
    assert R.reason_parts(f, points, W) == [
        "Level 3（y7／Y8）",
        "近 30 天維修 3 筆",
        "改善逾期 12 天",
    ]
    assert R.forced_reasons(f, W) == []


def test_caps_and_overdue_bands():
    f = factors(repairs=10, complaints=5, checkWarn=4, checkMissed=4, overdueDays=45, changes=2)
    score, points = R.score_item(f, W)
    assert points["repair"] == 20 and points["complaint"] == 20 and points["check"] == 10
    assert points["overdue"] == 10 and points["pcn"] == 5
    assert score == 25 + 2 + 20 + 20 + 10 + 10 + 5
    assert [R.overdue_points(d, W) for d in (0, 1, 14, 15, 30, 31)] == [0, 4, 4, 7, 7, 10]


def test_level2_base_and_forced_rules():
    l2 = factors(level=2, smallY=7, bigY=3, complaints=1)
    assert R.score_item(l2, W)[1]["level"] == 18
    assert R.forced_reasons(l2, W) == []  # 客訴強制上榜只限 Level 3
    l3 = factors(complaints=1, overdueDays=31, escalation={"from": 2, "to": 3, "at": "x"})
    assert R.forced_reasons(l3, W) == [
        "近 30 天 Level 惡化 2→3",
        "Level 3 且近 90 天有客訴",
        "改善逾期超過 30 天",
    ]


def test_validate_weights_rejects_bad_order():
    with pytest.raises(ValueError, match="Level 3"):
        R.validate_weights({"level3": 10, "level2": 10})
    with pytest.raises(ValueError, match="分級門檻"):
        R.validate_weights({"tierMust": 40})
    with pytest.raises(ValueError, match="之間"):
        R.validate_weights({"mustLimit": 0})


# --------------------------------------------------------------------------- 分級


def test_must_limit_keeps_forced_and_overflows_rest():
    w = {**W, "mustLimit": 2}
    items = [
        item("F1", complaints=1),  # 強制（L3＋客訴），分數低
        item("F2", overdueDays=40),  # 強制（逾期 > 30 天）
        item("H1", repairs=4, complaints=0, checkWarn=4, smallY=9, bigY=9),  # 25+8+20+10=63
        item("P1", repairs=3),  # 25+2+15=42
        item("W1"),  # 27
        item("Z1", level=2, smallY=6, bigY=3),  # 18+1=19，不列入
    ]
    out = R.build_priority(items, w)
    tiers = {r["key"]: (r["tier"], r["overflow"]) for r in out["items"]}
    assert tiers["F1"] == ("must", False) and tiers["F2"] == ("must", False)
    # 強制上榜已佔滿 2 筆名額：63 分移到本週優先並標示超出名額
    assert tiers["H1"] == ("priority", True)
    assert tiers["P1"] == ("priority", False)
    assert tiers["W1"] == ("watch", False)
    assert "Z1" not in tiers
    assert out["counts"] == {"must": 2, "priority": 2, "watch": 1, "below": 1, "total": 6}
    # 同一級內：強制在前、再依分數（同分依 KPOV 編號）
    assert [r["key"] for r in out["items"]][:4] == ["F1", "F2", "H1", "P1"]


def test_diff_tiers_lists_moves():
    items = [item("A", repairs=3), item("B")]
    before = R.build_priority(items, W)
    after = R.build_priority(items, {**W, "repairPer": 7})  # A：25+2+20=47 → 仍是優先，分數變
    diff = R.diff_tiers(before, after)
    assert [(d["key"], d["fromScore"], d["toScore"]) for d in diff] == [("A", 42, 47)]


# --------------------------------------------------------------------------- 成對比較與網格搜尋


def test_pick_pair_skips_judged_and_identical():
    scored = R.build_priority([item("A"), item("B"), item("C", repairs=1)], W)["all"]
    rng = random.Random(1)
    # A、B 因子完全相同，不拿來比
    for _ in range(10):
        a, b = R.pick_pair(scored, set(), rng)
        assert {a["key"], b["key"]} != {"A", "B"}
    judged = {frozenset(("A", "C")), frozenset(("B", "C"))}
    assert R.pick_pair(scored, judged, rng) is None


def test_grid_search_follows_manager_preference():
    # 主管一致認為「Level 2＋客訴 1 筆」比「Level 3＋維修 1 筆」更該先處理；現行權重給的分數相反
    chosen = factors(level=2, smallY=6, bigY=3, complaints=1)  # 18+1+10=29
    other = factors(repairs=1)  # 25+2+5=32
    out = R.grid_search([(chosen, other)] * 5, W)
    assert out["judgements"] == 5 and not out["enough"]
    assert out["current"]["rate"] == 0
    assert out["best"]["rate"] == 1
    assert out["changes"]  # 有建議調整
    R.validate_weights(out["suggested"])  # 建議的權重仍合理
    s = out["suggested"]
    assert R.score_item(chosen, s)[0] > R.score_item(other, s)[0]
    # 分差 3 分：只動一個參數一個步距只能打平，要動兩個；同分的組合裡取變動最少的
    assert len(out["changes"]) == 2 and out["tied"] > 1


def test_grid_search_without_judgements_keeps_current():
    out = R.grid_search([], W)
    assert out["judgements"] == 0 and out["changes"] == [] and out["suggested"] == W


# --------------------------------------------------------------------------- API


@needs_data
def test_risk_api_flow(app_ctx):
    su = app_ctx(ADMIN)
    assert _import(su, V1026, "WJ1-DCS-PM1-數據庫-1026.xlsx").status_code == 200

    res = su.get("/api/v1/risk/priority")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["maxScore"] == 100 and body["snapshot"]["week"]
    for r in body["items"]:
        assert r["factors"]["level"] in (2, 3)
        assert r["tier"] in ("must", "priority", "watch")
        assert r["reasons"][0].startswith(f"Level {r['factors']['level']}")
        assert 0 <= r["score"] <= 100
    musts = [r for r in body["items"] if r["tier"] == "must"]
    assert len([r for r in musts if not r["forced"]]) <= body["weights"]["mustLimit"]

    # 每週快照：同一週只存一份
    su.get("/api/v1/risk/priority")
    settings = su.get("/api/v1/risk/settings").json()
    assert len(settings["snapshots"]) == 1
    assert settings["snapshots"][0]["count"] == body["counts"]["total"]
    assert settings["editable"] and settings["weights"] == R.DEFAULT_WEIGHTS

    # 權重：不合理的回 422；預覽列出差異；儲存後清單用新權重
    bad = su.put("/api/v1/risk/settings", json={"weights": {"level3": 1}})
    assert bad.status_code == 422 and "Level 3" in bad.json()["detail"]
    new = {**R.DEFAULT_WEIGHTS, "level3": 40, "tierWatch": 30}
    preview = su.post("/api/v1/risk/preview", json={"weights": new}).json()
    assert preview["maxScore"] == 115 and isinstance(preview["diff"], list)
    saved = su.put("/api/v1/risk/settings", json={"weights": new}).json()
    assert saved["weights"]["level3"] == 40 and saved["updatedBy"] == "admin"
    assert su.get("/api/v1/risk/priority").json()["weights"]["level3"] == 40

    # 成對比較 → 收回 → 網格搜尋
    pair = su.get("/api/v1/risk/pair").json()
    if pair["a"] is not None:
        assert "score" not in pair["a"]  # 不給分數，避免被帶著走
        ok = su.post(
            "/api/v1/risk/judgements",
            json={"aKey": pair["a"]["key"], "bKey": pair["b"]["key"], "choice": "b"},
        )
        assert ok.status_code == 201
        assert su.get("/api/v1/risk/pair").json()["progress"]["mine"] == 1
        grid = su.post("/api/v1/risk/grid-search", json={}).json()
        assert grid["judgements"] == 1 and not grid["enough"]
        assert su.delete("/api/v1/risk/judgements/last").status_code == 200
    assert su.delete("/api/v1/risk/judgements/last").status_code == 404
    assert (
        su.post(
            "/api/v1/risk/judgements", json={"aKey": "x|y", "bKey": "z|w", "choice": "a"}
        ).status_code
        == 404
    )

    # 一般使用者：看得到清單，不能改權重、不能做比較
    created = su.post(
        "/api/v1/users",
        json={
            "username": "viewer1",
            "displayName": "檢視者",
            "password": "viewer-pass-1",
            "role": A.ROLE_USER,
            "plant": "WJ1",
        },
    )
    assert created.status_code == 201, created.text
    viewer = app_ctx({"username": "viewer1", "password": "viewer-pass-1"})
    assert viewer.get("/api/v1/risk/priority").status_code == 200
    assert viewer.get("/api/v1/risk/settings").status_code == 403
    assert viewer.put("/api/v1/risk/settings", json={"weights": {}}).status_code == 403
    assert viewer.get("/api/v1/risk/pair").status_code == 403
    assert viewer.post("/api/v1/risk/grid-search", json={}).status_code == 403
