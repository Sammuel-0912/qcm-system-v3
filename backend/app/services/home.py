"""模塊頁卡片的關鍵數字（v2.41，spec §46；v2.43 拿掉今日需要關注與各線更新時間，§48）。

數字都沿用各頁面同一套算法，點進去看到的才會一致。
"""

from __future__ import annotations

import datetime as dt

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import EquipLibVersion, ImportBatch
from .check_monitor import SLOT_MISSED, check_items, monitor_rows
from .due import site_date
from .equip_library import kpiv_view
from .lifecycle import build_states
from .site_settings import get_settings

HIGH_GRADES = ("4", "5")


def _line_counts(session: Session, batch: ImportBatch, now: dt.datetime) -> tuple[int, int]:
    """（現況 Level 3 項數，本班漏點檢次數）"""
    # 同編號、同設備可能有多列，和總覽一樣逐列計數，不合併
    level3 = sum(1 for s in build_states(session, batch.id) if s.level_for("current") == 3)
    # 本班的點檢時段，與總覽廣播同一套
    rows = monitor_rows(
        session,
        check_items(session, batch.id),
        now=now,
        dataset=batch.dataset,
        settings=get_settings(session, batch.dataset),
    )
    return level3, sum(slot["state"] == SLOT_MISSED for row in rows for slot in row["slots"])


def high_grade_devices(session: Session, plants: list[str] | None) -> int | None:
    """設備參數 4、5 級的台數（一台取最高等級）；plants=None 為全部廠區，都沒匯入回 None。"""
    query = select(EquipLibVersion.plant).where(
        EquipLibVersion.kind == "kpiv", EquipLibVersion.is_active
    )
    if plants is not None:
        query = query.where(EquipLibVersion.plant.in_(plants))
    found = [kpiv_view(session, p)["stats"] for p in session.scalars(query.distinct())]
    if not found:
        return None
    return sum(stats["grades"][g] for stats in found for g in HIGH_GRADES)


def summary(
    session: Session,
    batches: list[ImportBatch],
    plants: list[str] | None,
    now: dt.datetime | None = None,
) -> dict:
    now = now or dt.datetime.now(dt.timezone.utc)
    counts = [_line_counts(session, b, now) for b in batches]
    return {
        "lines": len(batches),
        "level3": sum(level3 for level3, _ in counts),
        "highGradeDevices": high_grade_devices(session, plants),
        "checkMissed": sum(missed for _, missed in counts),
        "lastImport": max((site_date(b.imported_at).isoformat() for b in batches), default=None),
    }
