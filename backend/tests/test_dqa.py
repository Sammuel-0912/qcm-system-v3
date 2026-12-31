"""DQA 與 MQA 用同格式、同檔名的 Excel，資料要完全分開（v2.83，spec §87）。假資料。"""

from __future__ import annotations

from io import BytesIO

import pytest
from openpyxl import load_workbook

from app.api.deps import MODULE_HEADER
from app.importer.mapping import PM1_DATASET, line_rules
from app.services import auth as A
from app.services.site_settings import default_settings, line_models
from tests.prodsim.workbook import build
from tests.test_equip_library import G5, KPIV_HEADER, _book
from tests.test_plant_isolation import (
    H,
    SIZE,
    add_user,
    client_for,
    make_objects,
    png,
    scoped,
)
from tests.test_rbac import ADMIN, XLSX, app_ctx  # noqa: F401  (app_ctx 為 fixture)

LINE = "WJ1-SIM-L1"
FILE = f"{LINE}-數據庫-1229.xlsx"


def upload(client, seed=0, name=FILE, plant="WJ1"):
    return client.post(
        "/api/v1/import", files={"file": (name, build(plant, seed=seed, **SIZE), XLSX)}
    )


def side(app_ctx, module: str, login=ADMIN):  # noqa: F811
    c = app_ctx(login)
    c.headers[H] = LINE
    if module == A.DQA:
        c.headers[MODULE_HEADER] = "dqa"
    return c


def snapshot(client) -> dict:
    """這個模塊看到的一切：所有不帶路徑參數的資料集查詢，加上總覽與資料集清單。"""
    from app.main import app

    paths = [
        path
        for path, item in app.openapi()["paths"].items()
        if "get" in item and "{" not in path and scoped("GET", path) and "export" not in path
    ]
    assert len(paths) > 15
    paths += [
        "/api/v1/datasets",
        "/api/v1/overview?path=WJ1/SIM/L1",
        "/api/v1/overview/plants",
        "/api/v1/overview/broadcast",
    ]
    paths.remove("/api/v1/risk/pair")  # 隨機出題，每次本來就不同
    out = {}
    for path in paths:
        res = client.get(path)
        out[path] = (res.status_code, res.json())
    return out


def differences(a, b, at="") -> list[str]:
    if at.endswith(("/since", "/generatedAt")):  # 由現在時間算出來
        return []
    if isinstance(a, dict) and isinstance(b, dict) and a.keys() == b.keys():
        return [d for k in a for d in differences(a[k], b[k], f"{at}/{k}")]
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)) and len(a) == len(b):
        return [d for i, (x, y) in enumerate(zip(a, b)) for d in differences(x, y, f"{at}/{i}")]
    return [] if a == b else [f"{at}: {a!r} != {b!r}"[:300]]


def stop_item(client):
    data = {"station": "WJ1站0", "kpovName": "不良項0", "level": "3", "reason": "測試"}
    photo = {"file": ("a.png", png(), "image/png")}
    return client.post("/api/v1/stop-list", data=data, files=photo)


def change_everything(client) -> dict:
    ids = make_objects(client)
    res = stop_item(client)
    assert res.status_code == 201, res.text
    ids["stop"] = res.json()["items"][-1]["id"]
    item = client.get("/api/v1/check-item-settings").json()["items"][0]
    res = client.put(f"/api/v1/check-item-settings/{item['id']}/active", json={"active": False})
    assert res.status_code == 200, res.text
    ids["check_item"] = item["id"]
    return ids


def test_keys():
    key = A.module_key(LINE, A.DQA)
    assert key != LINE and A.module_key(key, A.DQA) == key
    assert (A.module_of(key), A.module_of(LINE), A.module_of(None)) == ("dqa", "mqa", "mqa")
    assert A.base_key(key) == A.module_key(key, A.MQA) == LINE
    assert A.dataset_plant(key) == A.dataset_plant(A.module_key("WJ1", A.DQA)) == "WJ1"
    # 線別剛好叫 DQA 的檔案仍是 MQA 的線
    assert A.module_of(A.parse_dataset_filename("WJ1-DCS-DQA-數據庫-1228.xlsx").key) == "mqa"


def test_line_specific_rules_follow_the_line():
    pm1 = A.module_key(PM1_DATASET, A.DQA)
    assert line_rules(pm1) is line_rules(PM1_DATASET)
    assert line_models(pm1) == line_models(PM1_DATASET) != []
    assert default_settings(pm1).station_names == default_settings(PM1_DATASET).station_names


@pytest.mark.parametrize("target,other", [(A.DQA, A.MQA), (A.MQA, A.DQA)])
def test_changes_stay_in_their_module(app_ctx, target, other):  # noqa: F811
    here, there = side(app_ctx, target), side(app_ctx, other)
    assert upload(there, seed=1).status_code == 200
    # 另一邊有資料，這一邊仍是空的
    assert here.get("/api/v1/level3").status_code == 404
    assert here.get("/api/v1/datasets").json() == []

    before = snapshot(there)
    assert upload(here, seed=2).status_code == 200
    ids = change_everything(here)
    assert differences(snapshot(there), before) == []
    assert here.get("/api/v1/level3").json() != before["/api/v1/level3"][1]

    # 另一邊拿 id 也碰不到
    for method, path, body in [
        ("GET", f"/repairs/{ids['repair_id']}", None),
        ("GET", f"/complaints/{ids['complaint_id']}", None),
        ("PUT", f"/repairs/{ids['repair_id']}/eight-d", {"cause_occur": "x"}),
        ("DELETE", f"/repairs/{ids['repair_id']}", None),
        ("DELETE", f"/stop-list/{ids['stop']}", None),
        ("PUT", f"/check-item-settings/{ids['check_item']}/active", {"active": True}),
        ("DELETE", f"/level3/photo/{ids['level3']['id']}?photoUrl=x", None),
    ]:
        res = there.request(method, "/api/v1" + path, json=body)
        assert res.status_code == 404, (path, res.text)
    assert differences(snapshot(there), before) == []

    # 這一邊重新匯入，另一邊照樣生效
    assert upload(here, seed=3).status_code == 200
    assert differences(snapshot(there), before) == []


