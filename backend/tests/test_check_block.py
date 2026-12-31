"""1pcs 停線清單的項目點檢異常也會 Block（v2.78，spec §82）。

- 站別＋KPOV 都和清單相同才算；下一次點檢正常就解除。
- 出現在廣播、站別地圖，不算製程件數、不在氣泡圖（v2.79）。
"""

from __future__ import annotations

import pytest

from tests.test_check_settings import URL as ITEMS_URL
from tests.test_check_settings import H, _body, _get, _param, _shoot, line  # noqa: F401
from tests.test_rbac import app_ctx  # noqa: F401

STOP_URL = "/api/v1/stop-list"


def _blocks(line, window="day"):  # noqa: F811
    alerts = line.su.get("/api/v1/broadcast", params={"window": window}, headers=H).json()["alerts"]
    return [a for a in alerts if a["kind"] == "block"]


def _stop(line, item, **changes) -> dict:  # noqa: F811
    form = {
        "station": item["station"], "kpovName": item["kpovName"], "kpovNo": item["kpovNo"] or "",
        "level": "3", "reason": "功能測試無法100%攔截", **changes,
    }
    res = line.su.post(STOP_URL, headers=H, data=form)
    assert res.status_code in (200, 201), res.text
    return res.json()["items"][-1]


def _station_blocks(line, code) -> int:  # noqa: F811
    stations = line.su.get("/api/v1/station-risk", headers=H).json()["stations"]
    return stations.get(code, {"blocks": 0})["blocks"]


def _overview(line) -> dict:  # noqa: F811
    res = line.su.get(
        "/api/v1/overview", params={"path": H["X-QCM-Dataset"].replace("-", "/")}, headers=H
    )
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture
def item(line):  # noqa: F811
    return next(i for i in _get(line)["items"] if i["kind"] == "level3")


def test_warn_blocks_until_next_ok(line, item):  # noqa: F811
    bubbles = _overview(line)["bubbles"]
    # 不在清單內的異常不會 Block
    assert _shoot(line, item, status="warn").status_code == 201
    assert _blocks(line) == []

    _stop(line, item)
    [block] = _blocks(line)
    assert (block["source"], block["kpovNo"], block["equipmentCode"], block["checkContent"]) == (
        "check", item["kpovNo"], item["equipmentCode"], item["checkContent"],
    )
    assert block["level"] == 3 and len(_blocks(line, "year")) == 1  # 不看期間
    assert _station_blocks(line, item["equipmentCode"]) == 1
    data = _overview(line)
    assert data["openRepairs"] == 0  # 不算製程件數
    assert data["bubbles"] == bubbles  # 氣泡圖只放製程維修（v2.79）

    # 再次異常仍是同一筆；下一次正常就解除；之後又異常會再出現
    assert _shoot(line, item, status="warn").status_code == 201
    assert len(_blocks(line)) == 1
    assert _shoot(line, item, status="ok").status_code == 201
    assert _blocks(line) == [] and _station_blocks(line, item["equipmentCode"]) == 0
    assert _shoot(line, item, status="warn").status_code == 201
    assert len(_blocks(line)) == 1


def test_needs_same_station_and_kpov(line, item):  # noqa: F811
    assert _shoot(line, item, status="warn").status_code == 201
    param = _param(_get(line))
    assert _shoot(line, param, status="warn").status_code == 201
    _stop(line, item, kpovNo="K99999")  # 同站別、不同 KPOV
    _stop(line, item, station="別的站")  # 同 KPOV、不同站別
    assert _blocks(line) == []
    # 沒填編號改比名稱；重複列兩次也只有一筆；設備參數不算
    _stop(line, item, kpovNo="")
    _stop(line, item)
    assert [b["kpovNo"] for b in _blocks(line)] == [item["kpovNo"]]


def test_each_check_item_released_on_its_own(line, item):  # noqa: F811
    grade = _get(line)["grades"]["level3"][0]
    body = _body(item, checkContent="第二項點檢", grade=grade, frequency="每 2 小時")
    res = line.su.post(ITEMS_URL, headers=H, json=body)
    assert res.status_code == 201, res.text
    second = next(i for i in _get(line)["items"] if i["checkContent"] == "第二項點檢")
    _stop(line, item)
    for i in (item, second):
        assert _shoot(line, i, status="warn").status_code == 201
    assert len(_blocks(line)) == 2
    assert _shoot(line, second, status="ok").status_code == 201
    assert [b["checkContent"] for b in _blocks(line)] == [item["checkContent"]]


def test_gone_when_removed_from_list_or_disabled(line, item):  # noqa: F811
    assert _shoot(line, item, status="warn").status_code == 201
    stop = _stop(line, item)
    assert len(_blocks(line)) == 1
    res = line.su.request(
        "DELETE", f"{STOP_URL}/{stop['id']}", headers=H, params={"updatedAt": stop["updatedAt"]}
    )
    assert res.status_code in (200, 204), res.text
    assert _blocks(line) == []
    _stop(line, item)
    assert len(_blocks(line)) == 1
    current = next(i for i in _get(line)["items"] if i["id"] == item["id"])
    res = line.su.put(
        f"{ITEMS_URL}/{item['id']}/active",
        headers=H,
        json={"active": False, "updatedAt": current.get("updatedAt")},
    )
    assert res.status_code == 200, res.text
    assert _blocks(line) == []


def test_swapped_display_names(line, item):  # noqa: F811
    """現場名稱優先：兩站名稱互換時，清單寫的是現場名稱，不能對到另一站。"""
    from app.db import SessionLocal
    from app.services import block

    seen = []

    def stations(*_a, **_k):
        return seen

    old, block.station_list = block.station_list, stations
    try:
        assert _shoot(line, item, status="warn").status_code == 201
        _stop(line, item, station="甲站")
        from app.models import ImportBatch

        for code, expected in ((item["equipmentCode"], 1), ("OTHER", 0)):
            other = "OTHER" if code != "OTHER" else item["equipmentCode"]
            seen[:] = [
                {"equipmentCode": code, "station": "乙站", "displayName": "甲站"},
                {"equipmentCode": other, "station": "甲站", "displayName": "乙站"},
            ]
            with SessionLocal() as session:
                batch = session.query(ImportBatch).filter_by(dataset=H["X-QCM-Dataset"]).one()
                assert len(block.check_blocks(session, batch)) == expected
    finally:
        block.station_list = old
