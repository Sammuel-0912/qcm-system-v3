"""請求層的權限依賴（spec §15 RBAC）。

- `current_user`：從 httpOnly cookie 的 JWT 取得登入者；未登入、權杖無效、帳號停用或 token_version
不符一律 401。
- `require_admin`：最高權限管理者或廠管理者。
- `current_scope`：本次請求要看的資料集（一條線）與其生效批次。
  前端以 header `X-QCM-Dataset: WJ1-DCS-PM1` 指定；未指定時用使用者可看的第一個資料集。
  非 super_admin 指定別廠的資料集回 403；該資料集還沒有資料回 404。
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..db import get_session
from ..models import ImportBatch, User
from ..services import auth as A
from ..services.query import active_datasets

DATASET_HEADER = "X-QCM-Dataset"
READ_METHODS = ("GET", "HEAD", "OPTIONS")
# 管理層仍可送出的非讀取請求：登出、改自己的密碼、線上人數心跳，以及只檢查不寫入的 Excel 填寫檢查
MANAGER_WRITE_ALLOWED = (
    "/api/v1/auth/logout",
    "/api/v1/auth/password",
    "/api/v1/presence/heartbeat",
    "/api/v1/presence/leave",
    "/api/v1/import/check",
)


def current_user(request: Request, session: Session = Depends(get_session)) -> User:
    token = request.cookies.get(A.COOKIE_NAME)
    payload = A.decode_token(token) if token else None
    if payload is None:
        raise HTTPException(status_code=401, detail="請先登入")
    try:
        user = session.get(User, int(payload["sub"]))
    except (TypeError, ValueError):
        user = None
    if user is None or not user.is_active or payload.get("ver") != user.token_version:
        raise HTTPException(status_code=401, detail="登入已失效，請重新登入")
    # 管理層只能看（spec §44）：所有寫入請求在這裡統一擋，個別路由不必各自檢查
    if (
        user.role == A.ROLE_MANAGER
        and request.method not in READ_METHODS
        and request.url.path not in MANAGER_WRITE_ALLOWED
    ):
        raise HTTPException(status_code=403, detail="管理層帳號只能看，不能修改")
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role not in (A.ROLE_SUPER, A.ROLE_PLANT_ADMIN):
        raise HTTPException(status_code=403, detail="需要管理者權限")
    return user


def require_exec(user: User = Depends(current_user)) -> User:
    """管理層看板：最高權限管理者與管理層。"""
    if user.role not in A.ALL_PLANT_ROLES:
        raise HTTPException(status_code=403, detail="需要管理層權限")
    return user


def require_super(user: User = Depends(current_user)) -> User:
    if user.role != A.ROLE_SUPER:
        raise HTTPException(status_code=403, detail="需要最高權限管理者")
    return user


def visible_batches(session: Session, user: User) -> list[ImportBatch]:
    """使用者看得到的各資料集生效批次。"""
    return [
        b
        for b in active_datasets(session)
        if b.plant and A.can_view_plant(user.role, user.plant, b.plant)
    ]


@dataclass
class Scope:
    user: User
    dataset: str
    batch: ImportBatch


def current_scope(
    user: User = Depends(current_user),
    session: Session = Depends(get_session),
    x_qcm_dataset: str | None = Header(None, alias=DATASET_HEADER),
    dataset: str | None = Query(None, include_in_schema=False),
) -> Scope:
    # 一般 API 用 header；瀏覽器直接下載（<a href> 匯出 Excel）帶不了 header，改用 ?dataset=，
    # 權限檢查相同
    batches = visible_batches(session, user)
    wanted = (x_qcm_dataset or dataset or "").strip().upper()
    if wanted:
        if not A.can_view_plant(user.role, user.plant, A.dataset_plant(wanted)):
            raise HTTPException(status_code=403, detail=f"沒有 {A.dataset_plant(wanted)} 的權限")
        batch = next((b for b in batches if b.dataset == wanted), None)
        if batch is None:
            raise HTTPException(status_code=404, detail=f"{wanted} 尚無資料，請管理者匯入 Excel")
        return Scope(user, wanted, batch)
    if not batches:
        raise HTTPException(status_code=404, detail="尚無資料，請管理者匯入 Excel")
    return Scope(user, batches[0].dataset, batches[0])
