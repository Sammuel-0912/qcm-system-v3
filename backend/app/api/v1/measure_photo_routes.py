"""短期、長期對策照片 API（v2.42，spec §47）。和 8D 一樣，登入且有該廠權限即可上傳、刪除。"""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import FactComplaint, FactRepair, MeasurePhoto
from ...services import measure_photos as P
from ...services.eight_d_edit import record_key
from ...services.photos import drop_photo, read_photo, real_image_ext
from ...services.storage import get_storage, url_for
from ..deps import Scope, current_scope

router = APIRouter(prefix="/api/v1", tags=["對策照片"])

PHOTO_SUBDIR = "measures"
_KINDS = {
    "repairs": ("repair", FactRepair, "找不到這筆維修紀錄，請重新整理後再試"),
    "complaints": ("complaint", FactComplaint, "找不到這筆客訴，請重新整理後再試"),
}
Path = Literal["repairs", "complaints"]


def _record(path: str, record_id: int, scope: Scope, session: Session):
    kind, model, missing = _KINDS[path]
    record = session.get(model, record_id)
    if record is None or record.batch_id != scope.batch.id:
        raise HTTPException(status_code=404, detail=missing)
    return kind, record


@router.post("/{path}/{record_id}/photos", status_code=201)
def upload_measure_photo(
    path: Path,
    record_id: int,
    slot: Literal["short", "long", "basic", "action"] = Form(...),
    file: UploadFile = File(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    """替一筆維修或客訴加一張照片：基本資料（basic）、改善對策（action）、短期（short）或長期（long）對策。"""
    kind, record = _record(path, record_id, scope, session)
    existing = P.photos_of(session, scope.dataset, kind, record)
    if sum(1 for p in existing if p.slot == slot) >= P.MAX_PER_SLOT:
        raise HTTPException(
            status_code=409, detail=f"{P.SLOTS[slot]}最多 {P.MAX_PER_SLOT} 張照片，請先刪除幾張"
        )
    _, data = read_photo(file)
    key = f"{PHOTO_SUBDIR}/{uuid.uuid4().hex}{real_image_ext(data)}"
    storage = get_storage()
    storage.put(key, data)
    photo = MeasurePhoto(
        dataset=scope.dataset,
        kind=kind,
        record_key=record_key(kind, record),
        slot=slot,
        photo_url=url_for(key),
        uploaded_by=scope.user.display_name or scope.user.username,
        uploaded_at=dt.datetime.now(dt.timezone.utc),
    )
    try:
        session.add(photo)
        session.commit()
    except BaseException:
        session.rollback()
        storage.delete(key)  # 資料庫沒寫成功就清掉剛存的檔
        raise
    return P.photo_out(photo)


@router.delete("/{path}/{record_id}/photos/{photo_id}", status_code=204)
def delete_measure_photo(
    path: Path,
    record_id: int,
    photo_id: int,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    kind, record = _record(path, record_id, scope, session)
    photo = next(
        (p for p in P.photos_of(session, scope.dataset, kind, record) if p.id == photo_id), None
    )
    if photo is None:
        raise HTTPException(status_code=404, detail="這張照片已經不在了，請重新整理")
    url = photo.photo_url
    session.delete(photo)
    session.commit()
    drop_photo(url)
