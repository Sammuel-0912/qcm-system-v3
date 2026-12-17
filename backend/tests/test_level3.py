"""Level 3 管理（v2.33，spec §38）：清單、不良圖片上傳／更換／刪除、權限與匯出。"""

from __future__ import annotations

import datetime as dt
import io
from types import SimpleNamespace

import openpyxl
import pytest

from app.api.v1.level3_routes import _last_change
from app.services.storage import get_storage, key_from_url
from tests.test_rbac import ADMIN, ROOT, _import, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_station_display import WJ2, _minimal_workbook

URL = "/api/v1/level3"
V1213 = ROOT / "WJ1-DCS-PM1-數據庫-1213.xlsx"
ITEM = {"equipmentCode": "A0001", "kpovNo": "K00003"}  # 插線／端子未插到位，基準即 Level 3


def _image(fmt="PNG", color=(200, 60, 40)) -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (320, 240), color).save(buffer, format=fmt)
    return buffer.getvalue()


def _upload(client, data=None, name="ng.png", item=ITEM, replaces=None, **kw):
    body = {**item, **({"replaces": replaces} if replaces else {})}
    content = _image() if data is None else data
    return client.post(
        f"{URL}/photo", data=body, files={"file": (name, content, "image/png")}, **kw
    )


def _exists(url: str) -> bool:
    return get_storage().get(key_from_url(url)) is not None


def _workbook(path, scores=None):
    """最小數據庫；scores 可改「端子未插到位」的小y、大Y。"""
    _minimal_workbook(path)
    if scores:
        wb = openpyxl.load_workbook(path)
        ws = wb["KPOV-by 站"]
        ws.cell(4, 6).value, ws.cell(4, 7).value = scores
        wb.save(path)
    return path


@pytest.fixture()
def wj2(app_ctx, tmp_path):  # noqa: F811
    su = app_ctx(ADMIN)
    res = _import(su, _workbook(tmp_path / "a.xlsx"), f"{WJ2}-數據庫-1121.xlsx")
    assert res.status_code in (200, 201), res.text
    for name, plant in (("op1", "WJ1"), ("op2", "WJ2"), ("op2b", "WJ2")):
        su.post(
            "/api/v1/users",
            json={
                "username": name,
                "displayName": f"{name} 使用者",
                "password": f"{name}-password",
                "plant": plant,
            },
        )

    def login(name):
        return app_ctx({"username": name, "password": f"{name}-password"})

    return su, login


def test_list_only_current_level3(wj2):
    su, login = wj2
    body = login("op2").get(URL).json()
    assert body["dataset"] == WJ2 and body["total"] == len(body["items"])
    assert body["withPhoto"] == 0
    assert all(i["levelCurrent"] == 3 for i in body["items"])
    kpovs = su.get("/api/v1/kpov", params={"pageSize": 500}).json()["items"]
    expected = {(k["equipmentCode"], k["kpovNo"]) for k in kpovs if k["levelCurrent"] == 3}
    assert {(i["equipmentCode"], i["kpovNo"]) for i in body["items"]} == expected
    item = next(i for i in body["items"] if i["kpovNo"] == "K00003")
    assert item["station"] == "插線" and item["lastChange"] is None and item["photo"] is None


def test_last_change_skips_unchanged_and_future_events():
    """前後等級相同的維修、以及還沒生效的改善都不算「最近一次等級變化」。"""

    def event(kind, day, after):
        at = dt.datetime.fromisoformat(day)
        return SimpleNamespace(event_type=kind, effective_at=at, level_after=after)

    events = [
        event("IMPROVE", "2026-03-01", 1),
        event("DEGRADE", "2026-05-12", 3),
        event("DEGRADE", "2026-06-01", 3),
        event("IMPROVE", "2999-01-01", 0),
    ]
    assert _last_change(SimpleNamespace(level_baseline=3, events=events)) == {
        "date": "2026-05-12",
        "type": "DEGRADE",
        "label": "維修變差",
        "before": 1,
        "after": 3,
    }
    assert _last_change(SimpleNamespace(level_baseline=3, events=events[2:])) is None


