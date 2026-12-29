from __future__ import annotations

import asyncio
import datetime as dt
import sqlite3
import threading
import weakref
from collections.abc import AsyncIterator

from anyio import CapacityLimiter, to_thread
from fastapi import HTTPException, Request
from sqlalchemy import create_engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import DATABASE_URL


class Base(DeclarativeBase):
    pass


_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
# 同時處理的請求數上限，其餘排隊。單一程序的運算同一時間只有一個執行緒在跑，放太多人同時做
# 只會互相搶、每個都變慢（SQLite 160 人模擬：40 個時有人存檔排不到，12 個時沒有）。
SESSION_SLOTS = 12
# 連線池要比上限大：等鎖的人會讓出名額（write_lock），另有背景工作（AI 助理）。
# PostgreSQL 預設 max_connections 是 100，單一程序用 50 條以內。
engine = create_engine(
    DATABASE_URL,
    future=True,
    connect_args=_connect_args,
    pool_size=20,
    max_overflow=30,
    # 資料庫重新啟動後，池子裡的舊連線先測過再用，不會讓第一批請求失敗
    pool_pre_ping=True,
)

if DATABASE_URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - 連線層設定
        dbapi_conn.execute("PRAGMA foreign_keys=ON")
        # 等別人寫完的上限；要最先設，下一行切換 WAL 也可能要等
        dbapi_conn.execute("PRAGMA busy_timeout=30000")
        # WAL：Cloudflare 部署以 Litestream 把 SQLite 持續備份到 R2，Litestream 需要 WAL 模式；
        # busy_timeout：Litestream 做 checkpoint 時短暫持有鎖，寫入改為等待而不是立刻報 database
        # is locked
        dbapi_conn.execute("PRAGMA journal_mode=WAL")

    # SQLite 同一時間只能有一個寫入者。它自己的等待是反覆重試、沒有先後，人多時有人會一直
    # 搶不到而逾時；改成在程序內排隊。第一個寫入指令前拿鎖，連線還給池子（已 commit 或
    # rollback）時放掉。
    WRITE_WAIT = 60.0
    _writer = threading.Lock()

    @event.listens_for(engine, "before_cursor_execute")
    def _wait_for_writer(conn, _cursor, statement, _params, _context, _many):
        if conn.info.get("writer") or statement.lstrip()[:6].upper() not in (
            "INSERT",
            "UPDATE",
            "DELETE",
        ):
            return
        if not _writer.acquire(timeout=WRITE_WAIT):
            raise OperationalError(
                statement, None, sqlite3.OperationalError("database is locked（排隊寫入逾時）")
            )
        conn.info["writer"] = True

    @event.listens_for(engine, "checkin")
    def _release_writer(_dbapi_conn, record):
        if record.info.pop("writer", None):
            _writer.release()


SessionLocal = sessionmaker(bind=engine, autoflush=False, future=True)


def init_db() -> None:
    from . import models  # noqa: F401  確保模型已註冊
    from .migrations import ensure_schema

    Base.metadata.create_all(engine)
    # create_all 只建立不存在的表，不會修改既有表；既有資料庫的結構變更走這裡
    ensure_schema(engine)


# asyncio 的物件綁定事件迴圈；正式環境只有一個迴圈，測試的每個 TestClient 各有一個
_semaphores: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()
SLOT_WAIT = 60.0
_SCOPE_KEY = "qcm_session"


class _Slot:
    """一個處理名額；提早讓出後，請求結束時不會再還一次。"""

    def __init__(self, semaphore: asyncio.Semaphore) -> None:
        self.semaphore = semaphore
        self.loop = asyncio.get_running_loop()
        self.held = True

    def release(self) -> None:  # 只在事件迴圈裡呼叫
        if self.held:
            self.held = False
            self.semaphore.release()


def give_up_slot(session: Session) -> None:
    """要等別人存檔的請求先把名額讓出來（從端點的執行緒呼叫），查詢才不會被等待的人擋住。

    等到之後不再重新排隊：那時已經拿著這條線的鎖，再去排隊會拖住後面所有人。
    """
    slot = session.info.get("slot")
    if slot is not None:
        slot.loop.call_soon_threadsafe(slot.release)


async def _finish(scope) -> None:
    session = scope.pop(_SCOPE_KEY, None)
    if session is None:
        return
    try:
        # 用自己的名額：一般執行緒可能全在等寫入，而要放掉的正是它們在等的東西
        await to_thread.run_sync(session.close, limiter=CapacityLimiter(1))
    finally:
        session.info["slot"].release()


async def get_session(request: Request) -> AsyncIterator[Session]:
    """每個請求一個 session，同時最多 SESSION_SLOTS 個。

    依賴與端點分別排隊用執行緒，連線在兩者之間一直被佔著。若不限制人數，執行緒會全部卡在
    等連線，而拿著連線的請求等不到執行緒，整個網站停住 30 秒以上。這裡用 async 等待，
    排隊的人不佔執行緒也不佔連線。
    """
    arrived = dt.datetime.now(dt.timezone.utc)
    semaphore = _semaphores.setdefault(
        asyncio.get_running_loop(), asyncio.Semaphore(SESSION_SLOTS)
    )
    try:
        await asyncio.wait_for(semaphore.acquire(), SLOT_WAIT)
    except TimeoutError as exc:
        raise HTTPException(
            status_code=503, detail="目前使用人數太多，請稍後再試", headers={"Retry-After": "5"}
        ) from exc
    session = SessionLocal(info={"slot": _Slot(semaphore), "arrived": arrived})
    request.scope[_SCOPE_KEY] = session
    try:
        yield session
    finally:
        await _finish(request.scope)


class ReleaseSessionMiddleware:
    """回應開始傳送時就放掉 session 與名額。

    FastAPI 要等回應傳完才結束依賴；手機網路慢的人下載照片或 Excel 時，不該一直佔著名額。
    回應內容在這之前都已經產生好，不會再讀資料庫。
    """

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        async def send_after_release(message) -> None:
            if message["type"] == "http.response.start":
                await _finish(scope)
            await send(message)

        await self.app(scope, receive, send_after_release if scope["type"] == "http" else send)
