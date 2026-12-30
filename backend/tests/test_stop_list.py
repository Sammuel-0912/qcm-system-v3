"""1pcs 停線清單：初始 10 項、頁面上增刪改與換圖、權限。"""

from __future__ import annotations

import io

import pytest
from PIL import Image

from app.db import SessionLocal
from app.services import stop_list
from app.services.stop_list import seed_stop_list, stop_items
from tests.test_rbac import ADMIN, _import, app_ctx  # noqa: F401
from tests.test_station_display import _minimal_workbook

URL = "/api/v1/stop-list"
PM1 = "WJ1-DCS-PM1"
H = {"X-QCM-Dataset": PM1}


def _image(kind: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(buffer, kind)
    return buffer.getvalue()


def _png() -> tuple:
    return ("a.png", _image("PNG"), "image/png")


def _form(**changes):
    return {
        "station": "鎖後蓋",
        "processUnit": "組立",
        "kpovName": "漏裝",
        "kpovNo": "K00049",
        "level": "2",
        "reason": "漏絕緣片",
        **changes,
    }


@pytest.fixture
def seed_dir(tmp_path, monkeypatch):
    """清單文字用正式的，圖片用測試圖：現場照片不在程式庫裡。"""
    folder = tmp_path / "seed"
    folder.mkdir()
    source = stop_list.SEED_DIR / f"{PM1}.json"
    (folder / source.name).write_bytes(source.read_bytes())
    for n in range(1, 11):
        (folder / f"{n:02}.webp").write_bytes(_image("WEBP"))
    monkeypatch.setattr(stop_list, "SEED_DIR", folder)
    return folder


@pytest.fixture
def su(seed_dir, app_ctx, tmp_path):  # noqa: F811
    client = app_ctx(ADMIN)
    path = _minimal_workbook(tmp_path / f"{PM1}-數據庫-1228.xlsx")
    assert _import(client, path, path.name).status_code == 200
    with SessionLocal() as session:
        seed_stop_list(session)
    client.ctx = app_ctx
    return client


def test_seed_matches_list_and_only_once(su):
    data = su.get(URL, headers=H).json()
    assert data["line"] == "PM1" and data["editable"] is True
    rows = [(i["station"], i["kpovNo"], i["level"]) for i in data["items"]]
    assert rows == [
        ("鎖PWB", "K00026", 3),
        ("軟銅排1", "K00026", 3),
        ("固定絕緣片/PWB板", "K00048", 3),
        ("固定絕緣片/PWB板", "K00053", 3),
        ("鎖螺柱", "K00020", 3),
        ("鎖軟銅排2", "K00020", 3),
        ("散熱膏塗布", "K00288", 0),
        ("鎖後蓋", "K00049", 2),
        ("鎖PWB", "K00004", 1),
        ("鎖電感", "K00004", 1),
    ]
    urls = {i["photoUrl"] for i in data["items"]}
    assert len(urls) == 10
    for url in urls:
        res = su.get(url)
        assert res.status_code == 200 and res.headers["content-type"] == "image/webp"
    # 全部刪光後重新啟動，不會又帶回來
    for item in data["items"]:
        assert su.delete(f"{URL}/{item['id']}", headers=H).status_code == 200
    with SessionLocal() as session:
        seed_stop_list(session)
        assert stop_items(session, PM1) == []


def test_seed_without_photos(seed_dir, app_ctx):  # noqa: F811
    for photo in seed_dir.glob("*.webp"):
        photo.unlink()
    app_ctx(ADMIN)
    with SessionLocal() as session:
        seed_stop_list(session)
        items = stop_items(session, PM1)
    assert len(items) == 10 and all(i.photo_url is None for i in items)


def test_edit_and_photo(su):
    res = su.post(URL, headers=H, data=_form(), files={"file": _png()})
    assert res.status_code == 201
    item = res.json()["items"][-1]
    assert item["station"] == "鎖後蓋" and su.get(item["photoUrl"]).status_code == 200

    # 只改文字：圖片不變
    body = _form(reason="第一行\r\n第二行", updatedAt=item["updatedAt"])
    changed = su.put(f"{URL}/{item['id']}", headers=H, data=body).json()["items"][-1]
    assert changed["reason"] == "第一行\n第二行" and changed["photoUrl"] == item["photoUrl"]
    # 拿舊的內容來存會被擋
    assert su.put(f"{URL}/{item['id']}", headers=H, data=body).status_code == 409

    # 換圖：舊圖刪掉
    res = su.put(
        f"{URL}/{item['id']}",
        headers=H,
        data=_form(updatedAt=changed["updatedAt"]),
        files={"file": _png()},
    )
    swapped = res.json()["items"][-1]
    assert swapped["photoUrl"] != item["photoUrl"]
    assert su.get(item["photoUrl"]).status_code == 404
    # 移除圖片
    body = _form(updatedAt=swapped["updatedAt"], removePhoto="true")
    res = su.put(f"{URL}/{item['id']}", headers=H, data=body)
    assert res.json()["items"][-1]["photoUrl"] is None
    assert su.get(swapped["photoUrl"]).status_code == 404

    for bad in ({"station": " "}, {"reason": " "}, {"level": "4"}, {"level": ""}):
        assert su.post(URL, headers=H, data=_form(**bad)).status_code == 422
    fake = {"file": ("a.png", b"not an image", "image/png")}
    assert su.post(URL, headers=H, data=_form(), files=fake).status_code == 422
    assert len(su.get(URL, headers=H).json()["items"]) == 11


def test_permissions(su):
    for name, role, plant in (("wj1-u", "user", "WJ1"), ("wj2-a", "plant_admin", "WJ2")):
        made = su.post(
            "/api/v1/users",
            json={
                "username": name,
                "displayName": name,
                "password": "test-pass-1234",
                "role": role,
                "plant": plant,
            },
        )
        assert made.status_code == 201, made.text
    item = su.get(URL, headers=H).json()["items"][0]

    viewer = su.ctx({"username": "wj1-u", "password": "test-pass-1234"})
    assert viewer.get(URL, headers=H).json()["editable"] is False
    assert viewer.get(item["photoUrl"]).status_code == 200
    assert viewer.post(URL, headers=H, data=_form()).status_code == 403
    assert viewer.delete(f"{URL}/{item['id']}", headers=H).status_code == 403

    other = su.ctx({"username": "wj2-a", "password": "test-pass-1234"})
    assert other.get(URL, headers=H).status_code == 403
    assert other.get(item["photoUrl"]).status_code == 404
