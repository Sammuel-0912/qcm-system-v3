"""WJ1～WJ8 權限與資料隔離整合測試（假資料）。

路由一律從 app 本身列舉：新增的路由沒有登入檢查、或新增的 GET 沒有走資料集權限又沒登記，
這裡會失敗。
"""

from __future__ import annotations

import io
import re
from urllib.parse import quote

from fastapi.routing import APIRoute
from openpyxl import load_workbook
from PIL import Image

from app.api.deps import MANAGER_WRITE_ALLOWED, current_scope
from app.api.v1.kpov_master_routes import _optional_scope
from app.main import app
from app.services import auth as A
from tests.prodsim.workbook import PLANTS, build, dataset_of
from tests.test_rbac import ADMIN, XLSX, app_ctx  # noqa: F401  (app_ctx 為 fixture)

H = "X-QCM-Dataset"
PW = "sim-pass-1234"
SIZE = dict(stations=4, kpovs=32, repairs=12, alarms=4)

# 匿名可呼叫的路由，逐一說明理由
ANONYMOUS_OK = {
    ("POST", "/api/v1/auth/login"),  # 登入本身
    ("POST", "/api/v1/auth/logout"),  # 只清 cookie，不讀寫任何資料
    ("GET", "/health"),  # 部署健康檢查，只回 {"status": "ok"}
}

# 不走資料集權限的 GET；各自的可見範圍由 test_unscoped_gets_stay_in_own_plant 檢查
UNSCOPED_GETS = {
    "/health",
    "/api/v1/auth/me",
    "/api/v1/datasets",
    "/api/v1/users",
    "/api/v1/overview",
    "/api/v1/overview/plants",
    "/api/v1/overview/broadcast",
    "/api/v1/modules/kpis",
    "/api/v1/import/history",
    "/api/v1/agent/status",
    "/api/v1/agent/runs/{run_id}",
    "/api/v1/kpov-master",
    "/api/v1/kpov-master/versions",
    "/api/ar/uploads/{key}",
}


# --------------------------------------------------------------------------- 工具


def operations() -> list[tuple[str, str]]:
    return [
        (method.upper(), path)
        for path, item in app.openapi()["paths"].items()
        for method in item
    ]


def _calls(dependant):
    for dep in dependant.dependencies:
        yield dep.call
        yield from _calls(dep)


def dependencies_of() -> dict[tuple[str, str], set]:
    """(method, OpenAPI 路徑) -> 這條路由用到的所有依賴。"""
    out = {}
    for route in app.routes:
        if isinstance(route, APIRoute):
            calls = set(_calls(route.dependant))
            for method in route.methods:
                out[(method, route.path_format)] = calls
    return out


def scoped(method: str, path: str) -> bool:
    return bool(dependencies_of()[(method, path)] & {current_scope, _optional_scope})


def fill(path: str, ids: dict | None = None) -> str:
    ids = ids or {}
    return re.sub(r"\{(\w+)\}", lambda m: quote(str(ids.get(m.group(1), 1))), path)


def text_of(res) -> str:
    """回應內容轉成可搜尋的文字；Excel 匯出要拆開讀儲存格。"""
    if "spreadsheet" not in res.headers.get("content-type", ""):
        return res.text
    wb = load_workbook(io.BytesIO(res.content), read_only=True)
    return "\n".join(
        str(c) for ws in wb.worksheets for row in ws.iter_rows(values_only=True) for c in row if c
    )


def foreign_marks(text: str, plant: str) -> set[str]:
    return {m.group(0) for m in re.finditer(r"WJ([1-8])(?:站|SN)", text) if "WJ" + m[1] != plant}


def png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "red").save(buf, "PNG")
    return buf.getvalue()


