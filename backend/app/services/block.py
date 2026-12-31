"""1pcs 異常停線提醒（Block，spec §70）。

維修不良進來時，那個 KPOV 在不良發生前的等級是 Level 1 或 Level 3，就要停線（Block）；
短期對策（緊急措施）的內容和執行日期都填了才解除。不另外存狀態，每次由維修紀錄算出，
所以改錯、刪除、重新匯入後都會跟著更正。沒解除就一直算，不受期間篩選影響。

v2.78 起（spec §82）點檢也會觸發：1pcs 停線清單裡的項目，最近一次點檢是異常就 Block，
下一次點檢正常就解除，和短期對策無關。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FactComplaint, FactRepair, ImportBatch, StopListItem
from .check_monitor import check_history, check_items, item_key
from .lifecycle import KpovState, build_states, event_sort_key
from .site_time import iso, moment
from .station_display import station_list
from .stop_list import stop_items
from .zh_fold import fold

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


def _same_kpov(stop: StopListItem, item) -> bool:
    """清單沒填 KPOV 編號時改比名稱。"""
    if stop.kpov_no:
        return stop.kpov_no.strip().upper() == (item.kpov_no or "").strip().upper()
    return fold(stop.kpov_name) == fold(item.kpov_name or "")


def check_blocks(session: Session, batch: ImportBatch) -> list[dict]:
    """1pcs 停線清單裡（站別＋KPOV 都相同）最近一次點檢異常的項目，每個點檢項目一筆。

    停用的點檢項目不會再有下一次點檢，所以不算；設備參數沒有 KPOV 編號，也不算。
    """
    stops = stop_items(session, batch.dataset)
    if not stops:
        return []
    items = [i for i in check_items(session, batch.id) if i.kpov_no and i.equipment_code]

    # 清單的站別是文字：先對現場名稱，對不到才對 KPOV 庫、點檢項目的站名（兩站的名稱可能互換過）
    stations = station_list(session, batch.id, batch.dataset)
    names: list[dict[str, set[str]]] = [{}, {}, {}]
    for s in stations:
        names[0].setdefault(fold(s["displayName"] or ""), set()).add(s["equipmentCode"])
        names[1].setdefault(fold(s["station"] or ""), set()).add(s["equipmentCode"])
    for i in items:
        names[2].setdefault(fold(i.station or ""), set()).add(i.equipment_code)

    def codes(stop: StopListItem) -> set[str]:
        return next((n[key] for n in names if (key := fold(stop.station)) in n), set())

    targets = [(stop, codes(stop)) for stop in stops]
    hits = []
    for item in items:
        stop = next(
            (s for s, c in targets if item.equipment_code in c and _same_kpov(s, item)), None
        )
        if stop is not None:
            hits.append((item, stop))
    history = check_history(session, [i for i, _ in hits], batch.dataset)
    out = []
    for item, stop in hits:
        records = history.get(item_key(item.equipment_code, item.kpov_no, item.check_content))
        if records and records[0].status == "warn":
            out.append(
                {
                    "checkItemId": item.id,
                    "checkContent": item.check_content,
                    "station": stop.station,
                    "equipmentCode": item.equipment_code,
                    "kpovNo": item.kpov_no,
                    "kpovName": stop.kpov_name,
                    "level": stop.level,
                    "inspectedAt": iso(records[0].inspected_at),
                }
            )
    out.sort(key=lambda b: b["inspectedAt"], reverse=True)
    return out
