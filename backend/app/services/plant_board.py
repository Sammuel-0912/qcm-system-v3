"""總覽 Delta 層的各廠彙總（v2.46，spec §51；v2.52 改版，§57）。

WJ1～WJ8 各一列，沒有資料的廠全部為 0；畫面上的全公司數字卡由各廠加總。算法與既有頁面相同：

- levels：lifecycle.build_states 的現況 Level；高風險項目＝Level 3。
- worsened：惡化中（現況比基準嚴重），含已到 Level 3 的。
- complaints：期間內的客訴筆數。
- eightD：與製程風險管理的完成率、逾期圓餅相同（全部維修，逾期含已完成但晚於預計的）。
- checks：Level 3 點檢，與總覽、點檢看板同一份計算；只給分子與分母，比率由畫面加總後再算。
- byLine：上述等級、8D、點檢的各線數字，加總等於該廠。
- repairs／complaintRecords：趨勢（依 buckets，廠區當地日期）與同一段時間的 KPOV 筆數（同名合併），
  所以 KPOV 加總等於折線加總。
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
# 期間為天時也畫 7 天，只有一個點看不出趨勢
TREND_DAYS = {"day": 7, "week": 7, "month": 30}
CHECK_KEYS = {"inspected": "total", "warn": "warn", "due": "due", "missed": "missed"}


def recent_months(today: dt.date) -> list[str]:
    last = today.year * 12 + today.month - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(last - MONTHS + 1, last + 1)]


def trend_buckets(window: str, today: dt.date) -> list[str]:
    """趨勢圖的時間軸：年＝近 12 個日曆月（YYYY-MM），其他為每天（YYYY-MM-DD），都含今天。"""
    if window == "year":
        return recent_months(today)
    days = TREND_DAYS[window]
    return [(today - dt.timedelta(days=n)).isoformat() for n in range(days - 1, -1, -1)]


def _counts() -> dict:
    return {
        "levels": [0, 0, 0, 0],
        "worsened": 0,
        "eightD": {"done": 0, "total": 0, "overdue": 0},
        "checks": dict.fromkeys(CHECK_KEYS, 0),
    }


def _empty(plant: str, size: int) -> dict:
    return {
        "plant": plant,
        "lines": 0,
        **_counts(),
        "complaints": 0,
        "byLine": [],
        "repairs": {"trend": [0] * size, "kpovs": Counter()},
        "complaintRecords": {"trend": [0] * size, "kpovs": Counter()},
    }


def _add_line(
    session: Session,
    batch: ImportBatch,
    row: dict,
    window: str,
    index: dict[str, int],
    today: dt.date,
) -> None:
    bounds = window_bounds(window)
    line = {"dataset": batch.dataset, **_counts()}

    names: dict[str, str] = {}
    for state in build_states(session, batch.id):
        kpov = state.kpov
        if kpov.kpov_no and kpov.kpov_name:
            names.setdefault(kpov.kpov_no, kpov.kpov_name)
        level = state.level_for("current")
        if level is not None:
            line["levels"][level] += 1
        line["worsened"] += state.is_escalated_open

    key_length = len(next(iter(index)))  # YYYY-MM 或 YYYY-MM-DD

    def add_record(key: str, at: dt.datetime | None, kpov_no: str | None) -> None:
        day = site_date(at)
        bucket = index.get(day.isoformat()[:key_length]) if day and day <= today else None
        if bucket is not None:
            row[key]["trend"][bucket] += 1
            row[key]["kpovs"][names.get(kpov_no) or kpov_no or "未填 KPOV"] += 1

    for r in session.scalars(select(FactRepair).where(FactRepair.batch_id == batch.id)):
        due = due_status(r.d8_planned_at, r.d8_done_at, today)
        line["eightD"]["total"] += 1
        line["eightD"]["done"] += r.d8_done_at is not None
        line["eightD"]["overdue"] += bool(due and due["status"] == DUE_OVERDUE)
        add_record("repairs", r.tested_at, r.kpov_no)

    for at, kpov_no in session.execute(
        select(FactComplaint.complained_at, FactComplaint.kpov_no).where(
            FactComplaint.batch_id == batch.id
        )
    ):
        add_record("complaintRecords", at, kpov_no)
        row["complaints"] += in_bounds(at, bounds)

    totals = line_checks(session, batch, CHANGE_WINDOWS[window])["totals"]
    line["checks"] = {key: totals[source] for key, source in CHECK_KEYS.items()}

    row["lines"] += 1
    row["byLine"].append(line)
    row["worsened"] += line["worsened"]
    row["levels"] = [a + b for a, b in zip(row["levels"], line["levels"], strict=True)]
    for group in ("eightD", "checks"):
        for key, n in line[group].items():
            row[group][key] += n


def summary(session: Session, batches: list[ImportBatch], window: str) -> dict:
    today = site_today()
    buckets = trend_buckets(window, today)
    index = {bucket: i for i, bucket in enumerate(buckets)}
    rows = {plant: _empty(plant, len(buckets)) for plant in PLANTS}
    for batch in batches:
        plant = (batch.plant or "").upper()
        if plant in rows:
            _add_line(session, batch, rows[plant], window, index, today)
    for row in rows.values():
        row["byLine"].sort(key=lambda x: x["dataset"])
        for key in ("repairs", "complaintRecords"):
            ordered = sorted(row[key]["kpovs"].items(), key=lambda x: (-x[1], x[0]))
            row[key]["kpovs"] = [{"name": name, "count": n} for name, n in ordered]
    return {"window": window, "buckets": buckets, "plants": list(rows.values())}
