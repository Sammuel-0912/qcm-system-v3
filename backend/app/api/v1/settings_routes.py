"""產線設定 API（v2.25 第二階段，spec §30）。

對象一律是目前選的資料集（header X-QCM-Dataset）。所有登入者可讀（首頁、點檢頁要顯示班別與站名）；
修改限可匯入這個廠的管理者（最高權限管理者，或該廠的廠管理者）。
"""

from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import DatasetSetting, DatasetShiftVersion
from ...services.auth import can_import
from ...services.check_monitor import SITE_TZ, current_shift, utc
from ...services.site_settings import DEFAULT_SHIFTS, get_settings, parse_shifts
from ...services.station_display import station_list
from ..deps import Scope, current_scope, current_user

router = APIRouter(prefix="/api/v1", dependencies=[Depends(current_user)])

MAX_NAME = 40


def _editable(scope: Scope) -> bool:
    return can_import(scope.user.role, scope.user.plant, scope.batch.plant or "")


def _require_editable(scope: Scope) -> None:
    if not _editable(scope):
        raise HTTPException(status_code=403, detail="只有這個廠的管理者可以修改產線設定")


def _settings_out(session: Session, scope: Scope) -> dict:
    settings = get_settings(session, scope.dataset)
    now = dt.datetime.now(dt.timezone.utc)
    today = now.astimezone(SITE_TZ).date()
    return {
        "dataset": scope.dataset,
        "editable": _editable(scope),
        "stored": settings.stored,
        "updatedBy": settings.updated_by,
        # SQLite 讀回不帶時區，補上 UTC 前端才會換成本地時間
        "updatedAt": utc(settings.updated_at).isoformat() if settings.updated_at else None,
        "utcOffset": SITE_TZ.utcoffset(None).total_seconds() / 3600,
        "checkFrom": settings.check_from.isoformat(),
        "offWeekdays": sorted(settings.off_weekdays),
        "today": today.isoformat(),
        "defaultShifts": [s.as_dict() for s in DEFAULT_SHIFTS],
        "shiftVersions": [
            {"effectiveFrom": day.isoformat(), "shifts": [s.as_dict() for s in shifts]}
            for day, shifts in settings.shift_versions
        ],
        "todayShifts": [s.as_dict() for s in settings.shifts_on(today)],
        "currentShift": current_shift(now, settings)["label"],
        "stations": station_list(session, scope.batch.id, scope.dataset, settings),
    }


@router.get("/settings")
def get_line_settings(
    scope: Scope = Depends(current_scope), session: Session = Depends(get_session)
):
    return _settings_out(session, scope)


class StationIn(BaseModel):
    equipmentCode: str = Field(min_length=1, max_length=64)
    displayName: str = Field("", max_length=MAX_NAME)


class SettingsIn(BaseModel):
    checkFrom: dt.date
    offWeekdays: list[int] = Field(default_factory=list)
    # 依顯示順序排列；displayName 空白或與 KPOV 庫站名相同＝不另外指定
    stations: list[StationIn] = Field(default_factory=list)


@router.put("/settings")
def put_line_settings(
    body: SettingsIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    _require_editable(scope)
    if any(d < 0 or d > 6 for d in body.offWeekdays):
        raise HTTPException(status_code=422, detail="不生產的星期要是 0（週一）～6（週日）")
    if len(set(body.offWeekdays)) >= 7:
        raise HTTPException(status_code=422, detail="不能整週都不生產")
    kpov_names = {
        s["equipmentCode"]: s["station"]
        for s in station_list(session, scope.batch.id, scope.dataset)
    }
    names: dict[str, str] = {}
    order: list[str] = []
    for station in body.stations:
        code = station.equipmentCode.strip()
        if code in order:
            continue
        order.append(code)
        name = station.displayName.strip()
        if name and name != kpov_names.get(code):
            names[code] = name
    row = session.get(DatasetSetting, scope.dataset) or DatasetSetting(dataset=scope.dataset)
    row.check_from = body.checkFrom
    row.off_weekdays = sorted(set(body.offWeekdays))
    row.station_names = names
    row.station_order = order or None
    row.updated_by = scope.user.username
    row.updated_at = dt.datetime.now(dt.timezone.utc)
    session.add(row)
    session.commit()
    return _settings_out(session, scope)


class ShiftIn(BaseModel):
    name: str = Field(min_length=1, max_length=20)
    start: str = Field(min_length=4, max_length=5)
    hours: float
    exportName: str = Field("", max_length=20)


class ShiftVersionIn(BaseModel):
    effectiveFrom: dt.date
    shifts: list[ShiftIn]


@router.post("/settings/shift-versions")
def put_shift_version(
    body: ShiftVersionIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """新增（或覆蓋同一生效日的）班別版本。生效日前沿用舊班別。"""
    _require_editable(scope)
    raw = [s.model_dump() for s in body.shifts]
    try:
        shifts = parse_shifts(raw)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    row = session.scalars(
        select(DatasetShiftVersion).where(
            DatasetShiftVersion.dataset == scope.dataset,
            DatasetShiftVersion.effective_from == body.effectiveFrom,
        )
    ).first() or DatasetShiftVersion(dataset=scope.dataset, effective_from=body.effectiveFrom)
    row.shifts = [s.as_dict() for s in shifts]
    row.created_by = scope.user.username
    row.created_at = dt.datetime.now(dt.timezone.utc)
    session.add(row)
    session.commit()
    return _settings_out(session, scope)


@router.delete("/settings/shift-versions/{effective_from}")
def delete_shift_version(
    effective_from: dt.date,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """刪除一個班別版本：那段期間改用前一版（沒有前一版就用系統預設）。"""
    _require_editable(scope)
    row = session.scalars(
        select(DatasetShiftVersion).where(
            DatasetShiftVersion.dataset == scope.dataset,
            DatasetShiftVersion.effective_from == effective_from,
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="找不到這個班別版本")
    session.delete(row)
    session.commit()
    return _settings_out(session, scope)
