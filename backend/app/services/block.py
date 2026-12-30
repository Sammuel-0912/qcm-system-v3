"""1pcs 異常停線提醒（Block，spec §70）。

維修不良進來時，那個 KPOV 在不良發生前的等級是 Level 1 或 Level 3，就要停線（Block）；
短期對策（緊急措施）的內容和執行日期都填了才解除。不另外存狀態，每次由維修紀錄算出，
所以改錯、刪除、重新匯入後都會跟著更正。沒解除就一直算，不受期間篩選影響。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FactComplaint, FactRepair
from .lifecycle import KpovState, build_states, event_sort_key
from .site_time import iso, moment

BLOCK_LEVELS = (1, 3)


def contained(record: FactRepair | FactComplaint) -> bool:
    """短期對策已維護：內容和執行日期都有。"""
    return bool((record.emergency_measure or "").strip()) and record.emergency_measure_at is not None


def level_when_found(repair: FactRepair, state: KpovState) -> int | None:
    """不良發生前的等級：那筆維修的失效事件有記就用它；沒選偵測方式、沒有事件的，
    取測試時間以前最後一次等級異動的結果，都沒有就是基準。
    """
    level = state.level_baseline
    tested = moment(repair.tested_at)
    for event in sorted(state.events, key=event_sort_key):
        if event.repair_id == repair.id:
            if event.event_type == "DEGRADE":
                return event.level_before
            continue
        if tested is None or moment(event.effective_at) <= tested:
            level = event.level_after
    return level


def open_blocks(
    session: Session, batch_id: int, states: list[KpovState] | None = None
) -> list[dict]:
    """這條線還沒解除的 Block，新的在前。KPOV 庫找不到的維修判斷不出等級，不算。"""
    states = build_states(session, batch_id) if states is None else states
    by_key = {(s.kpov.kpov_no, s.kpov.equipment_code): s for s in states}
    out = []
    for repair in session.scalars(select(FactRepair).where(FactRepair.batch_id == batch_id)):
        state = by_key.get((repair.kpov_no, repair.equipment_code))
        if state is None or contained(repair):
            continue
        level = level_when_found(repair, state)
        if level in BLOCK_LEVELS:
            out.append((repair, state, level))
    out.sort(key=lambda x: (iso(moment(x[0].tested_at)) or "", x[0].id), reverse=True)
    return [
        {
            "repairId": repair.id,
            "serialNo": repair.serial_no,
            "station": state.kpov.station,
            "equipmentCode": repair.equipment_code,
            "kpovNo": repair.kpov_no,
            "kpovName": state.kpov.kpov_name,
            "level": level,
            "testedAt": iso(repair.tested_at),
        }
        for repair, state, level in out
    ]
