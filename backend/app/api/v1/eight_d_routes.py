"""v2.37：在系統上新增／修改 8D（維修與客訴，spec §42）。登入即可修改，每次修改留紀錄。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import FactComplaint, FactRepair
from ...services import eight_d_edit
from ...services.write_lock import write_scope
from ..deps import Scope, current_scope

router = APIRouter(prefix="/api/v1", tags=["eight-d"])

_KINDS = {
    "repairs": ("repair", FactRepair, "找不到這筆維修紀錄，請重新整理後再試"),
    "complaints": ("complaint", FactComplaint, "找不到這筆客訴，請重新整理後再試"),
}


def _record(path: str, record_id: int, scope: Scope, session: Session):
    kind, model, missing = _KINDS[path]
    record = session.get(model, record_id)
    if record is None or record.batch_id != scope.batch.id:
        raise HTTPException(status_code=404, detail=missing)
    return kind, record


def _user(scope: Scope) -> str:
    return scope.user.display_name or scope.user.username


def _save(path: str, record_id: int, form: dict[str, Any], scope: Scope, session: Session):
    kind, record = _record(path, record_id, scope, session)
    try:
        changed = eight_d_edit.save(session, scope.dataset, kind, record, form, _user(scope))
    except eight_d_edit.EightDInvalid as err:
        raise HTTPException(status_code=422, detail={"message": str(err), "errors": err.errors})
    return {"changed": changed, "edit": eight_d_edit.info(session, scope.dataset, kind, record)}


def _revert(path: str, record_id: int, scope: Scope, session: Session):
    kind, record = _record(path, record_id, scope, session)
    if not eight_d_edit.revert(session, scope.dataset, kind, record, _user(scope)):
        raise HTTPException(status_code=409, detail="這筆 8D 沒有系統修改，不需要還原")
    return {"edit": eight_d_edit.info(session, scope.dataset, kind, record)}


@router.put("/repairs/{record_id}/eight-d")
def save_repair_eight_d(
    record_id: int,
    form: dict[str, Any] = Body(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """儲存維修的整張 8D 表單；只把和 Excel 不同的欄位存成系統修改。"""
    with write_scope(session, scope):
        return _save("repairs", record_id, form, scope, session)


@router.put("/complaints/{record_id}/eight-d")
def save_complaint_eight_d(
    record_id: int,
    form: dict[str, Any] = Body(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """儲存客訴的整張 8D 表單；只把和 Excel 不同的欄位存成系統修改。"""
    with write_scope(session, scope):
        return _save("complaints", record_id, form, scope, session)


@router.delete("/repairs/{record_id}/eight-d/edit")
def revert_repair_eight_d(
    record_id: int, scope: Scope = Depends(current_scope), session: Session = Depends(get_session)
):
    """維修的 8D 還原成 Excel 的值（修改紀錄保留）。"""
    with write_scope(session, scope):
        return _revert("repairs", record_id, scope, session)


@router.delete("/complaints/{record_id}/eight-d/edit")
def revert_complaint_eight_d(
    record_id: int, scope: Scope = Depends(current_scope), session: Session = Depends(get_session)
):
    """客訴的 8D 還原成 Excel 的值（修改紀錄保留）。"""
    with write_scope(session, scope):
        return _revert("complaints", record_id, scope, session)