def test_upload_replace_and_delete(wj2):
    _, login = wj2
    a, b = login("op2"), login("op2b")
    res = _upload(a)
    assert res.status_code == 201, res.text
    first = res.json()
    assert first["uploadedBy"] == "op2 使用者" and first["uploadedAt"].endswith("+00:00")
    assert a.get(first["url"]).content == _image()
    assert a.get(URL).json()["withPhoto"] == 1

    # 沒看到別人剛上傳的照片就送出：不可默默蓋掉，新檔也不留下
    files = {p for p in get_storage().root.rglob("level3/*")}
    assert _upload(b).status_code == 409
    assert {p for p in get_storage().root.rglob("level3/*")} == files
    assert _exists(first["url"])

    # 同廠的人可以更換；舊檔清掉，每項仍只有一張
    second = _upload(b, _image("JPEG", (0, 0, 255)), "b.jpg", replaces=first["url"]).json()
    assert second["id"] == first["id"] and second["uploadedBy"] == "op2b 使用者"
    assert not _exists(first["url"]) and a.get(first["url"]).status_code == 404
    assert a.get(URL).json()["withPhoto"] == 1

    # 以舊畫面刪除不可刪到新照片；同廠任何人都能刪
    path = f"{URL}/photo/{first['id']}"
    assert a.delete(path, params={"photoUrl": first["url"]}).status_code == 409
    assert _exists(second["url"])
    assert a.delete(path, params={"photoUrl": second["url"]}).status_code == 204
    assert not _exists(second["url"]) and a.get(URL).json()["withPhoto"] == 0
    assert a.delete(path, params={"photoUrl": second["url"]}).status_code == 404


def test_upload_validation(wj2):
    _, login = wj2
    c = login("op2")
    assert _upload(c, name="ng.gif").status_code == 422
    assert _upload(c, b"").status_code == 422
    assert _upload(c, b"<script>alert(1)</script>", "x.jpg").status_code == 422
    assert _upload(c, b"0" * (10 * 1024 * 1024 + 1)).status_code == 413
    # 不是 Level 3、或不存在的項目
    assert _upload(c, item={"equipmentCode": "OT20000002", "kpovNo": "K00002"}).status_code == 409
    assert _upload(c, item={"equipmentCode": "X", "kpovNo": "K99999"}).status_code == 409
    # 副檔名以實際內容為準
    assert _upload(c, _image("WEBP"), "ng.jpg").json()["url"].endswith(".webp")


def test_permissions(wj2, app_ctx):  # noqa: F811
    _, login = wj2
    photo = _upload(login("op2")).json()
    path, params = f"{URL}/photo/{photo['id']}", {"photoUrl": photo["url"]}

    guest = app_ctx()
    assert guest.get(URL).status_code == 401
    assert _upload(guest).status_code == 401
    assert guest.delete(path, params=params).status_code == 401
    assert guest.get(photo["url"]).status_code == 401

    other, header = login("op1"), {"X-QCM-Dataset": WJ2}
    assert other.get(URL, headers=header).status_code == 403
    assert _upload(other, headers=header).status_code == 403
    assert other.delete(path, params=params, headers=header).status_code == 403
    assert other.get(f"{URL}/export", params={"dataset": WJ2}).status_code == 403
    assert other.get(photo["url"]).status_code == 404
    assert login("op2b").get(photo["url"]).status_code == 200


def test_photo_survives_reimport_and_improvement(wj2, tmp_path):
    su, login = wj2
    c = login("op2")
    url = _upload(c).json()["url"]

    def photo_after(scores, day):
        res = _import(su, _workbook(tmp_path / "b.xlsx", scores), f"{WJ2}-數據庫-{day}.xlsx")
        assert res.status_code in (200, 201), res.text
        found = [i for i in c.get(URL).json()["items"] if i["kpovNo"] == "K00003"]
        return found[0]["photo"]["url"] if found else None

    assert photo_after(None, 1122) == url
    # 改善後不再列出，但照片保留；變回 Level 3 時再出現
    assert photo_after((2, 2), 1123) is None
    assert _exists(url)
    assert photo_after((8, 8), 1124) == url


def test_export_with_thumbnail(wj2):
    _, login = wj2
    c = login("op2")
    _upload(c)
    res = c.get(f"{URL}/export", params={"dataset": WJ2})
    assert res.status_code == 200 and "Level3" in res.headers["content-disposition"]
    ws = openpyxl.load_workbook(io.BytesIO(res.content)).active
    rows = list(ws.iter_rows(values_only=True))
    assert rows[0][:4] == ("站別", "設備ID", "KPOV 編號", "KPOV 名稱")
    assert len(rows) - 1 == c.get(URL).json()["total"]
    row = next(r for r in rows if r[2] == "K00003")
    assert row[6] == "尚無盤查資料" and row[8] == "未變化過" and row[10] == "op2 使用者"
    assert len(ws._images) == 1


@pytest.mark.skipif(not V1213.exists(), reason="需要 WJ1-DCS-PM1-數據庫-1213.xlsx")
def test_real_workbook_matches_overview(app_ctx):  # noqa: F811
    su = app_ctx(ADMIN)
    assert _import(su, V1213, V1213.name).status_code in (200, 201)
    body = su.get(URL).json()
    assert [(i["equipmentCode"], i["kpovNo"]) for i in body["items"]] and body["total"] == 6
    kpovs = su.get("/api/v1/kpov", params={"level": 3, "pageSize": 500}).json()
    assert kpovs["total"] == 6
    assert {(i["equipmentCode"], i["kpovNo"]) for i in body["items"]} == {
        (k["equipmentCode"], k["kpovNo"]) for k in kpovs["items"]
    }
