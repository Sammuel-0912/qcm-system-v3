"""1pcs 停線清單：出現 1pcs 不良就要停線的項目，每條線各自維護。

PM1 的初始 10 項來自使用者提供的清單，啟動時帶入一次；之後只在頁面上修改。
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import StopListItem
from .photos import drop_photo
from .purge import purged
from .storage import get_storage, url_for

log = logging.getLogger(__name__)

SEED_DIR = Path(__file__).resolve().parent.parent / "seed_data" / "stop_list"
PHOTO_SUBDIR = "stop-list"


def stop_items(session: Session, dataset: str) -> list[StopListItem]:
    """這條線的清單，依加入順序；不含已刪除的。"""
    return list(
        session.scalars(
            select(StopListItem)
            .where(StopListItem.dataset == dataset, StopListItem.deleted_at.is_(None))
            .order_by(StopListItem.id)
        )
    )


def store_photo(data: bytes, ext: str) -> str:
    key = f"{PHOTO_SUBDIR}/{uuid.uuid4().hex}{ext}"
    get_storage().put(key, data)
    return url_for(key)


def seed_stop_list(session: Session) -> None:
    """帶入初始清單。刪除只做註記，所以整份刪光後重新啟動也不會再帶回來。"""
    if purged(session):  # 清除過產線資料，不可又帶回來
        return
    for path in sorted(SEED_DIR.glob("*.json")):
        dataset = path.stem
        if session.scalar(select(StopListItem.id).where(StopListItem.dataset == dataset).limit(1)):
            continue
        urls: list[str] = []
        try:
            for n, row in enumerate(json.loads(path.read_text(encoding="utf-8")), 1):
                # 現場照片不放進公開的程式庫；沒有圖檔時照樣帶入文字，圖片之後在頁面上補
                photo, url = SEED_DIR / row["photo"], None
                if photo.is_file():
                    urls.append(url := store_photo(photo.read_bytes(), photo.suffix))
                session.add(
                    StopListItem(
                        dataset=dataset,
                        seed_no=n,
                        station=row["station"],
                        process_unit=row["processUnit"],
                        kpov_name=row["kpovName"],
                        kpov_no=row["kpovNo"],
                        level=row["level"],
                        reason=row["reason"],
                        photo_url=url,
                        updated_at=dt.datetime.now(dt.timezone.utc),
                    )
                )
                session.flush()  # 依序取得 id，清單順序才會和原始清單相同
            session.commit()
        except Exception as err:
            session.rollback()
            for url in urls:
                drop_photo(url)
            # 另一個程序同時啟動、已經帶入；其他錯誤（例如照片存不進去）下次啟動再試，不擋系統啟動
            if not isinstance(err, IntegrityError):
                log.warning("無法帶入 %s 的 1pcs 停線清單", dataset, exc_info=True)
