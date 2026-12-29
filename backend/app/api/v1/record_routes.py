"""v2.38：在系統上新增維修與客訴紀錄（spec §43）。

登入即可新增；系統新增的紀錄由新增者本人或管理者刪除、決定與 Excel 重複時以誰為主。
維修會影響等級：新增、刪除、以 Excel 為主之後都重算整個批次的等級事件。
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.orm import Session

from ...db import get_session
from ...importer.excel import ImportReport
from ...importer.level_events import rederive_batch_events
from ...models import FactComplaint, FactRepair
from ...services import eight_d_edit, measure_photos
from ...services import record_create as R
from ...services.photos import drop_photo
from ...services.write_lock import write_scope
from ..deps import Scope, current_scope

router = APIRouter(prefix="/api/v1", tags=["records"])


def _rederive(session: Session, batch, *, drop: FactRepair | None = None) -> None:
    """重算整個批次的等級事件，並更新批次的筆數與等級事件摘要（同刪除維修，spec §26）。"""
    report = ImportReport()
    total = rederive_batch_events(session, batch, report, drop=drop)
    counts = dict(batch.row_counts or {})
    counts["levelEvents"] = total
    batch.row_counts = counts
    log = dict(batch.error_log or {})
    log["levelEventSummary"] = report.as_dict()["levelEventSummary"]
    batch.error_log = log


def _bump(batch, key: str, delta: int) -> None:
    counts = dict(batch.row_counts or {})
    counts[key] = max(0, int(counts.get(key, 0)) + delta)
    batch.row_counts = counts


def _invalid(err: R.RecordInvalid) -> HTTPException:
    return HTTPException(status_code=422, detail={"message": str(err), "errors": err.errors})


def _conflict(err: R.RecordConflict) -> HTTPException:
    return HTTPException(status_code=409, detail={"message": str(err), "id": err.existing_id})


def _build(build, form: dict[str, Any], scope: Scope, session: Session):
    """驗證並建立紀錄；表單可帶 eightD，兩邊的錯誤一次回報（8D 欄位加 eightD. 前綴）。"""
    eight_d = form.get("eightD") or {}
    if not isinstance(eight_d, dict):
        raise HTTPException(status_code=422, detail="eightD 格式不正確")
    errors: dict[str, str] = {}
    try:
        eight_d_edit.validate(eight_d)
    except eight_d_edit.EightDInvalid as err:
        errors = {f"eightD.{field}": message for field, message in err.errors.items()}
    try:
        record = build(session, scope.batch, form, scope.user)
    except R.RecordInvalid as err:
        raise _invalid(R.RecordInvalid({**err.errors, **errors})) from err
    except R.RecordConflict as err:
        raise _conflict(err) from err
    if errors:
        raise _invalid(R.RecordInvalid(errors))
    return record, eight_d


def _write_eight_d(kind: str, record, eight_d: dict, scope: Scope, session: Session) -> None:
    if eight_d:
        user = scope.user.display_name or scope.user.username
        eight_d_edit.write_system(session, scope.dataset, kind, record, eight_d, user)


@router.get("/records/form-options")
def form_options(scope: Scope = Depends(current_scope), session: Session = Depends(get_session)):
    """新增表單用：這條線的 KPOV × 設備清單與偵測方式字典。"""
    return R.form_options(session, scope.batch)


@router.post("/repairs", status_code=201)
def create_repair(
    form: dict[str, Any] = Body(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    with write_scope(session, scope):
        batch = scope.batch
        repair, eight_d = _build(R.build_repair, form, scope, session)
        session.add(repair)
        session.flush()
        _write_eight_d("repair", repair, eight_d, scope, session)
        _bump(batch, "repairs", 1)
        _rederive(session, batch)
        session.commit()
    return {"id": repair.id}


@router.post("/complaints", status_code=201)
def create_complaint(
    form: dict[str, Any] = Body(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    with write_scope(session, scope):
        batch = scope.batch
        complaint, eight_d = _build(R.build_complaint, form, scope, session)
        session.add(complaint)
        session.flush()
        _write_eight_d("complaint", complaint, eight_d, scope, session)
        _bump(batch, "complaints", 1)
        session.commit()
    return {"id": complaint.id}


@router.delete("/complaints/{complaint_id}")
def delete_complaint(
    complaint_id: int,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """只能刪系統新增的客訴（Excel 的客訴每次匯入整份換新，改 Excel 即可）。"""
    with write_scope(session, scope):
        batch = scope.batch
        c = session.get(FactComplaint, complaint_id)
        if c is None or c.batch_id != batch.id:
            raise HTTPException(status_code=404, detail="找不到這筆客訴，請重新整理後再試")
        if not R.is_system(c):
            raise HTTPException(
                status_code=409, detail="Excel 匯入的客訴請在客訴報表刪除後重新匯入"
            )
        if not R.can_manage(scope.user, c, batch):
            raise HTTPException(status_code=403, detail="只有新增者本人或管理者可以刪除")
        photo_urls = measure_photos.delete_all(session, scope.dataset, "complaint", c)
        session.delete(c)
        _bump(batch, "complaints", -1)
        ident = c.report_no or c.serial_no
        _note(batch, "complaintDeletions", ident, c.kpov_no, scope.user.username)
        session.commit()
    for url in photo_urls:
        drop_photo(url)
    return {"deleted": complaint_id}


def _note(batch, key: str, ident, kpov_no, username: str) -> None:
    log = dict(batch.error_log or {})
    log[key] = [
        *log.get(key, []),
        {
            "ident": ident,
            "kpovNo": kpov_no,
            "by": username,
            "at": dt.datetime.now(dt.timezone.utc).isoformat(),
        },
    ]
    batch.error_log = log


_KINDS = {
    "repairs": ("repair", FactRepair, "找不到這筆維修紀錄，請重新整理後再試"),
    "complaints": ("complaint", FactComplaint, "找不到這筆客訴，請重新整理後再試"),
}


def _resolve(path: str, record_id: int, use: str, scope: Scope, session: Session) -> dict:
    kind, model, missing = _KINDS[path]
    batch = scope.batch
    record = session.get(model, record_id)
    if record is None or record.batch_id != batch.id:
        raise HTTPException(status_code=404, detail=missing)
    if not record.excel_pending:
        raise HTTPException(status_code=409, detail="這筆沒有待決定的 Excel 資料")
    if not R.can_manage(scope.user, record, batch):
        raise HTTPException(status_code=403, detail="只有新增者本人或管理者可以決定")
    if use == "system":
        record.excel_pending = None
        record.prefer = "system"
    else:
        R.use_excel(kind, record)
        if kind == "repair":
            session.flush()
            _rederive(session, batch)
    _note(batch, f"{kind}Resolutions", record.serial_no, record.kpov_no, scope.user.username)
    session.commit()
    return {"id": record.id, "use": use}


@router.post("/repairs/{record_id}/resolve")
def resolve_repair(
    record_id: int,
    body: dict[str, Any] = Body(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    use = _use(body)
    with write_scope(session, scope):
        return _resolve("repairs", record_id, use, scope, session)


@router.post("/complaints/{record_id}/resolve")
def resolve_complaint(
    record_id: int,
    body: dict[str, Any] = Body(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    use = _use(body)
    with write_scope(session, scope):
        return _resolve("complaints", record_id, use, scope, session)


def _use(body: dict[str, Any]) -> str:
    use = body.get("use")
    if use not in ("system", "excel"):
        raise HTTPException(status_code=422, detail="use 要是 system 或 excel")
    return use
