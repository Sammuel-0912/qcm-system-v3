"""短期、長期對策照片（v2.42，spec §47）。"""

from __future__ import annotations

from app.services.measure_photos import MAX_PER_SLOT
from tests.test_eight_d_edit import H, V1213, _all, _post
from tests.test_level3 import _exists, _image
from tests.test_rbac import ADMIN, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_record_create import YESTERDAY, _users, needs_1213


def _add(client, path, slot="short", data=None):
    return client.post(
        f"/api/v1/{path}/photos",
        data={"slot": slot},
        files={"file": ("a.png", _image() if data is None else data, "image/png")},
        headers=H,
    )


def _photos(client, path):
    return client.get(f"/api/v1/{path}", headers=H).json()["photos"]


@needs_1213
def test_measure_photos_survive_reimport_and_follow_deletion(app_ctx):  # noqa: F811
    su = app_ctx(ADMIN)
    raw = V1213.read_bytes()
    _post(su, raw)
    op1, _ = _users(su, app_ctx)
    for name, role, plant in (("mgr", "manager", None), ("far", "user", "WJ2")):
        res = su.post(
            "/api/v1/users",
            json={"username": name, "displayName": name, "password": f"{name}-password",
                  "role": role, "plant": plant},
        )
        assert res.status_code in (200, 201), res.text
    mgr = app_ctx({"username": "mgr", "password": "mgr-password"})
    far = app_ctx({"username": "far", "password": "far-password"})

    row = next(r for r in _all(su, "/api/v1/repairs") if r["serialNo"])
    path = f"repairs/{row['id']}"
    first = _add(op1, path)
    assert first.status_code == 201, first.text
    photo = first.json()
    assert photo["slot"] == "short" and photo["uploadedBy"] == "OP1"
    assert _add(op1, path, "long").status_code == 201
    # 不合格的檔案與位置
    assert _add(op1, path, "other").status_code == 422
    assert _add(op1, path, data=b"not an image").status_code == 422
    assert _add(op1, "repairs/999999").status_code == 404
    # 管理層能看不能改；別廠看不到
    assert _add(mgr, path).status_code == 403
    assert mgr.get(photo["url"]).status_code == 200
    assert op1.get(photo["url"]).status_code == 200
    assert far.get(photo["url"]).status_code == 404
    assert _add(far, path).status_code == 403
    # 每種最多 6 張，兩種分開算
    for _ in range(MAX_PER_SLOT - 1):
        assert _add(op1, path).status_code == 201
    assert _add(op1, path).status_code == 409
    assert _add(op1, path, "long").status_code == 201

    # v2.48：基本資料、改善對策照片
    for slot in ("basic", "action"):
        assert _add(op1, path, slot).status_code == 201
    assert {p["slot"] for p in _photos(op1, path)} == {"short", "long", "basic", "action"}

    complaint = _all(su, "/api/v1/complaints")[0]
    assert _add(op1, f"complaints/{complaint['id']}").status_code == 201

    # 刪一張：檔案也刪；不能拿別筆紀錄的路徑刪
    other = next(r for r in _all(su, "/api/v1/repairs") if r["id"] != row["id"])
    target = f"photos/{photo['id']}"
    assert op1.delete(f"/api/v1/repairs/{other['id']}/{target}", headers=H).status_code == 404
    assert mgr.delete(f"/api/v1/{path}/{target}", headers=H).status_code == 403
    assert op1.delete(f"/api/v1/{path}/{target}", headers=H).status_code == 204
    assert not _exists(photo["url"])
    before = [p["url"] for p in _photos(op1, path)]
    assert len(before) == MAX_PER_SLOT + 3

    # 重新匯入：紀錄換了 id，照片還在
    _post(su, raw)
    again = next(
        r for r in _all(su, "/api/v1/repairs")
        if (r["serialNo"], r["kpovNo"], r["equipmentCode"])
        == (row["serialNo"], row["kpovNo"], row["equipmentCode"])
    )
    assert again["id"] != row["id"]
    assert [p["url"] for p in _photos(op1, f"repairs/{again['id']}")] == before
    assert len(_photos(op1, f"complaints/{_all(su, '/api/v1/complaints')[0]['id']}")) == 1

    # 刪除系統新增的紀錄：照片跟著刪，同序號重建時不會帶出舊照片
    k = op1.get("/api/v1/records/form-options", headers=H).json()["kpovs"][0]
    form = {"serialNo": "PHOTO001", "testedAt": f"{YESTERDAY}T08:30:00+08:00",
            "kpovNo": k["kpovNo"], "equipmentCode": k["equipmentCode"]}
    rid = op1.post("/api/v1/repairs", json=form, headers=H).json()["id"]
    url = _add(op1, f"repairs/{rid}").json()["url"]
    assert op1.delete(f"/api/v1/repairs/{rid}", headers=H).status_code == 200
    assert not _exists(url)
    rid = op1.post("/api/v1/repairs", json=form, headers=H).json()["id"]
    assert _photos(op1, f"repairs/{rid}") == []
