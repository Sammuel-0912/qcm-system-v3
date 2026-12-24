"""照片上傳與讀取的共用程式：拍照點檢（§13）、Level 3 不良圖片（§38）與對策照片（§47）。"""

from __future__ import annotations

import io
import logging
from pathlib import Path

from fastapi import HTTPException, UploadFile

from .storage import get_storage, key_from_url

log = logging.getLogger(__name__)

PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
PHOTO_MAX_BYTES = 10 * 1024 * 1024
EXPORT_THUMB_WIDTH = 240

# 實際圖檔格式 -> 存檔副檔名
_FORMAT_EXT = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}


def read_photo(file: UploadFile) -> tuple[str, bytes]:
    """檢查副檔名與大小，回傳（副檔名, 內容）。

    先讀進記憶體並檢查大小（上限 10 MB），再由呼叫端交給儲存層（本機磁碟或 Cloudflare R2）。
    """
    ext = Path(file.filename or "").suffix.lower() or ".jpg"
    if ext not in PHOTO_EXTENSIONS:
        raise HTTPException(
            status_code=422,
            detail=f"不支援的圖片格式 {ext}；可用：{', '.join(sorted(PHOTO_EXTENSIONS))}",
        )
    chunks: list[bytes] = []
    size = 0
    while chunk := file.file.read(1024 * 1024):
        size += len(chunk)
        if size > PHOTO_MAX_BYTES:
            raise HTTPException(status_code=413, detail="照片超過 10 MB，請降低解析度後再上傳")
        chunks.append(chunk)
    if size == 0:
        raise HTTPException(status_code=422, detail="照片是空的，請重新拍照")
    return ext, b"".join(chunks)


def real_image_ext(data: bytes) -> str:
    """以檔案內容（不是檔名）判斷格式並回傳副檔名；不是可用的圖片時 422。"""
    from PIL import Image

    try:
        with Image.open(io.BytesIO(data)) as img:
            ext = _FORMAT_EXT.get(img.format or "")
            img.verify()
    except Exception:
        ext = None
    if ext is None:
        raise HTTPException(
            status_code=422, detail="這個檔案不是可用的圖片，請改用 jpg、png 或 webp"
        )
    return ext


def photo_bytes(photo_url: str | None) -> bytes | None:
    """照片網址 -> 檔案內容（本機磁碟或 R2）；網址不合法或檔案不存在時回 None。"""
    key = key_from_url(photo_url)
    if key is None:
        return None
    try:
        return get_storage().get(key)
    except Exception:
        return None


def drop_photo(photo_url: str) -> None:
    """刪除已不再使用的照片檔；失敗只留紀錄，不影響已完成的更新。"""
    key = key_from_url(photo_url)
    if key is None:
        return
    try:
        get_storage().delete(key)
    except Exception:
        log.warning("無法刪除舊照片檔 %s", key, exc_info=True)


def thumbnail(data: bytes | None):
    """照片縮成寬 240px 的 JPEG 供嵌入 Excel；檔案不存在或無法讀取時回 None。"""
    if not data:
        return None
    from openpyxl.drawing.image import Image as XlImage
    from PIL import Image, ImageOps

    try:
        with Image.open(io.BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")  # 手機照片依 EXIF 轉正
            img.thumbnail((EXPORT_THUMB_WIDTH, EXPORT_THUMB_WIDTH * 2))
            buffer = io.BytesIO()
            img.save(buffer, format="JPEG", quality=80)
    except Exception:
        return None
    buffer.seek(0)
    return XlImage(buffer)
