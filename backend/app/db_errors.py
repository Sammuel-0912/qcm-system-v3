"""資料庫例外的最後一道防線（v2.62，spec §66）：沒有被個別端點處理到的，換成看得懂的訊息與正確的狀態碼。

一律把原始例外寫進日誌，不會因為沒有回 500 就看不到問題。
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeout
from sqlalchemy.orm.exc import StaleDataError

log = logging.getLogger(__name__)

CONFLICT = "剛好有其他人同時修改同一筆資料，這次沒有存進去，請重新整理後再試"
BAD_VALUE = "內容有系統無法儲存或查詢的值（數字太大、文字太長或含特殊控制字元），請檢查後再試"
UNAVAILABLE = "資料庫忙碌或連線中斷，這次的動作沒有完成，請稍後再試"


def _reply(status: int, detail: str) -> JSONResponse:
    headers = {"Retry-After": "5"} if status == 503 else None
    return JSONResponse({"detail": detail}, status_code=status, headers=headers)


def _temporary(exc: Exception) -> bool:
    """只有「等一下就會好」的才回 503；例如少了資料表或索引放不下，仍是程式錯誤（500）。"""
    if isinstance(exc, PoolTimeout) or getattr(exc, "connection_invalidated", False):
        return True
    orig = getattr(exc, "orig", None)
    state = getattr(orig, "sqlstate", None)
    if state:
        # 08 連線、40 死結／序列化、53 資源不足（連線數）、55P03 等鎖逾時、57P 資料庫關閉或重啟中
        return state[:2] in ("08", "40", "53") or state == "55P03" or state.startswith("57P")
    text = str(orig).lower()
    if type(orig).__module__.startswith("sqlite3"):
        return "locked" in text or "busy" in text
    return True  # psycopg 沒有 sqlstate 的 OperationalError 都是連不上或連線中斷


def install(app: FastAPI) -> None:
    def add(types: tuple[type[Exception], ...], status: int, detail: str) -> None:
        async def handler(request: Request, exc: Exception) -> JSONResponse:
            if status == 503 and not _temporary(exc):
                raise exc
            log.error("%s %s -> %s", request.method, request.url.path, status, exc_info=exc)
            return _reply(status, detail)

        for kind in types:
            app.add_exception_handler(kind, handler)

    add((IntegrityError, StaleDataError), 409, CONFLICT)
    # OverflowError：SQLite 驅動對超過 64 位元的整數；UnicodeEncodeError：不成對的 surrogate
    add((DataError, OverflowError, UnicodeEncodeError), 422, BAD_VALUE)
    add((OperationalError, InterfaceError, PoolTimeout), 503, UNAVAILABLE)
