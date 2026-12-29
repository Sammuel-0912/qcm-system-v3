"""總覽（v2.40，spec §45）：Delta（全公司）→ 廠區 → 產品廠 → 線別，同一塊畫面依範圍加總。

資料來源是各資料集（一條線）的生效批次，每一層都是底下各線的加總，不另外存：

- levels：各 KPOV×設備 的現況 Level（lifecycle.build_states，與象限圖同一套）。
- repairsTotal：全部維修筆數，不隨期間改變，與製程風險管理未篩選的總數相同（v2.63，畫面的「製程件數」）。
- repairs／complaints：期間內的維修（測試時間）與客訴（客訴日期）筆數，含未填設備ID 的。
- bubbles：惡化中（現況比基準嚴重）與現況 Level 3 的 KPOV（v2.44），
  附風險優先分數（risk.score_item）與期間內件數。
- checks：Level 3 點檢，與點檢看板同一套（check_trend）。異常率＝異常 ÷ 已點檢次數，
  漏檢率＝漏檢格數 ÷ 已到時間的點檢格數；沒有分母時為 None。
"""

from __future__ import annotations

from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    CheckCountImport,
    CheckPhotoInspection,
    FactComplaint,
    FactRepair,
    ImportBatch,
)
from . import risk
from .auth import PLANTS
from .check_monitor import check_items, item_key
from .check_trend import check_trend
from .lifecycle import build_states
from .query import CHANGE_WINDOWS, in_bounds, window_bounds
from .site_settings import get_settings

LEVELS = ("company", "plant", "factory", "line")
TOP_ITEMS = 5


def parse_path(path: str | None) -> list[str]:
    parts = [p.strip().upper() for p in (path or "").split("/") if p.strip()]
    if len(parts) >= len(LEVELS):
        raise ValueError("path 最多三層：廠區/產品廠/線別")
    if parts and parts[0] not in PLANTS:
        raise ValueError(f"廠區只能是 {'、'.join(PLANTS)}")
    return parts


def in_scope(batches: list[ImportBatch], parts: list[str]) -> list[ImportBatch]:
    def key(b: ImportBatch) -> list[str]:
        return [(v or "").upper() for v in (b.plant, b.factory, b.line_code)]

    return [b for b in batches if key(b)[: len(parts)] == parts]


def line_checks(session: Session, batch: ImportBatch, days: int) -> dict:
    items = check_items(session, batch.id)
    current = {item_key(i.equipment_code, i.kpov_no, i.check_content) for i in items}
    records = [
        r
        for r in session.scalars(
            select(CheckPhotoInspection).where(CheckPhotoInspection.dataset == batch.dataset)
        )
        if item_key(r.equipment_code, r.kpov_no, r.check_content) in current
    ]
    imported = session.scalars(
        select(CheckCountImport).where(CheckCountImport.dataset == batch.dataset)
    ).all()
    return check_trend(
        items, records, days, imported=imported, settings=get_settings(session, batch.dataset)
    )


def summary(session: Session, batches: list[ImportBatch], parts: list[str], window: str) -> dict:
    bounds = window_bounds(window)
    weights, _ = risk.get_weights(session)
    levels, unrated = [0, 0, 0, 0], 0
    repairs = repairs_total = complaints = 0
    bubbles: list[dict] = []
    totals: Counter[str] = Counter()
    warned: Counter[str] = Counter()

    for batch in batches:
        for state in build_states(session, batch.id):
            level = state.level_for("current")
            if level is None:
                unrated += 1
            else:
                levels[level] += 1

        def by_target(model, date_column, batch_id=batch.id) -> tuple[int, int, Counter]:
            rows = session.execute(
                select(model.kpov_no, model.equipment_code, date_column).where(
                    model.batch_id == batch_id
                )
            ).all()
            hits = [(k, e) for k, e, at in rows if in_bounds(at, bounds)]
            return len(rows), len(hits), Counter(hits)

        total, n, repair_hits = by_target(FactRepair, FactRepair.tested_at)
        repairs_total += total
        repairs += n
        _, n, complaint_hits = by_target(FactComplaint, FactComplaint.complained_at)
        complaints += n

        for item in risk.collect_items(
            session, batch.id, batch.dataset, weights, focus=True
        ):
            f = item["factors"]
            target = (item["kpovNo"], item["equipmentCode"])
            own = bool(item["equipmentCode"])  # 沒有設備代碼的對不到維修／客訴
            bubbles.append(
                {
                    "key": "|".join(
                        [batch.dataset, item["attribute"] or "", item["station"], item["key"]]
                    ),
                    "dataset": batch.dataset,
                    "kpovNo": item["kpovNo"],
                    "kpovName": item["kpovName"],
                    "station": item["station"],
                    "equipmentCode": item["equipmentCode"],
                    "level": f["level"],
                    "levelBaseline": item["levelBaseline"],
                    "smallY": f["smallY"],
                    "bigY": f["bigY"],
                    "score": risk.score_item(f, weights)[0],
                    "repairs": repair_hits[target] if own else 0,
                    "complaints": complaint_hits[target] if own else 0,
                }
            )

        checks = line_checks(session, batch, CHANGE_WINDOWS[window])
        for k in ("total", "warn", "missed", "due"):
            totals[k] += checks["totals"][k]
        for row in checks["items"]:
            if row["warn"]:
                warned[(row["checkContent"] or "").strip()] += row["warn"]

    bubbles.sort(
        key=lambda b: (-b["score"], -b["level"], -(b["repairs"] + b["complaints"]), b["key"])
    )
    return {
        "path": parts,
        "level": LEVELS[len(parts)],
        "window": window,
        "since": bounds[0].isoformat(),
        "lines": [b.dataset for b in batches],
        "levels": levels,
        "unrated": unrated,
        "repairs": repairs,
        "repairsTotal": repairs_total,
        "complaints": complaints,
        "bubbles": bubbles,
        "checks": {
            "inspected": totals["total"],
            "warn": totals["warn"],
            "warnRate": totals["warn"] / totals["total"] if totals["total"] else None,
            "due": totals["due"],
            "missed": totals["missed"],
            "missedRate": totals["missed"] / totals["due"] if totals["due"] else None,
            "items": [
                {"checkContent": text, "warn": n}
                for text, n in sorted(warned.items(), key=lambda x: (-x[1], x[0]))[:TOP_ITEMS]
            ],
        },
    }
