"""總覽與模塊頁 API（v2.40，spec §45；取代 v2.39 的管理層看板）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import ImportBatch, User
from ...services import auth as A
from ...services import home, overview, plant_board
from ...services.broadcast import merged_broadcast
from ..deps import current_module, current_user, visible_batches

router = APIRouter(prefix="/api/v1")

WINDOW = Query("year", pattern="^(day|week|month|year)$", description="近 1／7／30／365 天")


class OverviewScope:
    """path＝廠區/產品廠/線別，空白為 Delta（全公司）；只給看得到的資料集。"""

    def __init__(
        self,
        path: str | None = Query(None, description="廠區/產品廠/線別，空白為 Delta（全公司）"),
        user: User = Depends(current_user),
        session: Session = Depends(get_session),
        module: str = Depends(current_module),
    ):
        try:
            self.parts = overview.parse_path(path)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        if not self.parts and user.role not in A.ALL_PLANT_ROLES:
            raise HTTPException(status_code=403, detail="只有管理層可以看 Delta（全公司）")
        if self.parts and not A.can_view_plant(user.role, user.plant, self.parts[0]):
            raise HTTPException(status_code=403, detail=f"沒有 {self.parts[0]} 的權限")
        self.batches: list[ImportBatch] = overview.in_scope(
            visible_batches(session, user, module), self.parts
        )
        if not self.batches:
            raise HTTPException(status_code=404, detail="這個範圍尚無資料，請管理者匯入 Excel")


@router.get("/overview")
def get_overview(
    window: str = WINDOW,
    scope: OverviewScope = Depends(),
    session: Session = Depends(get_session),
):
    return overview.summary(session, scope.batches, scope.parts, window)


@router.get("/overview/plants")
def get_plant_board(
    window: str = WINDOW,
    user: User = Depends(current_user),
    session: Session = Depends(get_session),
    module: str = Depends(current_module),
):
    """Delta 層：WJ1～WJ8 各廠彙總；沒有資料的廠為 0（v2.46，spec §51）。"""
    if user.role not in A.ALL_PLANT_ROLES:
        raise HTTPException(status_code=403, detail="只有管理層可以看 Delta（全公司）")
    return plant_board.summary(session, visible_batches(session, user, module), window)


@router.get("/overview/broadcast")
def get_overview_broadcast(
    window: str = WINDOW,
    scope: OverviewScope = Depends(),
    session: Session = Depends(get_session),
):
    return merged_broadcast(session, scope.batches, window)


@router.get("/modules/kpis")
def module_kpis(user: User = Depends(current_user), session: Session = Depends(get_session)):
    """模塊頁卡片的關鍵數字；只算看得到的廠區。"""
    plants = None if user.role in A.ALL_PLANT_ROLES else [user.plant] if user.plant else []
    return home.summary(
        session,
        visible_batches(session, user, A.MQA),
        visible_batches(session, user, A.DQA),
        plants,
    )
