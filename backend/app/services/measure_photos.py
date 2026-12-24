"""維修／客訴的照片：短期、長期對策（v2.42，spec §47）、基本資料與改善對策（v2.48，spec §53）。"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import MeasurePhoto
from .check_monitor import utc
from .eight_d_edit import record_key

SLOTS = {"short": "短期對策", "long": "長期對策", "basic": "基本資料", "action": "改善對策"}
MAX_PER_SLOT = 6


def photo_out(photo: MeasurePhoto) -> dict:
    return {
        "id": photo.id,
        "slot": photo.slot,
        "url": photo.photo_url,
        "uploadedBy": photo.uploaded_by,
        "uploadedAt": utc(photo.uploaded_at).isoformat(),
    }


def photos_of(session: Session, dataset: str, kind: str, record) -> list[MeasurePhoto]:
    return list(
        session.scalars(
            select(MeasurePhoto)
            .where(
                MeasurePhoto.dataset == dataset,
                MeasurePhoto.kind == kind,
                MeasurePhoto.record_key == record_key(kind, record),
            )
            .order_by(MeasurePhoto.id)
        )
    )


def list_out(session: Session, dataset: str, kind: str, record) -> list[dict]:
    return [photo_out(p) for p in photos_of(session, dataset, kind, record)]


def delete_all(session: Session, dataset: str, kind: str, record) -> list[str]:
    """紀錄刪除時一併刪照片，避免之後同序號的新紀錄帶出舊照片。

    回傳照片網址，由呼叫端 commit 成功後再刪檔案。
    """
    photos = photos_of(session, dataset, kind, record)
    for photo in photos:
        session.delete(photo)
    return [p.photo_url for p in photos]
