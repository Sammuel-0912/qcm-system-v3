"""管理層角色、模塊權限（v2.39，spec §44）與總覽的四層範圍（v2.40，spec §45）。

- 只有最高權限管理者能建立管理層帳號；管理層不綁廠、看得到全部廠區。
- 管理層只能看：所有寫入請求在登入檢查統一回 403，只放行登出、改密碼、心跳、Excel 填寫檢查。
- AI 風險助理只開放最高權限管理者。
- 總覽：CNE（全公司）只有管理層與最高權限管理者看得到；每一層的數字等於底下各線加總，
  線別等於象限圖、站別風險地圖與點檢看板。
"""

from __future__ import annotations

import datetime as dt
import sqlite3
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import create_engine, select, text

from app.services import auth as A
from app.services import overview
from app.services.due import due_matches, due_status
from app.services.home import line_updates
from tests.test_eight_d_edit import H, V1213, _post
from tests.test_rbac import ADMIN, V1026, app_ctx  # noqa: F401  (app_ctx 為 fixture)

needs_data = pytest.mark.skipif(
    not (V1213.exists() and V1026.exists()), reason="需要數據庫-1213 與 1026"
)
MANAGER = {"username": "boss", "password": "boss-password"}


def _user(su, username: str, role: str, plant: str | None = "WJ1"):
    res = su.post(
        "/api/v1/users",
        json={"username": username, "displayName": username, "password": f"{username}-password",
              "role": role, "plant": plant},
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_permission_units():
    assert A.can_view_plant(A.ROLE_MANAGER, None, "WJ7")
    assert not A.can_import(A.ROLE_MANAGER, None, "WJ1")
    assert A.can_manage_user(A.ROLE_SUPER, None, A.ROLE_MANAGER, None)
    assert not A.can_manage_user(A.ROLE_PLANT_ADMIN, "WJ1", A.ROLE_MANAGER, None)
    assert overview.parse_path(" wj1/dcs/ ") == ["WJ1", "DCS"]
    for bad in ("WJ9", "WJ1/A/B/C"):
        with pytest.raises(ValueError):
            overview.parse_path(bad)


def test_migration_widens_old_user_role_check():
    from app.migrations import _widen_user_roles

    path = Path(tempfile.mkdtemp()) / "old.db"
    con = sqlite3.connect(path)
    con.execute(
        "CREATE TABLE app_user (id INTEGER NOT NULL, username VARCHAR(64) NOT NULL, "
        "role VARCHAR(16) NOT NULL, plant VARCHAR(8), PRIMARY KEY (id), CONSTRAINT ck_user_role "
        "CHECK (role IN ('super_admin', 'plant_admin', 'user')), UNIQUE (username))"
    )
    con.execute("INSERT INTO app_user VALUES (1, 'a', 'super_admin', NULL)")
    con.commit()
    con.close()
    engine = create_engine(f"sqlite:///{path}")
    assert _widen_user_roles(engine) and _widen_user_roles(engine) == []
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO app_user VALUES (2, 'm', 'manager', NULL)"))
        assert conn.execute(text("SELECT count(*) FROM app_user")).scalar() == 2
    with pytest.raises(Exception), engine.begin() as conn:
        conn.execute(text("INSERT INTO app_user VALUES (3, 'x', 'nobody', NULL)"))
    engine.dispose()


def test_manager_account_rules(app_ctx):
    su = app_ctx(ADMIN)
    _user(su, "wj1admin", A.ROLE_PLANT_ADMIN)
    pa = app_ctx({"username": "wj1admin", "password": "wj1admin-password"})
    res = pa.post("/api/v1/users", json={"username": "boss2", "displayName": "x",
                                         "password": "boss2-password", "role": A.ROLE_MANAGER})
    assert res.status_code == 403
    boss = _user(su, "boss", A.ROLE_MANAGER, plant="WJ3")
    assert boss["role"] == A.ROLE_MANAGER and boss["plant"] is None  # 不綁廠
    assert boss["roleLabel"] == "管理層"
    # 廠管理者看不到、也改不了管理層帳號
    assert "boss" not in [u["username"] for u in pa.get("/api/v1/users").json()]
    assert pa.patch(f"/api/v1/users/{boss['id']}", json={"displayName": "y"}).status_code == 404


@needs_data
def test_manager_is_read_only_and_sees_all_plants(app_ctx, pm1_template_everywhere):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    _post(su, V1026.read_bytes(), name="WJ2-DCS-PM1-數據庫-1026.xlsx")
    _user(su, "boss", A.ROLE_MANAGER, plant=None)
    boss = app_ctx(MANAGER)
    me = boss.get("/api/v1/auth/me").json()
    assert [d["key"] for d in me["datasets"]] == ["WJ1-DCS-PM1", "WJ2-DCS-PM1"]
    for key in ("WJ1-DCS-PM1", "WJ2-DCS-PM1"):
        assert boss.get("/api/v1/repairs", headers={"X-QCM-Dataset": key}).status_code == 200
    rid = boss.get("/api/v1/repairs", params={"pageSize": 1}, headers=H).json()["items"][0]["id"]

    writes = [
        ("put", f"/api/v1/repairs/{rid}/eight-d", {"json": {"values": {"owner": "x"}}}),
        ("post", "/api/v1/repairs", {"json": {"serialNo": "S1"}}),
        ("delete", f"/api/v1/repairs/{rid}", {}),
        ("post", "/api/v1/level3/photo", {"files": {"file": ("a.png", b"x", "image/png")}}),
        ("post", "/api/v1/import", {"files": {"file": ("WJ1-DCS-PM1-數據庫-1213.xlsx", b"x")}}),
        ("post", "/api/v1/check-inspections", {"json": {}}),
        ("post", "/api/v1/equip-levels/kpiv/import", {"files": {"file": ("a.xlsx", b"x")}}),
        ("put", "/api/v1/settings", {"json": {}}),
        ("post", "/api/v1/users", {"json": {}}),
    ]
    for method, path, kwargs in writes:
        res = getattr(boss, method)(path, headers=H, **kwargs)
        assert res.status_code == 403, (path, res.status_code)
        assert res.json()["detail"] == "管理層帳號只能看，不能修改"
    # 放行：心跳、改密碼、登出
    assert boss.post("/api/v1/presence/heartbeat", json={"sid": "abc"}).status_code == 200
    res = boss.post("/api/v1/auth/password",
                    json={"oldPassword": "boss-password", "newPassword": "boss-password-2"})
    assert res.status_code == 200, res.text
    assert boss.post("/api/v1/auth/logout").status_code == 200


def test_agent_is_super_only(app_ctx):
    su = app_ctx(ADMIN)
    _user(su, "boss", A.ROLE_MANAGER, plant=None)
    _user(su, "wj1admin", A.ROLE_PLANT_ADMIN)
    _user(su, "op1", A.ROLE_USER)
    for login in (MANAGER, {"username": "wj1admin", "password": "wj1admin-password"},
                  {"username": "op1", "password": "op1-password"}):
        res = app_ctx(login).get("/api/v1/agent/status")
        assert res.status_code == 403 and res.json()["detail"] == "需要最高權限管理者"
    assert su.get("/api/v1/agent/status").status_code != 403


def _get(client, path=None, window="year"):
    params = {"window": window, **({"path": path} if path else {})}
    res = client.get("/api/v1/overview", params=params)
    assert res.status_code == 200, res.text
    return res.json()


@needs_data
def test_overview_scope_permissions(app_ctx, pm1_template_everywhere):
    su = app_ctx(ADMIN)
    assert su.get("/api/v1/overview").status_code == 404  # 還沒有任何資料
    _post(su, V1213.read_bytes())
    _post(su, V1026.read_bytes(), name="WJ2-ICS-AT1-數據庫-1026.xlsx")
    _user(su, "boss", A.ROLE_MANAGER, plant=None)
    _user(su, "wj1admin", A.ROLE_PLANT_ADMIN)
    _user(su, "op1", A.ROLE_USER)
    boss = app_ctx(MANAGER)
    for url in ("/api/v1/overview", "/api/v1/overview/broadcast"):
        for client in (su, boss):
            for path in (None, "WJ1", "WJ1/DCS", "WJ1/DCS/PM1", "WJ2/ICS/AT1"):
                assert client.get(url, params={"path": path} if path else {}).status_code == 200
        for login in ({"username": "wj1admin", "password": "wj1admin-password"},
                      {"username": "op1", "password": "op1-password"}):
            other = app_ctx(login)
            # 只有管理層看得到 CNE；空白、斜線都算 CNE，別廠一律 403
            for path in (None, "", "/", "WJ2", "wj2/ics", "WJ2/ICS/AT1"):
                res = other.get(url, params={} if path is None else {"path": path})
                assert res.status_code == 403, (url, path)
            for path in ("WJ1", "WJ1/DCS", "wj1/dcs/pm1"):
                assert other.get(url, params={"path": path}).status_code == 200
        assert boss.get(url, params={"path": "WJ5"}).status_code == 404
        assert boss.get(url, params={"path": "WJ9"}).status_code == 422
        assert boss.get(url, params={"path": "WJ1/DCS/PM1/X"}).status_code == 422
        assert boss.get(url, params={"window": "quarter"}).status_code == 422
    # 管理層看板已移除
    assert boss.get("/api/v1/exec/summary").status_code == 404
    kpis = boss.get("/api/v1/modules/kpis").json()
    assert kpis["lines"] == 2 and kpis["highGradeDevices"] is None  # 設備庫還沒匯入
    for login in ("wj1admin", "op1"):
        one = app_ctx({"username": login, "password": f"{login}-password"})
        kpis = one.get("/api/v1/modules/kpis").json()
        assert kpis["lines"] == 1
        assert [u["dataset"] for u in kpis["updates"]] == ["WJ1-DCS-PM1"]
        assert {x["dataset"] for a in kpis["attention"] for x in a["lines"]} <= {"WJ1-DCS-PM1"}


@needs_data
def test_home_numbers_match_pages(app_ctx, pm1_template_everywhere):
    """模塊頁的數字要和點進去的頁面一致。"""
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    _post(su, V1026.read_bytes(), name="WJ2-ICS-AT1-數據庫-1026.xlsx")
    home = su.get("/api/v1/modules/kpis").json()
    attention = {a["key"]: a for a in home["attention"]}
    assert list(attention) == ["level3New", "checkWarn", "checkMissed", "overdue"]
    assert home["level3"] == _get(su, None, "year")["levels"][3]
    assert home["checkMissed"] == attention["checkMissed"]["total"]
    alerts = su.get("/api/v1/overview/broadcast", params={"window": "month"}).json()["alerts"]
    for key, kind in (("checkMissed", "missed"), ("checkWarn", "warn")):
        assert attention[key]["total"] == sum(a["count"] for a in alerts if a["kind"] == kind)
    overdue = {x["dataset"]: x["count"] for x in attention["overdue"]["lines"]}
    for dataset in ("WJ1-DCS-PM1", "WJ2-ICS-AT1"):
        res = su.get(
            "/api/v1/repairs",
            params={"due": "overdue_open", "pageSize": 50},
            headers={"X-QCM-Dataset": dataset},
        ).json()
        assert res["total"] == overdue.get(dataset, 0)
        assert all(r["due"]["doneAt"] is None for r in res["items"])
    for a in home["attention"]:
        assert a["total"] == sum(x["count"] for x in a["lines"])
        assert [x["count"] for x in a["lines"]] == sorted(
            (x["count"] for x in a["lines"]), reverse=True
        )


def test_home_line_updates_stale_after_30_days():
    now = dt.datetime(2026, 12, 22, 4, tzinfo=dt.timezone.utc)
    lines = [
        SimpleNamespace(dataset=f"L{d}", imported_at=now - dt.timedelta(days=d))
        for d in (0, 30, 31)
    ]
    rows = line_updates(lines, now)
    assert [(r["dataset"], r["days"], r["stale"]) for r in rows] == [
        ("L31", 31, True),
        ("L30", 30, False),
        ("L0", 0, False),
    ]


def test_due_overdue_open_excludes_done_late():
    today = dt.date(2026, 12, 22)
    day = lambda d: dt.datetime(2026, 12, d, 4, tzinfo=dt.timezone.utc)  # noqa: E731
    assert due_matches(due_status(day(1), None, today), "overdue_open")
    assert not due_matches(due_status(day(1), day(5), today), "overdue_open")
    assert due_matches(due_status(day(1), day(5), today), "overdue")
    assert not due_matches(due_status(day(25), None, today), "overdue_open")


def _merge(parts):
    return {
        "levels": [sum(p["levels"][i] for p in parts) for i in range(4)],
        **{k: sum(p[k] for p in parts) for k in ("unrated", "repairs", "complaints")},
        "bubbles": sorted(b["key"] for p in parts for b in p["bubbles"]),
        "checks": {k: sum(p["checks"][k] for p in parts)
                   for k in ("inspected", "warn", "due", "missed")},
    }


@needs_data
def test_overview_rollup_matches_each_line(app_ctx, pm1_template_everywhere):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    _post(su, V1026.read_bytes(), name="WJ1-DCS-PM2-數據庫-1026.xlsx")
    _post(su, V1026.read_bytes(), name="WJ2-ICS-AT1-數據庫-1026.xlsx")
    for window in ("day", "week", "month", "year"):
        lines = {p: _get(su, p, window) for p in ("WJ1/DCS/PM1", "WJ1/DCS/PM2", "WJ2/ICS/AT1")}
        cne = _get(su, None, window)
        assert _merge([cne]) == _merge(list(lines.values()))
        wj1 = [lines["WJ1/DCS/PM1"], lines["WJ1/DCS/PM2"]]
        assert _merge([_get(su, "WJ1", window)]) == _merge(wj1)
        assert _merge([_get(su, "WJ1/DCS", window)]) == _merge(wj1)

        pm1 = lines["WJ1/DCS/PM1"]
        # 件數與站別風險地圖同一套期間；地圖不含未填設備ID 的，所以另加
        risk = su.get("/api/v1/station-risk", params={"window": window}, headers=H).json()
        assert pm1["complaints"] == risk["unmappedComplaints"] + sum(
            s["complaints"] for s in risk["stations"].values())
        assert pm1["repairs"] >= sum(s["repairs"] for s in risk["stations"].values())

    assert cne["level"] == "company" and cne["path"] == [] and len(cne["lines"]) == 3
    assert pm1["level"] == "line" and pm1["lines"] == ["WJ1-DCS-PM1"]
    quad = su.get("/api/v1/quadrant", params={"view": "current"}, headers=H).json()["scope"]
    assert pm1["levels"] == [quad[f"level{i}"] for i in range(4)]
    assert pm1["unrated"] == quad["unrated"]
    # 氣泡＝Level 2＋3 全部，key 不重複，依風險分數由高到低，分數與本週優先清單相同來源
    assert len(pm1["bubbles"]) == pm1["levels"][2] + pm1["levels"][3]
    assert {b["level"] for b in pm1["bubbles"]} <= {2, 3}
    assert len({b["key"] for b in cne["bubbles"]}) == len(cne["bubbles"])
    scores = [b["score"] for b in cne["bubbles"]]
    assert scores == sorted(scores, reverse=True)
    assert pm1["repairs"] > 0
    # 沒有點檢資料時不除以 0
    assert pm1["checks"] == {"inspected": 0, "warn": 0, "warnRate": None, "due": 0, "missed": 0,
                             "missedRate": None, "items": []}

    merged = su.get("/api/v1/overview/broadcast", params={"window": "year"}).json()
    per_line = {
        d: su.get("/api/v1/broadcast", params={"window": "year"}, headers={"X-QCM-Dataset": d}).json()
        for d in cne["lines"]
    }
    for d, one in per_line.items():
        own = [{k: v for k, v in a.items() if k not in ("dataset", "shift")}
               for a in merged["alerts"] if a["dataset"] == d]
        assert own == one["alerts"]
    assert merged["shiftLabel"]


@needs_data
def test_overview_check_rates(app_ctx, pm1_template_everywhere):
    """異常率、漏檢率與點檢看板同一份計算；應點檢不含進行中與未到的時段。"""
    from app.db import SessionLocal
    from app.models import CheckPhotoInspection, FactCheckItem, ImportBatch

    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    now = dt.datetime.now(dt.timezone.utc)
    with SessionLocal() as s:
        bid = s.scalar(select(ImportBatch.id).where(ImportBatch.is_active.is_(True)))
        items = s.scalars(select(FactCheckItem).where(FactCheckItem.batch_id == bid)).all()
        for n in range(1, 9):
            for i, item in enumerate(items[:3]):
                s.add(CheckPhotoInspection(
                    equipment_code=item.equipment_code, kpov_no=item.kpov_no,
                    check_content=item.check_content, status="warn" if i == 0 else "ok",
                    photo_url="x", dataset="WJ1-DCS-PM1", inspected_at=now - dt.timedelta(days=n)))
        s.commit()
        top = items[0].check_content.strip()
    checks = _get(su, "WJ1/DCS/PM1", "month")["checks"]
    trend = su.get("/api/v1/check-inspections/trend", params={"days": 30}, headers=H).json()
    t = trend["totals"]
    assert (checks["inspected"], checks["warn"], checks["missed"], checks["due"]) == (
        t["total"], t["warn"], t["missed"], t["due"])
    assert checks["warn"] > 0 and checks["missed"] > 0
    assert checks["warnRate"] == pytest.approx(checks["warn"] / checks["inspected"])
    assert checks["missedRate"] == pytest.approx(checks["missed"] / checks["due"])
    assert checks["missed"] <= checks["due"] <= sum(r["expected"] for r in trend["series"])
    assert checks["items"] == [{"checkContent": top, "warn": checks["warn"]}]
