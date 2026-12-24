"""總覽 CNE 層的各廠彙總（v2.46，spec §51）。

WJ1～WJ8 各一列，沒有資料的廠全部為 0；畫面上的 CNE 數字卡由各廠加總。算法與既有頁面相同：

- levels、level3、escalated：lifecycle.build_states 的現況。level3＋escalated 等於總覽的製程件數
  （escalated 只算還不到 Level 3 的惡化中，兩者不重複）。
- complaints：期間內的客訴筆數。
- eightD：與製程風險管理的完成率、逾期圓餅相同（全部維修，逾期含已完成但晚於預計的）。
- checks：Level 3 點檢，與總覽、點檢看板同一份計算；只給分子與分母，比率由畫面加總後再算。
- repairsByMonth／complaintsByMonth：近 12 個日曆月（含本月，廠區當地日期），不隨期間改變。
- kpovs：期間內維修的 KPOV 筆數，同名合併。
"""

from __future__ import annotations

import datetime as dt
from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FactComplaint, FactRepair, ImportBatch
from .auth import PLANTS
from .due import DUE_OVERDUE, due_status, site_date, site_today
from .lifecycle import build_states
from .overview import line_checks
from .query import CHANGE_WINDOWS, in_bounds, window_bounds

MONTHS = 12
CHECK_KEYS = {"inspected": "total", "warn": "warn", "due": "due", "missed": "missed"}


def recent_months(today: dt.date) -> list[str]:
    last = today.year * 12 + today.month - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(last - MONTHS + 1, last + 1)]


def _empty(plant: str) -> dict:
    return {
        "plant": plant,
        "lines": 0,
        "levels": [0, 0, 0, 0],
        "level3": 0,
        "escalated": 0,
        "complaints": 0,
        "eightD": {"done": 0, "total": 0, "overdue": 0},
        "checks": dict.fromkeys(CHECK_KEYS, 0),
        "repairsByMonth": [0] * MONTHS,
        "complaintsByMonth": [0] * MONTHS,
        "kpovs": Counter(),
    }


def _add_line(
    session: Session, batch: ImportBatch, row: dict, window: str, months: list[str], today: dt.date
) -> None:
    bounds = window_bounds(window)
    row["lines"] += 1

    names: dict[str, str] = {}
    for state in build_states(session, batch.id):
        kpov = state.kpov
        if kpov.kpov_no and kpov.kpov_name:
            names.setdefault(kpov.kpov_no, kpov.kpov_name)
        level = state.level_for("current")
        if level is not None:
            row["levels"][level] += 1
        if level == 3:
            row["level3"] += 1
        elif state.is_escalated_open:
            row["escalated"] += 1

    def count_month(key: str, value: dt.datetime | None) -> None:
        day = site_date(value)
        month = f"{day.year}-{day.month:02d}" if day and day <= today else None
        if month in months:
            row[key][months.index(month)] += 1

    for r in session.scalars(select(FactRepair).where(FactRepair.batch_id == batch.id)):
        due = due_status(r.d8_planned_at, r.d8_done_at, today)
        row["eightD"]["total"] += 1
        row["eightD"]["done"] += r.d8_done_at is not None
        row["eightD"]["overdue"] += bool(due and due["status"] == DUE_OVERDUE)
        count_month("repairsByMonth", r.tested_at)
        if in_bounds(r.tested_at, bounds):
            row["kpovs"][names.get(r.kpov_no) or r.kpov_no or "未填 KPOV"] += 1

    for at in session.scalars(
        select(FactComplaint.complained_at).where(FactComplaint.batch_id == batch.id)
    ):
        count_month("complaintsByMonth", at)
        row["complaints"] += in_bounds(at, bounds)

    totals = line_checks(session, batch, CHANGE_WINDOWS[window])["totals"]
    for key, source in CHECK_KEYS.items():
        row["checks"][key] += totals[source]


def summary(session: Session, batches: list[ImportBatch], window: str) -> dict:
    today = site_today()
    months = recent_months(today)
    rows = {plant: _empty(plant) for plant in PLANTS}
    for batch in batches:
        plant = (batch.plant or "").upper()
        if plant in rows:
            _add_line(session, batch, rows[plant], window, months, today)
    for row in rows.values():
        ordered = sorted(row["kpovs"].items(), key=lambda x: (-x[1], x[0]))
        row["kpovs"] = [{"name": name, "count": n} for name, n in ordered]
    return {"window": window, "months": months, "plants": list(rows.values())}
