"""Level 3 管理 API（v2.33，spec §38）。

列出這條線「現況」為 Level 3 的 KPOV，並讓使用者為每一項上傳一張不良圖片。
有該廠權限的登入者都能看、上傳、更換、刪除（使用者 2026-12-17 決定）。
"""

from __future__ import annotations

import datetime as dt
import io
import logging
import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ...config import SITE_UTC_OFFSET_HOURS
from ...db import get_session
from ...models import Level3Photo
from ...services.check_monitor import utc
from ...services.kpiv_params import batch_params, device_level, params_by_code
from ...services.lifecycle import KpovState, build_states
from ...services.photos import photo_bytes, read_photo, real_image_ext, thumbnail
from ...services.station_display import station_list
from ...services.storage import get_storage, key_from_url, url_for
from ..deps import Scope, current_scope, current_user

router = APIRouter(
    prefix="/api/v1/level3", tags=["Level 3 管理"], dependencies=[Depends(current_user)]
)
log = logging.getLogger(__name__)

PHOTO_SUBDIR = "level3"
EVENT_LABELS = {"DEGRADE": "維修變差", "IMPROVE": "改善完成", "PCN": "PCN 變更"}
CONFLICT = "這張照片剛被其他人更新，請重新整理後再試"


def _last_change(state: KpovState) -> dict | None:
    """最近一次「等級真的改變」的事件；前後相同的維修紀錄不算，只看到目前為止已生效的。"""
    now = dt.datetime.now(dt.timezone.utc)
    level = state.level_baseline
    found = None
    for event in state.events:
        if utc(event.effective_at) > now:
            break
        if event.level_after != level:
            found = {
                "date": event.effective_at.date().isoformat(),
                "type": event.event_type,
                "label": EVENT_LABELS[event.event_type],
                "before": level,
                "after": event.level_after,
            }
        level = event.level_after
    return found


def _photo_out(photo: Level3Photo | None) -> dict | None:
    if photo is None:
        return None
    return {
        "id": photo.id,
        "url": photo.photo_url,
        "uploadedBy": photo.uploaded_by,
        "uploadedAt": utc(photo.uploaded_at).isoformat(),
    }


def _grade(level: int | None) -> str:
    return f"{level}級" if level else "未判定"


def _kpiv_text(device: dict, has_kpiv: bool) -> str:
    if not device["audited"]:
        return "未盤查" if has_kpiv else "尚無盤查資料"
    return f"{_grade(device['level'])} {device['risk'] or ''}".strip()


def _level3_states(session: Session, scope: Scope) -> list[KpovState]:
    return [s for s in build_states(session, scope.batch.id) if s.level_current == 3]


def _items(session: Session, scope: Scope) -> list[dict]:
    """現況 Level 3 的項目，依產線設定的站序、KPOV 編號排列。"""
    stations = {
        s["equipmentCode"]: (i, s["displayName"])
        for i, s in enumerate(station_list(session, scope.batch.id, scope.dataset))
    }
    photos = {
        (p.equipment_code, p.kpov_no): p
        for p in session.scalars(select(Level3Photo).where(Level3Photo.dataset == scope.dataset))
    }
    kpiv = params_by_code(batch_params(session, scope.batch.id))
    rows = []
    for state in _level3_states(session, scope):
        kpov = state.kpov
        order, name = stations.get(kpov.equipment_code, (len(stations), kpov.station))
        rows.append(
            (
                (order, kpov.kpov_no or "", kpov.id),
                {
                    "station": name,
                    "attribute": kpov.attribute1,
                    "equipmentCode": kpov.equipment_code,
                    "kpovNo": kpov.kpov_no,
                    "kpovName": kpov.kpov_name,
                    "levelBaseline": state.level_baseline,
                    "levelCurrent": state.level_current,
                    # 設備參數管理等級（1～5 級，v2.34）；和 Level 0～3 是不同的東西
                    "kpiv": device_level(kpiv.get(kpov.equipment_code, [])),
                    "lastChange": _last_change(state),
                    "photo": _photo_out(photos.get((kpov.equipment_code, kpov.kpov_no))),
                },
            )
        )
    return [item for _, item in sorted(rows, key=lambda r: r[0])]


