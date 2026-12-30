"""點檢項目設定 API（Level 3＋設備參數等級設定 → 點檢項目設定）。

所有登入者可讀；修改限可匯入這個廠的管理者，與產線設定相同。
"""

from __future__ import annotations

import datetime as dt
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ...db import get_session
from ...importer.excel import read_interval_hours
from ...models import DatasetCheckItem
from ...services.check_monitor import SITE_TZ, utc
from ...services.check_settings import (
    GRADES,
    KIND_LEVEL3,
    apply_rule,
    dataset_items,
    key_hash,
    key_of,
    rename,
    switch,
)
from ...services.check_monitor import item_key
from ...services.frequency import FREQUENCY_OPTIONS
from ...services.lifecycle import build_states
from ...services.site_settings import get_settings, line_models
from ...services.station_display import station_list
from ...services.write_lock import write_scope
from ..deps import Scope, current_scope, current_user
from .settings_routes import _editable, _require_editable

router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _stamp(item: DatasetCheckItem) -> str | None:
    return utc(item.updated_at).isoformat() if item.updated_at else None


def _item_out(item: DatasetCheckItem) -> dict:
    return {
        "id": item.id,
        "kind": item.kind,
        "station": item.station,
        "equipmentCode": item.equipment_code,
        "kpovNo": item.kpov_no,
        "kpovName": item.kpov_name,
        "checkContent": item.check_content,
        "grade": item.kpiv_control_level,
        "frequency": item.frequency,
        "shifts": item.shifts or [],
        "models": item.models or [],
        "active": item.active,
        "origin": item.origin,
        "updatedBy": item.updated_by,
        "updatedAt": _stamp(item),
    }


def _shift_names(settings) -> list[str]:
    """今天的班別，加上之後才生效的版本裡新出現的班別。"""
    today = _now().astimezone(SITE_TZ).date()
    names = [s.name for s in settings.shifts_on(today)]
    for day, shifts in settings.shift_versions:
        if day > today:
            names += [s.name for s in shifts if s.name not in names]
    return names


def _out(session: Session, scope: Scope) -> dict:
    settings = get_settings(session, scope.dataset)
    kpovs: dict[str, list[dict]] = {}
    for s in build_states(session, scope.batch.id):
        if s.kpov.equipment_code and s.kpov.kpov_no:
            kpovs.setdefault(s.kpov.equipment_code, []).append(
                {
                    "kpovNo": s.kpov.kpov_no,
                    "kpovName": s.kpov.kpov_name,
                    "level": s.level_current,
                }
            )
    return {
        "dataset": scope.dataset,
        "editable": _editable(scope),
        "shifts": _shift_names(settings),
        "models": line_models(scope.dataset),
        "frequencies": list(FREQUENCY_OPTIONS),
        "grades": GRADES,
        "stations": [
            {
                "equipmentCode": s["equipmentCode"],
                "name": s["displayName"],
                # Level 3 的排前面
                "kpovs": sorted(
                    kpovs.get(s["equipmentCode"], []),
                    key=lambda k: (-(k["level"] or 0), k["kpovNo"]),
                ),
            }
            for s in station_list(session, scope.batch.id, scope.dataset, settings)
        ],
        "items": [_item_out(i) for i in dataset_items(session, scope.dataset)],
    }


@router.get("/check-item-settings")
def get_check_item_settings(
    scope: Scope = Depends(current_scope), session: Session = Depends(get_session)
):
    return _out(session, scope)


class CheckItemIn(BaseModel):
    kind: Literal["level3", "param"]
    equipmentCode: str = Field(min_length=1, max_length=64)
    kpovNo: str | None = Field(None, max_length=64)
    paramName: str = Field("", max_length=100)
    checkContent: str = Field(min_length=1, max_length=500)
    grade: str = Field("", max_length=100)
    frequency: str = Field(min_length=1, max_length=60)
    shifts: list[str] = Field(default_factory=list)
    models: list[str] = Field(default_factory=list)
    # 修改時帶回讀到的 updatedAt，別人先改過就不覆蓋
    updatedAt: str | None = None


def _bad(detail: str) -> HTTPException:
    return HTTPException(status_code=422, detail=detail)


