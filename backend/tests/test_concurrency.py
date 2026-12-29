"""多人同時使用（v2.62，spec §66）：同時存檔、連按、匯入期間存檔、壞檔案、極端輸入都不可以 500 或弄丟資料。

資料是 prodsim 產生的假數據庫，不需要現場的 Excel。大量使用者的模擬見 tests/prodsim。
"""

from __future__ import annotations

import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from tests.prodsim.simulate import repair_form, upload_file
from tests.prodsim.workbook import build
from tests.test_rbac import ADMIN, app_ctx  # noqa: F401  (app_ctx 為 fixture)

H = {"X-QCM-Dataset": "WJ1-SIM-L1"}
BOOK = build("WJ1", repairs=40, alarms=20)


def _together(n: int, work) -> list:
    """n 個人在同一瞬間送出。"""
    gate = threading.Barrier(n)

    def run(i: int):
        gate.wait()
        return work(i)

    with ThreadPoolExecutor(n) as pool:
        return list(pool.map(run, range(n)))


def _import(client, raw: bytes = BOOK):
    return client.post("/api/v1/import", files=upload_file("WJ1", raw))


def _repair(client, serial: str, k: int = 7, **extra):
    return client.post("/api/v1/repairs", json={**repair_form(serial, k), **extra}, headers=H)


def _serials(client) -> list[str]:
    body = client.get(
        "/api/v1/repairs", params={"source": "system", "pageSize": 50}, headers=H
    ).json()
    return sorted(i["serialNo"] for i in body["items"])


@pytest.fixture()
def su(app_ctx):
    client = app_ctx(ADMIN)
    assert _import(client).status_code == 200
    return client


# --------------------------------------------------------------------------- 同一條線同時存檔


def test_eight_people_save_on_one_line(su):
    res = _together(8, lambda i: _repair(su, f"SAME-{i}"))
    assert [r.status_code for r in res] == [201] * 8
    assert _serials(su) == [f"SAME-{i}" for i in range(8)]
    # 批次的筆數也要對得上，不能互相覆蓋
    counts = su.get("/api/v1/import/history").json()[0]["rowCounts"]
    assert counts["repairs"] == 40 + 8


def test_double_click_saves_one_repair(su):
    codes = sorted(r.status_code for r in _together(5, lambda i: _repair(su, "DOUBLE-1")))
    assert codes == [201, 409, 409, 409, 409]
    assert _serials(su) == ["DOUBLE-1"]


def test_double_click_saves_one_complaint(su):
    """沒有 8D 編號也沒有序號的客訴沒有識別欄位，連按以前會存成好幾筆。"""
    form = {
        "complainedAt": "2026-12-01",
        "customer": "客戶甲",
        "kpovNo": "K00001",
        "equipmentCode": "OT00000001",
    }

    def post(body):
        return su.post("/api/v1/complaints", json=body, headers=H)

    codes = sorted(r.status_code for r in _together(4, lambda i: post(form)))
    assert codes == [201, 409, 409, 409]
    # 存完之後再新增一筆相同的是允許的（spec §43），只擋同時送出的
    assert post(form).status_code == 201


def test_save_and_delete_together(su):
    ids = [_repair(su, f"GONE-{i}").json()["id"] for i in range(4)]

    def work(i: int):
        if i < 4:
            return su.delete(f"/api/v1/repairs/{ids[i]}", headers=H)
        return _repair(su, f"STAY-{i}")

    res = _together(8, work)
    assert [r.status_code for r in res] == [200] * 4 + [201] * 4
    assert _serials(su) == [f"STAY-{i}" for i in range(4, 8)]


def test_waiting_too_long_is_503_and_nothing_saved(su, monkeypatch):
    from app.services import write_lock as W

    monkeypatch.setattr(W, "SAVE_WAIT", 0.1)
    with W._lock_of("WJ1-SIM-L1"):
        res = _repair(su, "BUSY-1")
        assert su.get("/api/v1/repairs", headers=H).status_code == 200  # 查詢不受影響
    assert res.status_code == 503 and "還沒有存" in res.json()["detail"]
    assert _serials(su) == []
    assert _repair(su, "BUSY-1").status_code == 201  # 鎖有放掉


# --------------------------------------------------------------------------- 匯入


def test_repairs_saved_during_import_survive(su, monkeypatch):
    """匯入讀完舊批次之後才存的維修，以前會寫進剛被換掉的舊批次而消失。"""
    from app.importer import excel

    reading, original = threading.Event(), excel._import_all

    def slow(*args, **kwargs):
        original(*args, **kwargs)
        reading.set()
        time.sleep(0.6)

    monkeypatch.setattr(excel, "_import_all", slow)
    with ThreadPoolExecutor(4) as pool:
        job = pool.submit(_import, su)
        assert reading.wait(20)
        saved = list(pool.map(lambda i: _repair(su, f"DURING-{i}"), range(3)))
        assert job.result().status_code == 200
    assert [r.status_code for r in saved] == [201] * 3
    assert _serials(su) == [f"DURING-{i}" for i in range(3)]


