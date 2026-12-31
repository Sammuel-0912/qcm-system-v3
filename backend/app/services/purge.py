"""一次性清除產線資料（QCM_PURGE_LINES）：Cloudflare 容器沒有 shell，只能在啟動時做。

清掉 WJ1～WJ8 所有資料集的資料與其照片；帳號與全域設定不動。同一個清除代號只執行一次
（完成紀錄與刪除寫在同一筆交易），之後再匯入的資料不受重新啟動影響。
"""

from __future__ import annotations

import logging
import os

from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import models as m
from .auth import PLANTS, dataset_plant
from .storage import get_storage, key_from_url

log = logging.getLogger(__name__)

# 掛在匯入批次底下的表；順序要符合外鍵（等級事件指向維修，要先刪）
BATCH_TABLES = (
    m.FactLevelEvent,
    m.FactRepair,
    m.FactComplaint,
    m.FactChangeRecord,
    m.FactCheckItem,
    m.FactKpivParam,
    m.FactAlarm,
    m.FactKpov,
    m.DimDetectionMethod,
    m.DimEquipment,
    m.DimErrorCode,
)
# 以資料集（線別）區分的表
DATASET_TABLES = (
    m.CheckPhotoInspection,
    m.CheckCountImport,
    m.Level3Photo,
    m.MeasurePhoto,
    m.StopListItem,
    m.EightDEdit,
    m.EightDEditLog,
    m.DatasetSetting,
    m.DatasetCheckItem,
    m.DatasetShiftVersion,
    m.RiskSnapshot,
    m.RiskJudgement,
    m.AgentRun,
    m.ImportBatch,  # 最後刪：上面的子表靠它找批次
)
PHOTO_TABLES = (m.CheckPhotoInspection, m.Level3Photo, m.MeasurePhoto, m.StopListItem)
# 照片儲存連續失敗這麼多次就放棄，不讓啟動卡在連不上的儲存區
MAX_STORAGE_FAILURES = 5


def purged(session: Session) -> bool:
    """清除過產線資料的資料庫，啟動時不可再自動帶入產線資料。"""
    return session.scalar(select(m.PurgeLog.purge_id).limit(1)) is not None


def purge_lines(session: Session) -> None:
    purge_id = os.getenv("QCM_PURGE_LINES", "").strip()
    if not purge_id or session.get(m.PurgeLog, purge_id) is not None:
        return
    users = select(func.count()).select_from(m.User)
    users_before = session.scalar(users)
    try:
        # 先寫完成紀錄：兩個程序同時啟動時，後到的撞主鍵就不會再刪一次
        session.add(m.PurgeLog(purge_id=purge_id))
        session.flush()
        counts, keys = _delete_rows(session)
        session.commit()
    except Exception as err:
        # 讓啟動失敗：若照常開站，之後匯入的資料會在下次啟動重試時被清掉
        session.rollback()
        if isinstance(err, IntegrityError) and session.get(m.PurgeLog, purge_id) is not None:
            return
        log.error("清除產線資料 %s 失敗，資料未變動", purge_id, exc_info=True)
        raise

    for table, count in counts.items():
        log.warning("清除產線資料 %s：%s 刪除 %d 筆", purge_id, table, count)
    log.warning(
        "清除產線資料 %s 完成：帳號 %d -> %d，待刪照片 %d 張",
        purge_id,
        users_before,
        session.scalar(users),
        len(keys),
    )
    # 仍被保留資料引用的檔案不刪
    for column in [t.photo_url for t in PHOTO_TABLES] + [m.ArDevice.image_url]:
        keys -= {key_from_url(url) for url in session.scalars(select(column))}
    _delete_photos(purge_id, sorted(keys))


def _delete_rows(session: Session) -> tuple[dict[str, int], set[str]]:
    """刪除 WJ1～WJ8 的資料（不 commit），回傳各表筆數與這些資料引用的照片 key。"""
    names: set[str] = set()
    for model in DATASET_TABLES:
        names.update(d for d in session.scalars(select(model.dataset).distinct()) if d)
    # 整段廠別比對：WJ1 不可以比到 WJ10
    datasets = sorted(d for d in names if dataset_plant(d) in PLANTS)

    keys: set[str] = set()
    for model in PHOTO_TABLES:
        urls = session.scalars(select(model.photo_url).where(model.dataset.in_(datasets)))
        keys.update(k for k in map(key_from_url, urls) if k)

    counts: dict[str, int] = {}
    batches = select(m.ImportBatch.id).where(m.ImportBatch.dataset.in_(datasets))
    for model, condition in [(t, t.batch_id.in_(batches)) for t in BATCH_TABLES] + [
        (t, t.dataset.in_(datasets)) for t in DATASET_TABLES
    ]:
        counts[model.__tablename__] = session.execute(delete(model).where(condition)).rowcount
    return counts, keys


def _delete_photos(purge_id: str, keys: list[str]) -> None:
    done = failed = streak = 0
    try:
        storage = get_storage() if keys else None
        for key in keys:
            try:
                storage.delete(key)
                done, streak = done + 1, 0
            except Exception:
                failed, streak = failed + 1, streak + 1
                log.warning("無法刪除照片檔 %s", key, exc_info=True)
                if streak >= MAX_STORAGE_FAILURES:
                    break
    except Exception:
        log.warning("照片儲存區無法使用", exc_info=True)
    finally:
        # 中斷時也要留下數量；資料庫已清完，殘留的檔案不影響使用
        log.warning(
            "清除產線資料 %s：照片已刪 %d 張，失敗 %d 張，殘留 %d 張",
            purge_id,
            done,
            failed,
            len(keys) - done,
        )