def _save(
    session: Session, scope: Scope, body: CheckItemIn, item: DatasetCheckItem | None
) -> None:
    now = _now()
    content = body.checkContent.strip()
    if not content:
        raise _bad("請填點檢內容")
    code = body.equipmentCode.strip()
    level3 = body.kind == KIND_LEVEL3
    kpov_no = (body.kpovNo or "").strip() or None if level3 else None
    name = body.paramName.strip()
    if level3 and not kpov_no:
        raise _bad("請選 KPOV")
    if not level3 and not name:
        raise _bad("請填參數名稱")

    grade = body.grade.strip()
    if grade not in GRADES[body.kind] and not (item and grade == (item.kpiv_control_level or "")):
        raise _bad("請選管控等級" if level3 else "請選 4 級或 5 級")
    frequency = body.frequency.strip()
    hours = read_interval_hours(frequency)
    if hours is None or not (
        frequency in FREQUENCY_OPTIONS or (item and frequency == item.frequency)
    ):
        raise _bad("請選點檢頻率")
    # 只收目前有的班別與機種；全選等於不限定
    settings = get_settings(session, scope.dataset)
    names, models = _shift_names(settings), line_models(scope.dataset)
    if set(body.shifts) - set(names) - set((item and item.shifts) or []):
        raise _bad("選到的班別已不在產線設定裡，請重新整理後再選")
    if set(body.models) - set(models) - set((item and item.models) or []):
        raise _bad("這條線沒有這個機種")
    shifts = [] if set(names) <= set(body.shifts) else [n for n in names if n in body.shifts]
    picked = [] if set(models) <= set(body.models) else [m for m in models if m in body.models]

    rows = dataset_items(session, scope.dataset)
    key = item_key(code, kpov_no, content)
    clash = next((r for r in rows if r is not item and key_of(r) == key), None)
    if clash is not None:
        raise HTTPException(
            status_code=409,
            detail="這個站別已經有相同的點檢項目"
            + ("" if clash.active else "（目前停用，請直接啟用它）"),
        )

    if item is None:
        item = DatasetCheckItem(
            dataset=scope.dataset,
            kind=body.kind,
            key_hash=key_hash(key),
            equipment_code=code,
            kpov_no=kpov_no,
            check_content=content,
            frequency=frequency,
            interval_hours=hours,
            shifts=shifts or None,
            models=picked or None,
            level_source="Level 3" if level3 else None,
            off_periods=[[None, now.isoformat()]],  # 新增之前不算漏點檢
            origin="system",
        )
        session.add(item)
        moved = True
    else:
        moved = (item.equipment_code, item.kpov_no) != (code, kpov_no)
        apply_rule(item, now, frequency, hours, shifts, picked)
        rename(item, code, kpov_no, content)
    if moved:
        station = next(
            (
                s
                for s in station_list(session, scope.batch.id, scope.dataset, settings)
                if s["equipmentCode"] == code
            ),
            None,
        )
        if station is None:
            raise _bad("這條線沒有這個站別，請重新整理後再選")
        # 同一台設備沿用既有項目的站名，拍照頁才不會同一站出現兩個名稱
        same = next((r for r in rows if r is not item and r.equipment_code == code), None)
        item.station = same.station if same and same.station else station["station"]
        item.attribute1 = station["attribute"]
        if level3:
            kpov = next(
                (
                    s.kpov
                    for s in build_states(session, scope.batch.id)
                    if (s.kpov.equipment_code, s.kpov.kpov_no) == (code, kpov_no)
                ),
                None,
            )
            if kpov is None:
                raise _bad("這個站別沒有這個 KPOV，請重新整理後再選")
            item.kpov_name = kpov.kpov_name
    if not level3:
        item.kpov_name = name
    item.kpiv_control_level = grade or None
    item.updated_by, item.updated_at = scope.user.username, now
    session.commit()


def _get(session: Session, scope: Scope, item_id: int) -> DatasetCheckItem:
    item = session.get(DatasetCheckItem, item_id)
    if item is None or item.dataset != scope.dataset:
        raise HTTPException(status_code=404, detail="找不到這個點檢項目，請重新整理後再試")
    return item


@router.post("/check-item-settings", status_code=201)
def create_check_item(
    body: CheckItemIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    _require_editable(scope)
    with write_scope(session, scope), session.no_autoflush:
        _save(session, scope, body, None)
    return _out(session, scope)


@router.put("/check-item-settings/{item_id}")
def update_check_item(
    item_id: int,
    body: CheckItemIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    _require_editable(scope)
    with write_scope(session, scope), session.no_autoflush:
        item = _get(session, scope, item_id)
        if item.kind != body.kind:
            raise _bad("不能改成另一種點檢項目")
        if body.updatedAt and body.updatedAt != _stamp(item):
            raise HTTPException(status_code=409, detail="別人剛改過這個項目，請重新整理後再改")
        _save(session, scope, body, item)
    return _out(session, scope)


class ActiveIn(BaseModel):
    active: bool


@router.put("/check-item-settings/{item_id}/active")
def set_check_item_active(
    item_id: int,
    body: ActiveIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """停用／啟用。停用後不用點檢、不算漏點檢，之前的紀錄保留。"""
    _require_editable(scope)
    with write_scope(session, scope):
        item = _get(session, scope, item_id)
        now = _now()
        switch(item, body.active, now)
        item.updated_by, item.updated_at = scope.user.username, now
        session.commit()
    return _out(session, scope)
