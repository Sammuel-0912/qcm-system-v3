"""模塊頁的關鍵數字、今日需要關注與各線資料更新時間（v2.41，spec §46）。

數字都沿用各頁面同一套算法，點進去看到的才會一致。
"""

from __future__ import annotations

import datetime as dt

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import EquipLibVersion, FactRepair, ImportBatch
from .check_monitor import SLOT_MISSED, SLOT_WARN, check_items, monitor_rows
from .due import DUE_OVERDUE_OPEN, due_matches, due_status, site_date, site_today
from .equip_library import kpiv_view
from .lifecycle import build_states
from .site_settings import get_settings

NEW_LEVEL3_DAYS = 30
STALE_DAYS = 30  # 超過這個天數沒匯入就標紅
HIGH_GRADES = ("4", "5")
ATTENTION = ("level3New", "checkWarn", "checkMissed", "overdue")


def _line_counts(session: Session, batch: ImportBatch, now: dt.datetime) -> dict[str, int]:
    def level3(as_of: dt.datetime | None = None) -> list[tuple[str, str]]:
        states = build_states(session, batch.id, as_of=as_of)
        # 同編號、同設備可能有多列，和總覽一樣逐列計數，不合併
        return [
            (s.kpov.kpov_no, s.kpov.equipment_code) for s in states if s.level_for("current") == 3
        ]

    current = level3()
    before = set(level3(now - dt.timedelta(days=NEW_LEVEL3_DAYS)))
    # 本班的點檢時段，與總覽廣播同一套
    rows = monitor_rows(
        session,
        check_items(session, batch.id),
        now=now,
        dataset=batch.dataset,
        settings=get_settings(session, batch.dataset),
    )
    slots = [slot["state"] for row in rows for slot in row["slots"]]
    today = site_today(now)
    dues = session.execute(
        select(FactRepair.d8_planned_at, FactRepair.d8_done_at).where(
            FactRepair.batch_id == batch.id
        )
    )
    return {
        "level3": len(current),
        "level3New": sum(1 for key in current if key not in before),
        "checkWarn": slots.count(SLOT_WARN),
        "checkMissed": slots.count(SLOT_MISSED),
        "overdue": sum(
            1
            for planned, done in dues
            if due_matches(due_status(planned, done, today), DUE_OVERDUE_OPEN)
        ),
    }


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


def line_updates(batches: list[ImportBatch], now: dt.datetime) -> list[dict]:
    """各線最近一次匯入 Excel 的日期，最久沒更新的在前。"""
    today = site_today(now)
    rows = []
    for b in batches:
        day = site_date(b.imported_at)
        days = max((today - day).days, 0)
        rows.append(
            {
                "dataset": b.dataset,
                "date": day.isoformat(),
                "days": days,
                "stale": days > STALE_DAYS,
            }
        )
    return sorted(rows, key=lambda r: (-r["days"], r["dataset"]))


def summary(
    session: Session,
    batches: list[ImportBatch],
    plants: list[str] | None,
    now: dt.datetime | None = None,
) -> dict:
    now = now or dt.datetime.now(dt.timezone.utc)
    counts = {b.dataset: _line_counts(session, b, now) for b in batches}

    def total(key: str) -> int:
        return sum(c[key] for c in counts.values())

    updates = line_updates(batches, now)
    return {
        "lines": len(batches),
        "level3": total("level3"),
        "highGradeDevices": high_grade_devices(session, plants),
        "checkMissed": total("checkMissed"),
        "lastImport": max((u["date"] for u in updates), default=None),
        "attention": [
            {
                "key": key,
                "total": total(key),
                # 件數多的線在前
                "lines": sorted(
                    ({"dataset": d, "count": c[key]} for d, c in counts.items() if c[key]),
                    key=lambda x: (-x["count"], x["dataset"]),
                ),
            }
            for key in ATTENTION
        ],
        "updates": updates,
        "staleDays": STALE_DAYS,
    }
