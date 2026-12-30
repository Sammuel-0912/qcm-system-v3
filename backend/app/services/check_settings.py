"""高風險項目點檢的項目設定（dataset_check_item）。

兩種項目分開維護、一起點檢：level3＝Level 3 高風險項目；param＝設備參數 4、5 級。
以系統為準：Excel 第一次匯入時帶入，之後重新匯入只補系統沒有的項目。
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import DatasetCheckItem, FactCheckItem, ImportBatch
from .check_monitor import item_key
from .query import active_datasets
from .site_settings import get_settings, station_code

KIND_LEVEL3 = "level3"
KIND_PARAM = "param"
# 等級文字與「高風險項點檢」工作表相同；A～F 為 8D 的 KPIV(x) 管控等級，4、5 級為設備參數管理等級
GRADES = {
    KIND_LEVEL3: [
        "A: 防呆防錯+智能",
        "B: 防呆防錯+人工",
        "C: 防呆防錯+無監控",
        "D: 無防呆防錯+智能",
        "E: 無防呆防錯+人工",
        "F: 無防呆防錯+無監控",
    ],
    KIND_PARAM: ["4級:人工修改+紙本(無系統留痕)", "5級:人工修改+無任何記錄"],
}


def key_of(item) -> tuple:
    return item_key(item.equipment_code, item.kpov_no, item.check_content)


def key_hash(key: tuple) -> str:
    return hashlib.sha256(json.dumps(key, ensure_ascii=False).encode()).hexdigest()


def dataset_items(session: Session, dataset: str) -> list[DatasetCheckItem]:
    return list(
        session.scalars(
            select(DatasetCheckItem)
            .where(DatasetCheckItem.dataset == dataset)
            .order_by(DatasetCheckItem.id)
        )
    )


def sync_items(session: Session, batch: ImportBatch) -> tuple[int, int]:
    """把批次的 Excel 點檢項目補進系統設定，回傳（補進幾項, 原有幾項）；不 commit。

    系統已有的（含停用的、點檢內容改過的）一律不動；Excel 拿掉的也不刪，要停用請在頁面操作。
    """
    session.flush()
    rows = dataset_items(session, batch.dataset)
    known = {key_of(r) for r in rows} | {tuple(k) for r in rows for k in r.old_keys or []}
    settings = get_settings(session, batch.dataset)
    now = dt.datetime.now(dt.timezone.utc)
    added = 0
    for item in session.scalars(
        select(FactCheckItem).where(FactCheckItem.batch_id == batch.id).order_by(FactCheckItem.id)
    ).all():
        code = item.equipment_code or station_code(settings, item.station)
        key = item_key(code, item.kpov_no, item.check_content)
        if key in known:
            continue
        known.add(key)
        added += 1
        session.add(
            DatasetCheckItem(
                dataset=batch.dataset,
                kind=KIND_LEVEL3 if item.kpov_no else KIND_PARAM,
                key_hash=key_hash(key),
                station=item.station,
                attribute1=item.attribute1,
                equipment_code=code,
                kpov_no=item.kpov_no,
                kpov_name=item.kpov_name,
                level_source=item.level_source,
                check_content=item.check_content.strip(),
                kpiv_control_level=item.kpiv_control_level,
                frequency=item.frequency,
                interval_hours=item.interval_hours,
                # 後來才補進來的項目，補進來之前不算漏點檢
                off_periods=[[None, now.isoformat()]] if rows else None,
                origin="excel",
                updated_at=now,
            )
        )
    session.flush()
    return added, len(rows)


def seed_missing(session: Session) -> None:
    """啟動時替還沒有設定的線帶入目前生效批次的項目（升級前就匯入的資料庫）。"""
    for batch in active_datasets(session):
        if not batch.dataset or dataset_items(session, batch.dataset):
            continue
        try:
            sync_items(session, batch)
            session.commit()
        except IntegrityError:  # 另一個程序同時啟動、已經帶入
            session.rollback()


def switch(item: DatasetCheckItem, active: bool, now: dt.datetime) -> None:
    """停用／啟用；停用期間不用點檢，也不算漏點檢。"""
    if item.active == active:
        return
    periods = [list(p) for p in item.off_periods or []]
    if active:
        periods[-1][1] = now.isoformat()
    else:
        periods.append([now.isoformat(), None])
    item.active, item.off_periods = active, periods


def apply_rule(
    item: DatasetCheckItem,
    now: dt.datetime,
    frequency: str,
    interval_hours: float,
    shifts: list[str],
    models: list[str],
) -> None:
    """改頻率／班別／機種；已結束的班沿用原本的設定。"""
    before = (
        item.frequency,
        float(item.interval_hours or 2),
        item.shifts or [],
        item.models or [],
    )
    if before != (frequency, float(interval_hours), shifts, models):
        item.old_rules = [
            *(item.old_rules or []),
            {
                "until": now.isoformat(),
                "frequency": before[0],
                "intervalHours": before[1],
                "shifts": before[2],
                "models": before[3],
            },
        ]
    item.frequency, item.interval_hours = frequency, interval_hours
    item.shifts, item.models = shifts or None, models or None


def rename(item: DatasetCheckItem, equipment: str | None, kpov_no: str | None, content: str) -> None:
    """改站別／KPOV／點檢內容：舊的對應鍵留著，之前的點檢紀錄仍算這一項。"""
    old, new = key_of(item), item_key(equipment, kpov_no, content)
    if old != new:
        item.old_keys = [k for k in item.old_keys or [] if tuple(k) != new] + [list(old)]
        item.key_hash = key_hash(new)
    item.equipment_code, item.kpov_no, item.check_content = equipment, kpov_no, content
