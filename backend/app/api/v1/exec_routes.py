"""管理層看板與模塊頁 API（v2.39，spec §44）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import User
from ...services import auth as A
from ...services import exec_board
from ...services.lifecycle import build_states
from ..deps import current_user, require_exec, visible_batches

router = APIRouter(prefix="/api/v1")


@router.get("/exec/summary")
def exec_summary(
    path: str | None = Query(None, description="廠區/產品廠/線別，空白為全公司"),
    period: int = Query(1, description="1＝月、3＝季、12＝年"),
    _: User = Depends(require_exec),
    session: Session = Depends(get_session),
):
    try:
        return exec_board.summary(session, path, period)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/modules/kpis")
def module_kpis(user: User = Depends(current_user), session: Session = Depends(get_session)):
    """模塊頁卡片上的關鍵數字；看不到的模塊不回。"""
    level3 = 0
    batches = visible_batches(session, user)
    for batch in batches:
        level3 += sum(1 for s in build_states(session, batch.id) if s.level_current == 3)
    out: dict = {"quality": {"label": "Level 3 項目", "value": level3, "lines": len(batches)}}
    if user.role in A.ALL_PLANT_ROLES:
        risk = exec_board.company_risk(session)
        out["board"] = {
            "label": "全公司風險佔比",
            "value": None if risk is None else round(risk * 100, 1),
            "unit": "%",
        }
    return out
