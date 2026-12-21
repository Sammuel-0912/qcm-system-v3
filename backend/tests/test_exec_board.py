"""管理層角色、模塊權限與管理層看板（v2.39，spec §44）。

- 只有最高權限管理者能建立管理層帳號；管理層不綁廠、看得到全部廠區。
- 管理層只能看：所有寫入請求在登入檢查統一回 403，只放行登出、改密碼、心跳、Excel 填寫檢查。
- AI 風險助理只開放最高權限管理者。
- 看板：廠管理者與一般使用者 403；每一層的數字等於下一層加總，線別的 Level 分布等於總覽；
  新增高風險／已改善等於跨過 Level 2 門檻的等級事件數，改善率照算法；沒有資料的廠區標「尚未導入」。
"""

from __future__ import annotations

import datetime as dt
import sqlite3
import tempfile
from pathlib import Path

import pytest
from sqlalchemy import create_engine, select, text

from app.services import auth as A
from app.services import exec_board as X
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
    assert X.parse_path(" wj1/dcs/ ") == ["WJ1", "DCS"]
    for bad in ("WJ9", "WJ1/A/B/C"):
        with pytest.raises(ValueError):
            X.parse_path(bad)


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


def _sum_levels(items):
    return [sum(i["current"]["levels"][k] for i in items) for k in range(4)]


@needs_data
def test_exec_summary_rollup_matches_overview_and_events(app_ctx, pm1_template_everywhere):
    su = app_ctx(ADMIN)
    _post(su, V1213.read_bytes())
    _post(su, V1026.read_bytes(), name="WJ1-DCS-PM2-數據庫-1026.xlsx")
    _post(su, V1026.read_bytes(), name="WJ2-ICS-AT1-數據庫-1026.xlsx")
    _user(su, "boss", A.ROLE_MANAGER, plant=None)
    _user(su, "wj1admin", A.ROLE_PLANT_ADMIN)
    _user(su, "op1", A.ROLE_USER)
    boss = app_ctx(MANAGER)
    for login in ({"username": "wj1admin", "password": "wj1admin-password"},
                  {"username": "op1", "password": "op1-password"}):
        other = app_ctx(login)
        assert other.get("/api/v1/exec/summary").status_code == 403
        assert "board" not in other.get("/api/v1/modules/kpis").json()

    top = boss.get("/api/v1/exec/summary", params={"period": 12}).json()
    assert top["level"] == "company" and top["childLevel"] == "plant" and top["lineCount"] == 3
    assert [c["key"] for c in top["children"]] == list(A.PLANTS)
    assert [c["key"] for c in top["children"] if c["off"]] == ["WJ3", "WJ4", "WJ5", "WJ6", "WJ7", "WJ8"]
    live = [c for c in top["children"] if not c["off"]]
    assert _sum_levels(live) == top["current"]["levels"]
    for k in ("newHigh", "improved", "startHigh", "d8Total", "d8Done", "d8Overdue", "kpovTotal"):
        assert sum(c["current"][k] for c in live) == top["current"][k], k
    assert set(top["trend"]["children"]) == {"WJ1", "WJ2"}
    assert len(top["trend"]["months"]) == 12 and len(top["trend"]["total"]) == 12

    wj1 = boss.get("/api/v1/exec/summary", params={"path": "WJ1", "period": 12}).json()
    assert [c["key"] for c in wj1["children"]] == ["DCS"]
    dcs = boss.get("/api/v1/exec/summary", params={"path": "WJ1/DCS", "period": 12}).json()
    assert [c["key"] for c in dcs["children"]] == ["PM1", "PM2"]
    assert _sum_levels(dcs["children"]) == wj1["current"]["levels"]

    pm1 = boss.get("/api/v1/exec/summary", params={"path": "WJ1/DCS/PM1", "period": 12}).json()
    assert pm1["level"] == "line" and pm1["children"] == [] and pm1["dataset"] == "WJ1-DCS-PM1"
    quad = su.get("/api/v1/quadrant", params={"view": "current"}, headers=H).json()["scope"]
    cur = pm1["current"]
    assert cur["levels"] == [quad[f"level{i}"] for i in range(4)]
    assert cur["unrated"] == quad["unrated"] and cur["kpovTotal"] == quad["total"]
    assert cur["highRisk"] == cur["levels"][2] + cur["levels"][3]
    assert cur["risk"] == pytest.approx(cur["highRisk"] / sum(cur["levels"]))

    # 新增高風險／已改善＝期間內生效、跨過 Level 2 門檻的等級事件數；改善率照算法
    from app.db import SessionLocal
    from app.models import FactKpov, FactLevelEvent, ImportBatch

    start = dt.datetime.combine(dt.date.fromisoformat(pm1["range"]["start"]), dt.time(),
                                tzinfo=X.SITE_TZ)
    now = dt.datetime.now(dt.timezone.utc)
    with SessionLocal() as s:
        bid = s.scalar(select(ImportBatch.id).where(ImportBatch.dataset == "WJ1-DCS-PM1",
                                                    ImportBatch.is_active.is_(True)))
        base_level = {(k.kpov_no or "", k.equipment_code): k.level_baseline
                      for k in s.scalars(select(FactKpov).where(FactKpov.batch_id == bid))}
        events = sorted(s.scalars(select(FactLevelEvent).where(FactLevelEvent.batch_id == bid)),
                        key=lambda e: (X._utc(e.effective_at), e.id))
        prev = dict(base_level)
        up = down = 0
        for e in events:
            key = (e.kpov_no, e.equipment_code)
            if key not in prev:
                continue
            was, after = (prev[key] or 0) >= 2, (e.level_after or 0) >= 2
            if start <= X._utc(e.effective_at) < now:
                up += after and not was
                down += was and not after
            prev[key] = e.level_after
    assert (cur["newHigh"], cur["improved"]) == (up, down)
    assert up + down > 0  # 1213 有等級事件，確保真的有比到
    base = cur["startHigh"] + cur["newHigh"]
    assert cur["improveRate"] == (pytest.approx(cur["improved"] / base) if base else None)

    # 期間與錯誤
    month = boss.get("/api/v1/exec/summary", params={"period": 1}).json()
    assert month["range"]["start"][8:] == "01" and month["previousRange"]["end"] == month["range"]["start"]
    assert boss.get("/api/v1/exec/summary", params={"period": 2}).status_code == 422
    assert boss.get("/api/v1/exec/summary", params={"path": "WJ5"}).status_code == 404
    kpis = boss.get("/api/v1/modules/kpis").json()
    assert kpis["quality"]["lines"] == 3
    assert kpis["board"]["value"] == pytest.approx(round(month["current"]["risk"] * 100, 1))