def add_user(su, username: str, role: str, plant: str | None) -> int:
    res = su.post(
        "/api/v1/users",
        json={
            "username": username,
            "displayName": username,
            "password": PW,
            "role": role,
            "plant": plant,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def client_for(app_ctx, username: str, dataset: str | None = None):
    c = app_ctx({"username": username, "password": PW})
    if dataset:
        c.headers[H] = dataset
    return c


def setup_plants(app_ctx, plants=PLANTS):
    su = app_ctx(ADMIN)
    for plant in plants:
        name = f"{plant}-SIM-L1-數據庫-1229.xlsx"
        res = su.post("/api/v1/import", files={"file": (name, build(plant, **SIZE), XLSX)})
        assert res.status_code == 200, res.text
        add_user(su, f"user_{plant}", A.ROLE_USER, plant)
        add_user(su, f"padm_{plant}", A.ROLE_PLANT_ADMIN, plant)
    return su


def make_objects(client) -> dict:
    """在這個使用者的線上建立各種有 id 的東西（客訴、照片、8D 修改、點檢紀錄）。"""
    repair = client.get("/api/v1/repairs").json()["items"][0]
    detail = client.get(f"/api/v1/repairs/{repair['id']}").json()
    res = client.post(
        "/api/v1/complaints",
        json={
            "complainedAt": "2026-12-01",
            "customer": "模擬客戶",
            "kpovNo": detail["kpovNo"],
            "equipmentCode": detail["equipmentCode"],
        },
    )
    assert res.status_code == 201, res.text
    complaint_id = res.json()["id"]
    out = {"repair_id": detail["id"], "complaint_id": complaint_id, "record_id": detail["id"]}
    out["kpov_no"] = detail["kpovNo"]
    out["equipment_code"] = detail["equipmentCode"]

    for kind, rid in (("repairs", detail["id"]), ("complaints", complaint_id)):
        res = client.put(f"/api/v1/{kind}/{rid}/eight-d", json={"cause_occur": "原始原因"})
        assert res.status_code == 200, res.text
    res = client.post(
        f"/api/v1/repairs/{detail['id']}/photos",
        data={"slot": "short"},
        files={"file": ("a.png", png(), "image/png")},
    )
    assert res.status_code == 201, res.text
    out["measure"] = res.json()

    items = client.get("/api/v1/level3").json()["items"]
    assert items, "假資料沒有 Level 3 項目"
    res = client.post(
        "/api/v1/level3/photo",
        data={"equipmentCode": items[0]["equipmentCode"], "kpovNo": items[0]["kpovNo"]},
        files={"file": ("a.png", png(), "image/png")},
    )
    assert res.status_code == 201, res.text
    out["level3"] = res.json()

    station = client.get("/api/v1/check-items").json()["stations"][0]
    item = client.get("/api/v1/check-items", params={"station": station}).json()["items"][0]
    res = client.post(
        "/api/v1/check-inspections",
        data={
            "equipmentCode": item["equipmentCode"],
            "kpovNo": item["kpovNo"],
            "checkContent": item["checkContent"],
        },
        files={"file": ("a.png", png(), "image/png")},
    )
    assert res.status_code == 201, res.text
    out["inspection"] = res.json()
    return out


# --------------------------------------------------------------------------- (1) 匿名


def test_every_route_requires_login(app_ctx):
    anon = app_ctx()
    ops = operations()
    assert len(ops) > 60
    hidden = {k for k in dependencies_of() if k not in ops}
    assert not hidden, f"有不在 OpenAPI 裡、這個測試掃不到的路由：{hidden}"
    bad = []
    for method, path in ops:
        if (method, path) in ANONYMOUS_OK:
            continue
        status = anon.request(method, fill(path)).status_code
        if status != 401:
            bad.append((method, path, status))
    assert not bad, bad


# --------------------------------------------------------------------------- (2) 跨廠


def test_every_get_is_scoped_or_reviewed():
    unscoped = {p for m, p in operations() if m == "GET" and not scoped(m, p)}
    assert unscoped == UNSCOPED_GETS


def test_cross_plant_dataset_is_403_and_own_data_is_clean(app_ctx):
    su = setup_plants(app_ctx)
    gets = [p for m, p in operations() if m == "GET" and scoped(m, p)]
    writes = [(m, p) for m, p in operations() if m != "GET" and scoped(m, p)]
    assert len(gets) > 25 and writes
    leaks, not_403, broken, seen_own = [], [], [], set()
    for plant in PLANTS:
        own = dataset_of(plant)
        su.headers[H] = own
        repair = su.get("/api/v1/repairs").json()["items"][0]
        ids = {
            "repair_id": repair["id"],
            "kpov_no": repair["kpovNo"],
            "equipment_code": repair["equipmentCode"],
        }
        user = client_for(app_ctx, f"user_{plant}")
        padm = client_for(app_ctx, f"padm_{plant}")
        for who, c in (("user", user), ("padm", padm)):
            for other in (p for p in PLANTS if p != plant):
                foreign = dataset_of(other)
                for path in gets:
                    url = fill(path, ids)
                    by_header = c.get(url, headers={H: foreign}).status_code
                    by_query = c.get(url, params={"dataset": foreign}).status_code
                    if by_header != 403:
                        not_403.append((who, plant, other, path, "header", by_header))
                    # /kpov-master/search 不讀 ?dataset=：回自己廠的資料即可（下面另查）
                    if by_query != 403 and path != "/api/v1/kpov-master/search":
                        not_403.append((who, plant, other, path, "query", by_query))
            for path in gets:
                res = c.get(fill(path, ids), headers={H: own})
                if res.status_code >= 500:
                    broken.append((who, plant, path, res.status_code))
                if res.status_code != 200:
                    continue
                body = text_of(res)
                if foreign_marks(body, plant):
                    leaks.append((who, plant, path, sorted(foreign_marks(body, plant))[:3]))
                if f"{plant}站" in body or f"{plant}SN" in body:
                    seen_own.add((plant, path))
        res = user.get("/api/v1/kpov-master/search", params={"dataset": dataset_of("WJ1")})
        assert res.json()["dataset"] in (None, own)
        # 寫入類：拿別廠的資料集一律 403（含廠管理者改別廠產線設定、匯入別廠設備庫）
        for method, path in writes:
            other = dataset_of(PLANTS[(PLANTS.index(plant) + 1) % 8])
            status = padm.request(method, fill(path, ids), headers={H: other}).status_code
            if status != 403:
                not_403.append(("padm", plant, other, f"{method} {path}", "header", status))
    assert not not_403, not_403[:20]
    assert not leaks, leaks[:20]
    assert not broken, broken[:20]
    for plant in PLANTS:  # 確認比對不是空的
        assert (plant, "/api/v1/repairs") in seen_own
        assert (plant, "/api/v1/repairs/export") in seen_own


def test_unscoped_gets_stay_in_own_plant(app_ctx):
    su = setup_plants(app_ctx)
    for plant in PLANTS:
        for name in (f"user_{plant}", f"padm_{plant}"):
            c = client_for(app_ctx, name)
            assert [d["key"] for d in c.get("/api/v1/datasets").json()] == [dataset_of(plant)]
            me = c.get("/api/v1/auth/me").json()
            assert [d["key"] for d in me["datasets"]] == [dataset_of(plant)]
            history = c.get("/api/v1/import/history").json()
            assert {h["plant"] for h in history} == {plant}
            assert c.get("/api/v1/modules/kpis").json()["lines"] == 1
            assert c.get("/api/v1/overview/plants").status_code == 403
            for url in ("/api/v1/overview", "/api/v1/overview/broadcast"):
                assert c.get(url).status_code == 403  # Delta 全公司
                res = c.get(url, params={"path": plant})
                assert res.status_code == 200, res.text
                assert not foreign_marks(res.text, plant)
                for other in (p for p in PLANTS if p != plant):
                    for path in (other, f"{other}/SIM/L1", other.lower()):
                        status = c.get(url, params={"path": path}).status_code
                        assert status == 403, (name, url, path, status)
        users = client_for(app_ctx, f"padm_{plant}").get("/api/v1/users").json()
        assert {u["plant"] for u in users} == {plant}
    assert len(su.get("/api/v1/users").json()) == 17


# --------------------------------------------------------------------------- (3) 物件 id


def test_other_plants_object_ids_are_out_of_reach(app_ctx):
    setup_plants(app_ctx, ("WJ1", "WJ2"))
    wj1 = client_for(app_ctx, "user_WJ1", dataset_of("WJ1"))
    mine = make_objects(client_for(app_ctx, "user_WJ2", dataset_of("WJ2")))
    theirs = make_objects(wj1)
    rid, cid = theirs["repair_id"], theirs["complaint_id"]
    photo, l3, check = theirs["measure"], theirs["level3"], theirs["inspection"]

    def snapshot():
        return (
            wj1.get(f"/api/v1/repairs/{rid}").json(),
            wj1.get(f"/api/v1/complaints/{cid}").json(),
            wj1.get("/api/v1/level3").json(),
            wj1.get("/api/v1/check-inspections").json(),
        )

    before = snapshot()
    png_file = {"file": ("b.png", png(), "image/png")}
    attempts = [
        ("GET", f"/api/v1/repairs/{rid}", {}),
        ("DELETE", f"/api/v1/repairs/{rid}", {}),
        ("GET", f"/api/v1/complaints/{cid}", {}),
        ("DELETE", f"/api/v1/complaints/{cid}", {}),
        ("POST", f"/api/v1/repairs/{rid}/resolve", {"json": {"use": "system"}}),
        ("POST", f"/api/v1/complaints/{cid}/resolve", {"json": {"use": "system"}}),
        ("PUT", f"/api/v1/repairs/{rid}/eight-d", {"json": {"cause_occur": "竄改"}}),
        ("PUT", f"/api/v1/complaints/{cid}/eight-d", {"json": {"cause_occur": "竄改"}}),
        ("DELETE", f"/api/v1/repairs/{rid}/eight-d/edit", {}),
        ("DELETE", f"/api/v1/complaints/{cid}/eight-d/edit", {}),
        ("POST", f"/api/v1/repairs/{rid}/photos", {"data": {"slot": "long"}, "files": png_file}),
        (
            "POST",
            f"/api/v1/complaints/{cid}/photos",
            {"data": {"slot": "long"}, "files": png_file},
        ),
        ("DELETE", f"/api/v1/repairs/{rid}/photos/{photo['id']}", {}),
        ("DELETE", f"/api/v1/repairs/{mine['repair_id']}/photos/{photo['id']}", {}),
        ("DELETE", f"/api/v1/level3/photo/{l3['id']}?photoUrl={quote(l3['url'])}", {}),
        (
            "PUT",
            f"/api/v1/check-inspections/{check['id']}/emergency-measure",
            {"json": {"emergencyMeasure": "竄改"}},
        ),
        ("GET", photo["url"], {}),
        ("GET", l3["url"], {}),
        ("GET", check["photoUrl"], {}),
    ]
    bad = []
    for name in ("user_WJ2", "padm_WJ2"):
        c = client_for(app_ctx, name, dataset_of("WJ2"))
        for method, url, kwargs in attempts:
            res = c.request(method, url, **kwargs)
            # 一般使用者刪維修會先被「只有管理者」擋下（403），其餘一律 404
            expected = (403, 404) if (method, url) == attempts[1][:2] else (404,)
            if res.status_code not in expected:
                bad.append((name, method, url, res.status_code))
        # 自己清單不含 WJ1 的點檢紀錄與照片
        listed = c.get("/api/v1/check-inspections").json()["items"]
        assert [i["id"] for i in listed] == [mine["inspection"]["id"]]
        detail = c.get(f"/api/v1/repairs/{mine['repair_id']}").json()
        assert [p["id"] for p in detail["photos"]] == [mine["measure"]["id"]]
    assert not bad, bad
    assert snapshot() == before
    for url in (photo["url"], l3["url"], check["photoUrl"]):
        assert wj1.get(url).status_code == 200


# --------------------------------------------------------------------------- (4) 角色


def test_manager_can_only_read(app_ctx):
    su = setup_plants(app_ctx, ("WJ1",))
    add_user(su, "boss", A.ROLE_MANAGER, None)
    boss = client_for(app_ctx, "boss", dataset_of("WJ1"))
    assert boss.get("/api/v1/repairs").status_code == 200
    writes = [op for op in operations() if op[0] != "GET" and op not in ANONYMOUS_OK]
    bad = []
    for method, path in writes:
        if path in MANAGER_WRITE_ALLOWED:
            continue
        status = boss.request(method, fill(path)).status_code
        if status != 403:
            bad.append((method, path, status))
    assert not bad, bad
    assert set(MANAGER_WRITE_ALLOWED) <= {p for _, p in operations()}
    for path in MANAGER_WRITE_ALLOWED:
        if not path.endswith("logout"):
            assert boss.post(path).status_code not in (401, 403), path
    assert boss.post("/api/v1/auth/logout").status_code == 200


def test_plain_user_cannot_use_admin_functions(app_ctx):
    su = setup_plants(app_ctx, ("WJ1",))
    user = client_for(app_ctx, "user_WJ1", dataset_of("WJ1"))
    deps = dependencies_of()
    admin_ops = [
        op
        for op in operations()
        if {f.__name__ for f in deps[op]} & {"require_admin", "require_super"}
    ]
    assert len(admin_ops) > 15
    bad = []
    for method, path in admin_ops:
        status = user.request(method, fill(path)).status_code
        if status != 403:
            bad.append((method, path, status))
    # 在處理函式裡自己檢查權限的端點
    xlsx = {"file": ("x.xlsx", b"x", XLSX)}
    shift = {
        "effectiveFrom": "2027-01-01",
        "shifts": [{"name": "日班", "start": "08:00", "hours": 24}],
    }
    repair_id = su.get("/api/v1/repairs", headers={H: dataset_of("WJ1")}).json()["items"][0]["id"]
    for method, url, kwargs in (
        ("PUT", "/api/v1/settings", {"json": {
            "checkFrom": "2026-01-01", "offWeekdays": [], "stations": []}}),
        ("POST", "/api/v1/settings/shift-versions", {"json": shift}),
        ("DELETE", "/api/v1/settings/shift-versions/2027-01-01", {}),
        ("POST", "/api/v1/equip-levels/kpiv/import", {"files": xlsx}),
        ("POST", "/api/v1/equip-levels/qc/import", {"files": xlsx}),
        ("DELETE", f"/api/v1/repairs/{repair_id}", {}),
    ):
        status = user.request(method, url, **kwargs).status_code
        if status != 403:
            bad.append((method, url, status))
    assert not bad, bad


def test_plant_admin_cannot_reach_other_plant(app_ctx):
    su = setup_plants(app_ctx, ("WJ1", "WJ2"))
    padm = client_for(app_ctx, "padm_WJ2", dataset_of("WJ2"))
    ids = {u["username"]: u["id"] for u in su.get("/api/v1/users").json()}

    res = padm.post(
        "/api/v1/import",
        files={"file": ("WJ1-SIM-L1-數據庫-1229.xlsx", build("WJ1", **SIZE), XLSX)},
    )
    assert res.status_code == 403, res.text
    for target in ("user_WJ1", "padm_WJ1", "admin"):
        url = f"/api/v1/users/{ids[target]}"
        assert padm.patch(url, json={"isActive": False}).status_code == 404, target
        assert padm.post(f"{url}/reset-password", json={"password": PW}).status_code == 404
    base = {"displayName": "x", "password": PW}
    for i, role in enumerate((A.ROLE_SUPER, A.ROLE_MANAGER, A.ROLE_PLANT_ADMIN)):
        res = padm.post("/api/v1/users", json={**base, "username": f"evil{i}", "role": role})
        assert res.status_code == 403, (role, res.text)
    res = padm.post("/api/v1/users", json={**base, "username": "forced", "plant": "WJ1"})
    assert res.status_code == 201 and res.json()["plant"] == "WJ2"
    for change in ({"role": A.ROLE_PLANT_ADMIN}, {"plant": "WJ1"}):
        assert padm.patch(f"/api/v1/users/{ids['user_WJ2']}", json=change).status_code == 403


# --------------------------------------------------------------------------- (5) 登入失效


def test_sessions_die_on_disable_reset_password_change_and_move(app_ctx):
    su = app_ctx(ADMIN)

    def fresh(name):
        uid = add_user(su, name, A.ROLE_USER, "WJ3")
        c = client_for(app_ctx, name)
        assert c.get("/api/v1/auth/me").status_code == 200
        return uid, c

    def dead(c):
        assert c.get("/api/v1/auth/me").status_code == 401
        assert c.get("/api/v1/datasets").status_code == 401

    uid, c = fresh("disabled")
    assert su.patch(f"/api/v1/users/{uid}", json={"isActive": False}).status_code == 200
    dead(c)
    res = app_ctx().post("/api/v1/auth/login", json={"username": "disabled", "password": PW})
    assert res.status_code == 403
    # 重新啟用後舊權杖仍然無效
    su.patch(f"/api/v1/users/{uid}", json={"isActive": True})
    dead(c)

    uid, c = fresh("reset")
    res = su.post(f"/api/v1/users/{uid}/reset-password", json={"password": "another-pass-9"})
    assert res.status_code == 200
    dead(c)

    uid, c = fresh("moved")
    assert su.patch(f"/api/v1/users/{uid}", json={"plant": "WJ4"}).status_code == 200
    dead(c)

    _, c = fresh("selfchange")
    other = client_for(app_ctx, "selfchange")
    body = {"oldPassword": PW, "newPassword": "changed-pass-9"}
    assert c.post("/api/v1/auth/password", json=body).status_code == 200
    assert c.get("/api/v1/auth/me").status_code == 200  # 自己這台換發新權杖
    dead(other)
    res = app_ctx().post("/api/v1/auth/login", json={"username": "selfchange", "password": PW})
    assert res.status_code == 401
