"""總覽廣播（spec §16；v2.40 起抽成服務，讓總覽可以一次看多條線，spec §45）。"""

from __future__ import annotations

import datetime as dt

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FactLevelEvent, ImportBatch
from .auth import base_key
from .block import check_blocks, open_blocks
from .check_monitor import (
    SLOT_MISSED,
    SLOT_OK,
    SLOT_WARN,
    check_items,
    monitor_rows,
    shift_payload,
)
from .lifecycle import build_states, event_sort_key
from .query import window_bounds
from .site_settings import get_settings
from .site_time import iso, moment


def line_broadcast(
    session: Session, batch: ImportBatch, window: str, now: dt.datetime | None = None
) -> dict:
    """一條線的廣播。一律看整條線、不吃篩選器：

    - level3：Level 3 個數，期初（期間第一天）→ 現在，與象限圖同一套算法
    - inspection：當班（白班／夜班）的點檢次數：已點檢／應點檢、其中異常
    - escalations：期間內等級提升的站別（ESCALATED 事件，依不良發生時間）
    - alerts：跑馬燈只列需要關注的項目（v2.7）：當班漏點檢、當班點檢異常、期間內升到 Level 3、
    期間內新增的 Level 3；v2.66 起加上沒解除的停線（block）
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    since, _ = window_bounds(window)
    states = build_states(session, batch.id)
    start_states = build_states(session, batch.id, as_of=since)
    level3_now = sum(1 for s in states if s.level_for("current") == 3)
    level3_start = sum(1 for s in start_states if s.level_for("current") == 3)

    settings = get_settings(session, batch.dataset)
    rows = monitor_rows(
        session, check_items(session, batch.id), now=now, dataset=batch.dataset, settings=settings
    )
    slots = [slot for row in rows for slot in row["slots"]]
    shift = shift_payload(now, settings)

    kpovs = {(s.kpov.kpov_no, s.kpov.equipment_code): s.kpov for s in states}
    events = session.scalars(
        select(FactLevelEvent)
        .where(
            FactLevelEvent.batch_id == batch.id,
            FactLevelEvent.transition == "ESCALATED",
        )
    ).all()
    escalations = []
    for e in sorted(events, key=event_sort_key, reverse=True):
        at = moment(e.effective_at)
        kpov = kpovs.get((e.kpov_no, e.equipment_code))
        if kpov is None or not since <= at <= now:
            continue
        escalations.append(
            {
                "station": kpov.station,
                "kpovNo": e.kpov_no,
                "kpovName": kpov.kpov_name,
                "equipmentCode": e.equipment_code,
                "levelBefore": e.level_before,
                "levelAfter": e.level_after,
                "at": iso(e.effective_at),
            }
        )

    # 沒解除的停線（v2.66，spec §70）：不受期間影響，短期對策填好才消失
    alerts = [
        {
            "kind": "block",
            "source": "repair",
            "station": b["station"],
            "equipmentCode": b["equipmentCode"],
            "kpovNo": b["kpovNo"],
            "text": b["kpovName"],
            "level": b["level"],
            "repairId": b["repairId"],
            "serialNo": b["serialNo"],
        }
        for b in open_blocks(session, batch.id, states)
    ]
    # 1pcs 停線清單的項目點檢異常（v2.78，spec §82）：下一次點檢正常才消失
    alerts += [
        {
            "kind": "block",
            "source": "check",
            "station": b["station"],
            "equipmentCode": b["equipmentCode"],
            "kpovNo": b["kpovNo"],
            "text": b["kpovName"],
            "level": b["level"],
            "checkItemId": b["checkItemId"],
            "checkContent": b["checkContent"],
        }
        for b in check_blocks(session, batch)
    ]
    for row in rows:
        for kind, state in (("missed", SLOT_MISSED), ("warn", SLOT_WARN)):
            count = sum(1 for slot in row["slots"] if slot["state"] == state)
            if count:
                alerts.append(
                    {
                        "kind": kind,
                        "station": row["station"],
                        "equipmentCode": row["equipmentCode"],
                        "kpovNo": row["kpovNo"],
                        "text": row["checkContent"],
                        "count": count,
                    }
                )
    # 升到 Level 3：每個 KPOV 取期間內最近一次（escalations 已新到舊）
    to_level3 = {}
    for e in escalations:
        if e["levelAfter"] == 3:
            to_level3.setdefault((e["kpovNo"], e["equipmentCode"]), e)
    for e in to_level3.values():
        alerts.append(
            {
                "kind": "escalatedL3",
                "station": e["station"],
                "equipmentCode": e["equipmentCode"],
                "kpovNo": e["kpovNo"],
                "text": e["kpovName"],
                "levelBefore": e["levelBefore"],
                "levelAfter": 3,
            }
        )
    # 新增的 Level 3：期初不是 Level 3、現在是；已在「升到 Level 3」列出的不重複
    was_level3 = {
        (s.kpov.kpov_no, s.kpov.equipment_code)
        for s in start_states
        if s.level_for("current") == 3
    }
    for st in states:
        key = (st.kpov.kpov_no, st.kpov.equipment_code)
        if st.level_for("current") == 3 and key not in was_level3 and key not in to_level3:
            alerts.append(
                {
                    "kind": "level3New",
                    "station": st.kpov.station,
                    "equipmentCode": st.kpov.equipment_code,
                    "kpovNo": st.kpov.kpov_no,
                    "text": st.kpov.kpov_name,
                }
            )

    return {
        "window": window,
        "since": since.isoformat(),
        "alerts": alerts,
        "level3": {"start": level3_start, "now": level3_now, "delta": level3_now - level3_start},
        "inspection": {
            # 使用者慣稱白班／夜班（與點檢紀錄匯出相同）
            "shift": {
                **shift,
                "name": shift["exportName"],
                "label": shift["label"].replace(shift["name"], shift["exportName"], 1),
            },
            "items": len(rows),
            "expected": len(slots),
            "completed": sum(1 for slot in slots if slot["state"] in (SLOT_OK, SLOT_WARN)),
            "warn": sum(1 for slot in slots if slot["state"] == SLOT_WARN),
        },
        "escalations": escalations,
        "escalatedStations": sorted({x["station"] for x in escalations}),
    }


def merged_broadcast(session: Session, batches: list[ImportBatch], window: str) -> dict:
    """多條線合併的跑馬燈：每則附線別與該線的班別名稱。"""
    now = dt.datetime.now(dt.timezone.utc)
    alerts, labels = [], set()
    for batch in batches:
        data = line_broadcast(session, batch, window, now)
        shift = data["inspection"]["shift"]
        labels.add(shift["label"])
        alerts += [{**a, "dataset": base_key(batch.dataset), "shift": shift["name"]} for a in data["alerts"]]
    # 各線班別不同時不寫死某一班
    return {
        "window": window,
        "alerts": alerts,
        "shiftLabel": labels.pop() if len(labels) == 1 else "當班",
    }
