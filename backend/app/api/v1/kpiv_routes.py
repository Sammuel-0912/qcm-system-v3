"""設備參數（KPIV）管理等級 API（v2.34，spec §39）：唯讀，資料隨數據庫 Excel 匯入。"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ...db import get_session
from ...services.kpiv_params import kpiv_overview
from ..deps import Scope, current_scope, current_user

router = APIRouter(
    prefix="/api/v1/kpiv-params", tags=["設備參數管理等級"], dependencies=[Depends(current_user)]
)


@router.get("")
def get_kpiv_params(
    scope: Scope = Depends(current_scope), session: Session = Depends(get_session)
):
    """Level 3 點檢項目所用設備的參數管理等級，以及整條線的盤查表。等級高的排前面。"""
    return {"dataset": scope.dataset, **kpiv_overview(session, scope.batch.id, scope.dataset)}