def _drop_file(photo_url: str) -> None:
    """刪除已不再使用的照片檔；失敗只留紀錄，不影響已完成的更新。"""
    key = key_from_url(photo_url)
    if key is None:
        return
    try:
        get_storage().delete(key)
    except Exception:
        log.warning("無法刪除舊照片檔 %s", key, exc_info=True)


@router.get("")
def list_level3(scope: Scope = Depends(current_scope), session: Session = Depends(get_session)):
    items = _items(session, scope)
    return {
        "dataset": scope.dataset,
        "total": len(items),
        "withPhoto": sum(1 for i in items if i["photo"]),
        # false＝這條線還沒有匯入盤查資料，和「盤查表沒有這一站」不同
        "hasKpiv": bool(batch_params(session, scope.batch.id)),
        "items": items,
    }


@router.post("/photo", status_code=201)
def upload_photo(
    equipment_code: str = Form(..., alias="equipmentCode", min_length=1),
    kpov_no: str = Form(..., alias="kpovNo", min_length=1),
    replaces: str | None = Form(None),
    file: UploadFile = File(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """上傳或更換不良圖片。

    `replaces` 是畫面上目前那張照片的網址（沒有照片就不帶）；與資料庫不同代表別人剛換過，
    回 409，避免在使用者不知情下蓋掉別人的照片。
    """
    if not any(
        s.kpov.equipment_code == equipment_code and s.kpov.kpov_no == kpov_no
        for s in _level3_states(session, scope)
    ):
        raise HTTPException(status_code=409, detail="這個項目目前不是 Level 3，請重新整理後再試")

    _, data = read_photo(file)
    ext = real_image_ext(data)

    item = (
        Level3Photo.dataset == scope.dataset,
        Level3Photo.equipment_code == equipment_code,
        Level3Photo.kpov_no == kpov_no,
    )
    old_url = session.scalar(select(Level3Photo.photo_url).where(*item))
    if (replaces or None) != old_url:
        raise HTTPException(status_code=409, detail=CONFLICT)

    storage = get_storage()
    key = f"{PHOTO_SUBDIR}/{uuid.uuid4().hex}{ext}"
    storage.put(key, data)
    values = {
        "photo_url": url_for(key),
        "uploaded_by": scope.user.display_name,
        "uploaded_at": dt.datetime.now(dt.timezone.utc),
    }
    try:
        if old_url is None:
            session.add(
                Level3Photo(
                    dataset=scope.dataset, equipment_code=equipment_code, kpov_no=kpov_no, **values
                )
            )
            session.flush()
        else:
            # 條件帶上舊網址：兩人同時更換時只有一個會成功
            changed = session.execute(
                update(Level3Photo).where(*item, Level3Photo.photo_url == old_url).values(**values)
            ).rowcount
            if changed != 1:
                raise HTTPException(status_code=409, detail=CONFLICT)
        session.commit()
    except BaseException as exc:
        # 資料庫沒寫成功就保留舊照片，並清掉剛存的新檔
        session.rollback()
        storage.delete(key)
        if isinstance(exc, IntegrityError):  # 兩人同時第一次上傳
            raise HTTPException(status_code=409, detail=CONFLICT) from exc
        raise
    if old_url:
        _drop_file(old_url)
    return _photo_out(session.scalar(select(Level3Photo).where(*item)))


@router.delete("/photo/{photo_id}", status_code=204)
def delete_photo(
    photo_id: int,
    photo_url: str = Query(..., alias="photoUrl"),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """刪除不良圖片；`photoUrl` 是畫面上那張，別人已換成新照片時回 409，不會誤刪。"""
    photo = session.scalar(
        select(Level3Photo).where(Level3Photo.id == photo_id, Level3Photo.dataset == scope.dataset)
    )
    if photo is None:
        raise HTTPException(status_code=404, detail="這張照片已經不在了，請重新整理")
    deleted = session.execute(
        delete(Level3Photo).where(Level3Photo.id == photo_id, Level3Photo.photo_url == photo_url)
    ).rowcount
    if deleted != 1:
        session.rollback()
        raise HTTPException(status_code=409, detail=CONFLICT)
    session.commit()
    _drop_file(photo_url)


@router.get("/export")
def export_level3(scope: Scope = Depends(current_scope), session: Session = Depends(get_session)):
    """匯出 Excel（含照片縮圖），內容與順序和頁面相同。"""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    items = _items(session, scope)
    if not items:
        raise HTTPException(status_code=404, detail="這條線目前沒有 Level 3 項目可匯出")
    has_kpiv = bool(batch_params(session, scope.batch.id))
    site = dt.timezone(dt.timedelta(hours=SITE_UTC_OFFSET_HOURS))

    wb = Workbook()
    ws = wb.active
    ws.title = "Level 3 管理"
    columns = [
        ("站別", 20),
        ("設備ID", 14),
        ("KPOV 編號", 12),
        ("KPOV 名稱", 26),
        ("基準 Level", 11),
        ("現況 Level", 11),
        ("設備參數最高等級（KPIV）", 26),
        ("設備參數（KPIV）", 20),
        ("最近一次等級變化", 30),
        ("不良圖片", 35),
        ("上傳人", 14),
        (f"上傳時間（UTC{SITE_UTC_OFFSET_HOURS:+g}）", 20),
    ]
    photo_col = 10
    ws.append([name for name, _ in columns])
    for col, (_, width) in enumerate(columns, start=1):
        cell = ws.cell(1, col)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F5C7A")
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[cell.column_letter].width = width
    ws.freeze_panes = "A2"

    for item in items:
        change, photo = item["lastChange"], item["photo"]
        ws.append(
            [
                item["station"],
                item["equipmentCode"],
                item["kpovNo"],
                item["kpovName"],
                f"Level {item['levelBaseline']}" if item["levelBaseline"] is not None else None,
                f"Level {item['levelCurrent']}",
                _kpiv_text(item["kpiv"], has_kpiv),
                "\n".join(f"{p['param']} {_grade(p['level'])}" for p in item["kpiv"]["params"])
                or None,
                f"{change['date']} {change['label']}（L{change['before']} → L{change['after']}）"
                if change
                else "未變化過",
                None,
                photo["uploadedBy"] if photo else None,
                dt.datetime.fromisoformat(photo["uploadedAt"])
                .astimezone(site)
                .strftime("%Y-%m-%d %H:%M:%S")
                if photo
                else None,
            ]
        )
        row = ws.max_row
        for col in range(1, len(columns) + 1):
            ws.cell(row, col).alignment = Alignment(vertical="center", wrap_text=True)
        if photo is None:
            ws.cell(row, photo_col).value = "尚未上傳"
            ws.row_dimensions[row].height = 30
            continue
        image = thumbnail(photo_bytes(photo["url"]))
        if image is None:
            ws.cell(row, photo_col).value = "照片遺失"
            ws.row_dimensions[row].height = 30
        else:
            ws.add_image(image, ws.cell(row, photo_col).coordinate)
            ws.row_dimensions[row].height = image.height * 0.75 + 6  # px -> pt

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    filename = f"Level3管理_{scope.dataset}_{dt.datetime.now(site):%Y%m%d_%H%M%S}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            # 中文檔名：filename* 為 RFC 5987 編碼，filename 給不支援的舊瀏覽器
            "Content-Disposition": (
                f"attachment; filename=\"level3.xlsx\"; filename*=UTF-8''{quote(filename)}"
            )
        },
    )