def test_same_line_imported_three_times_at_once(su):
    assert [r.status_code for r in _together(3, lambda i: _import(su))] == [200] * 3
    active = [b for b in su.get("/api/v1/import/history").json() if b["isActive"]]
    assert len(active) == 1 and active[0]["rowCounts"]["repairs"] == 40


@pytest.mark.parametrize("raw", [b"", b"hello", BOOK[:5000]], ids=["empty", "text", "truncated"])
def test_unreadable_file_is_422(su, raw):
    res = _import(su, raw)
    assert res.status_code == 422 and "讀不了這個檔案" in res.json()["detail"]
    assert _import(su).status_code == 200  # 失敗後排隊的位子有放掉


def test_impossible_date_in_text_counts_as_not_done():
    from app.importer.excel import _complaint_dates

    assert _complaint_dates("2026/2/30") == (None, False)
    latest, done = _complaint_dates("1.2026/2/30 2.2026/3/1")
    assert latest.day == 1 and done is False
    assert _complaint_dates("2026/3/1")[1] is True


# --------------------------------------------------------------------------- 帳號、快照


def test_same_username_created_at_once(su):
    body = {
        "username": "race-user",
        "displayName": "x",
        "password": "race-user-pw",
        "role": "user",
        "plant": "WJ1",
    }
    codes = sorted(
        r.status_code for r in _together(5, lambda i: su.post("/api/v1/users", json=body))
    )
    assert codes == [201, 409, 409, 409, 409]


def test_weekly_snapshot_first_opened_together(su):
    res = _together(6, lambda i: su.get("/api/v1/risk/priority", headers=H))
    assert [r.status_code for r in res] == [200] * 6


# --------------------------------------------------------------------------- 很多人同時上線


def test_many_requests_do_not_exhaust_connections(su):
    """同時的請求遠多於執行緒與連線：要排隊做完，不可以互相等到逾時。"""
    start = time.monotonic()
    with ThreadPoolExecutor(150) as pool:
        res = list(pool.map(lambda i: su.get("/api/v1/filters", headers=H), range(300)))
    assert {r.status_code for r in res} == {200}
    assert time.monotonic() - start < 25  # 連線池逾時是 30 秒


def test_people_waiting_to_save_do_not_block_readers(su):
    """等存檔的人比處理名額還多時，其他人照樣能查詢。"""
    from app.db import SESSION_SLOTS
    from app.services import write_lock as W

    n = SESSION_SLOTS + 3
    lock = W._lock_of("WJ1-SIM-L1")
    with ThreadPoolExecutor(n) as pool:
        with lock:
            jobs = [pool.submit(_repair, su, f"WAIT-{i}") for i in range(n)]
            time.sleep(0.5)
            start = time.monotonic()
            assert su.get("/api/v1/repairs", headers=H).status_code == 200
            assert time.monotonic() - start < 5
            assert not any(j.done() for j in jobs)
        assert [j.result().status_code for j in jobs] == [201] * n
    assert len(_serials(su)) == n


# --------------------------------------------------------------------------- 極端輸入


def test_odd_input_is_4xx(su):
    for path in ("/api/v1/repairs", "/api/v1/complaints"):
        assert su.get(f"{path}/99999999999999999999", headers=H).status_code == 422
    for value in ("9999-12-31T23:59:59-12:00", "0001-01-01T00:00:00+14:00", "0206-01-01"):
        res = _repair(su, "ODD-1", testedAt=value)
        assert res.status_code == 422 and "testedAt" in res.json()["detail"]["errors"]
    res = _repair(su, "ODD-2", defectDesc="a\x00b")
    assert res.status_code == 201
    assert su.get(f"/api/v1/repairs/{res.json()['id']}", headers=H).json()["defectDesc"] == "ab"


def test_database_errors_become_clear_answers(caplog):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy.exc import DataError, IntegrityError, OperationalError
    from sqlalchemy.exc import TimeoutError as PoolTimeout

    from app import db_errors

    cases = {
        "dup": (IntegrityError("x", {}, sqlite3.IntegrityError("UNIQUE")), 409),
        "data": (DataError("x", {}, sqlite3.DataError("too big")), 422),
        "int": (OverflowError("Python int too large"), 422),
        "locked": (OperationalError("x", {}, sqlite3.OperationalError("database is locked")), 503),
        "pool": (PoolTimeout("QueuePool limit"), 503),
        # 少了資料表是程式錯誤，不可以說成「請稍後再試」
        "table": (OperationalError("x", {}, sqlite3.OperationalError("no such table: t")), 500),
    }
    app = FastAPI()
    db_errors.install(app)

    @app.get("/{name}")
    def boom(name: str):
        raise cases[name][0]

    client = TestClient(app, raise_server_exceptions=False)
    for name, (exc, status) in cases.items():
        caplog.clear()
        res = client.get(f"/{name}")
        assert res.status_code == status, name
        if status != 500:
            assert res.json()["detail"]
            assert any(r.exc_info and r.exc_info[1] is exc for r in caplog.records), name