def test_dqa_names_kpis_history_and_downloads(app_ctx):  # noqa: F811
    dqa = side(app_ctx, A.DQA)
    assert dqa.get("/api/v1/modules/kpis").json()["dqaLevel3"] is None
    res = upload(dqa)
    assert res.json()["batch"]["dataset"] == LINE
    me = dqa.get("/api/v1/auth/me").json()
    assert me["datasets"] == [] and [d["key"] for d in me["dqaDatasets"]] == [LINE]
    level3 = dqa.get("/api/v1/level3").json()
    kpis = dqa.get("/api/v1/modules/kpis").json()
    assert (kpis["lines"], kpis["level3"]) == (0, 0) and kpis["dqaLevel3"] > 0
    assert level3["dataset"] == LINE

    # 內部代號不會出現在任何回應裡
    change_everything(dqa)
    for path, (_, body) in snapshot(dqa).items():
        assert "@DQA" not in str(body), path
    assert upload(side(app_ctx, A.MQA)).status_code == 200
    rows = dqa.get("/api/v1/import/history").json()
    assert [(r["module"], r["dataset"], r["isActive"]) for r in rows] == [
        ("mqa", LINE, True),
        ("dqa", LINE, True),
    ]
    # 瀏覽器直接下載帶不了 header，用 ?module=
    plain = app_ctx(ADMIN)
    marker = "只在DQA的措施"
    repair = dqa.get("/api/v1/repairs").json()["items"][0]["id"]
    dqa.put(f"/api/v1/repairs/{repair}/eight-d", json={"cause_occur": marker})
    found = {}
    for query in ("", "&module=dqa"):
        res = plain.get(f"/api/v1/repairs/export?dataset={LINE}{query}")
        assert res.status_code == 200
        assert "%40" not in res.headers["content-disposition"]
        book = load_workbook(BytesIO(res.content), read_only=True)
        found[query] = any(marker in map(str, row) for ws in book for row in ws.values)
    assert found == {"": False, "&module=dqa": True}
    assert plain.get("/api/v1/datasets", headers={MODULE_HEADER: "xyz"}).status_code == 422


def test_dqa_permissions_same_as_mqa(app_ctx):  # noqa: F811
    su = side(app_ctx, A.DQA)
    assert upload(su).status_code == 200
    for name, role, plant in [
        ("own", A.ROLE_PLANT_ADMIN, "WJ1"),
        ("other", A.ROLE_PLANT_ADMIN, "WJ2"),
        ("plain", A.ROLE_USER, "WJ1"),
        ("boss", A.ROLE_MANAGER, None),
    ]:
        add_user(su, name, role, plant)
    got = {}
    for name in ("own", "other", "plain", "boss"):
        c = client_for(app_ctx, name, LINE)
        c.headers[MODULE_HEADER] = "dqa"
        got[name] = tuple(
            r.status_code for r in (upload(c), c.get("/api/v1/level3"), stop_item(c))
        )
    assert got == {
        "own": (200, 200, 201),
        "other": (403, 403, 403),
        "plain": (403, 200, 403),
        "boss": (403, 200, 403),
    }
    # 照片同樣只給有該廠權限的人看
    url = su.get("/api/v1/stop-list").json()["items"][0]["photoUrl"]
    assert client_for(app_ctx, "plain").get(url).status_code == 200
    assert client_for(app_ctx, "other").get(url).status_code == 404


def test_equipment_library_is_separate(app_ctx, tmp_path):  # noqa: F811
    mqa, dqa = side(app_ctx, A.MQA), side(app_ctx, A.DQA)
    assert upload(mqa).status_code == upload(dqa).status_code == 200
    url = "/api/v1/equip-levels/kpiv"
    for client, count in ((mqa, 1), (dqa, 2)):
        rows = [
            ["WJ1", "SIM", "L1", "SPU", "站", "機台", f"D{n}", "壓力", G5, ""]
            for n in range(count)
        ]
        path = _book(tmp_path / f"{count}.xlsx", "KPIV參數管理分級", KPIV_HEADER, rows)
        with open(path, "rb") as fh:
            res = client.post(f"{url}/import", files={"file": ("k.xlsx", fh, XLSX)})
        assert res.status_code == 200, res.text
    for client, count in ((mqa, 1), (dqa, 2)):
        body = client.get(url).json()
        assert (body["plant"], len(body["rows"]), len(body["history"])) == ("WJ1", count, 1)
    # 模塊頁「設備參數 4、5 級」只算 MQA
    assert mqa.get("/api/v1/modules/kpis").json()["highGradeDevices"] == 1
