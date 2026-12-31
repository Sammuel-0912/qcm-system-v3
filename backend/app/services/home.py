"""模塊頁卡片的關鍵數字（v2.41，spec §46；v2.43 拿掉今日需要關注與各線更新時間，§48）。

數字都沿用各頁面同一套算法，點進去看到的才會一致。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import EquipLibVersion, ImportBatch
from .auth import MQA, module_of
from .equip_library import kpiv_view
from .lifecycle import build_states

HIGH_GRADES = ("4", "5")


def _level3(session: Session, batch: ImportBatch) -> int:
    """現況 Level 3（高風險）項數；同編號、同設備可能有多列，和總覽一樣逐列計數，不合併。"""
    return sum(1 for s in build_states(session, batch.id) if s.level_for("current") == 3)


def high_grade_devices(session: Session, plants: list[str] | None) -> int | None:
    """設備參數 4、5 級的台數（一台取最高等級）；plants=None 為全部廠區，都沒匯入回 None。"""
    query = select(EquipLibVersion.plant).where(
        EquipLibVersion.kind == "kpiv", EquipLibVersion.is_active
    )
    if plants is not None:
        query = query.where(EquipLibVersion.plant.in_(plants))
    found = [
        kpiv_view(session, p)["stats"]
        for p in session.scalars(query.distinct())
        if module_of(p) == MQA
    ]
    if not found:
        return None
    return sum(stats["grades"][g] for stats in found for g in HIGH_GRADES)


def summary(
    session: Session,
    batches: list[ImportBatch],
    dqa_batches: list[ImportBatch],
    plants: list[str] | None,
) -> dict:
    return {
        "lines": len(batches),
        "level3": sum(_level3(session, b) for b in batches),
        # 還沒匯入過是 None，和匯入後沒有 Level 3 的 0 分開
        "dqaLevel3": sum(_level3(session, b) for b in dqa_batches) if dqa_batches else None,
        "highGradeDevices": high_grade_devices(session, plants),
    }
