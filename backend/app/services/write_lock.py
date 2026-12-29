"""同一條線的寫入排隊（v2.62，spec §66）。

匯入會換掉整個生效批次，新增／刪除維修會重算整個批次的等級事件；兩件事同時做，
後存的會互相覆蓋、撞唯一鍵，或寫進剛被換掉的舊批次而消失。系統是單一程序
（見 Dockerfile 的單一 worker），所以用程序內的鎖排隊就夠了。

一定要在端點「裡面」拿鎖，不可寫成 FastAPI 依賴：等待的人會佔住執行緒，讓持有者做不完。
等待前先 session.rollback() 放掉資料庫連線；拿到之後重新讀取生效批次與紀錄。
"""

from __future__ import annotations

import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ..db import give_up_slot
from .query import active_datasets

SAVE_WAIT = 30.0  # 等同一條線的其他人存完（秒）
IMPORT_WAIT = 240.0  # 等前面的匯入做完；要小於 nginx 的 proxy_read_timeout 300 秒
MAX_WAITING = 20  # 同時等待存檔的人數上限；執行緒共 40 個，剩下的留給查詢

SAVE_BUSY = "這條線正在匯入或有其他人在存檔，請稍後再試一次（這次的內容還沒有存）"
IMPORT_BUSY = "前面還有其他匯入正在處理，請稍後再試一次（這個檔案還沒有匯入）"

_guard = threading.Lock()
_locks: dict[str, threading.Lock] = {}
_waiting = threading.BoundedSemaphore(MAX_WAITING)
_import_slot = threading.Lock()


def _lock_of(key: str) -> threading.Lock:
    with _guard:
        return _locks.setdefault(key, threading.Lock())


def _busy(message: str) -> HTTPException:
    return HTTPException(status_code=503, detail=message, headers={"Retry-After": "5"})


@contextmanager
def write_lock(session: Session, key: str, wait: float | None = None) -> Iterator[None]:
    """同一個 key 一次只讓一個人寫。中途失敗先 rollback 再放鎖，下一個人才不會讀到做一半的資料。"""
    session.rollback()
    lock = _lock_of(key)
    if not lock.acquire(blocking=False):
        if not _waiting.acquire(blocking=False):
            raise _busy(SAVE_BUSY)
        give_up_slot(session)
        try:
            got = lock.acquire(timeout=SAVE_WAIT if wait is None else wait)
        finally:
            _waiting.release()
        if not got:
            raise _busy(SAVE_BUSY)
    try:
        yield
    except BaseException:
        session.rollback()
        raise
    finally:
        lock.release()


@contextmanager
def write_scope(session: Session, scope) -> Iterator[None]:
    """write_lock 加上重新讀取這條線的生效批次：等待期間可能剛好匯入了新的一批。"""
    with write_lock(session, scope.dataset):
        batch = next((b for b in active_datasets(session) if b.dataset == scope.dataset), None)
        if batch is None:
            raise HTTPException(status_code=404, detail=f"{scope.dataset} 尚無資料，請重新整理")
        scope.batch = batch
        yield


@contextmanager
def import_slot(session: Session) -> Iterator[float]:
    """全系統一次處理一份匯入，回傳還可以等多久。

    解析 Excel 很吃 CPU 與記憶體，八個廠同時做不會比較快，只會讓所有人都變慢；
    SQLite 同一時間也只能有一個寫入者。
    """
    session.rollback()
    start = time.monotonic()
    if not _import_slot.acquire(blocking=False):
        give_up_slot(session)
        if not _import_slot.acquire(timeout=IMPORT_WAIT):
            raise _busy(IMPORT_BUSY)
    try:
        yield max(1.0, IMPORT_WAIT - (time.monotonic() - start))
    finally:
        _import_slot.release()
