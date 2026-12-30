"""風險優先分數（v2.28，spec §33）。

Level 由小y／大Y 以 5／6 切分判定，本身已是規則；這裡回答「這些 Level 2／3 該先處理哪一個」。
用可以解釋的加權規則，不用機器學習：

- 計分因子（collect_items）：Level、偵測深度、近期維修／客訴筆數、點檢異常與漏檢次數、
  改善逾期天數、未重新評估的 PCN／ECN 變更、近期 Level 惡化。
- 計分（score_item）：因子 × 權重，各項有上限，總分 0–100。每一項都寫成上榜原因。
- 分級（build_priority）：強制上榜＋分數門檻，「本週必處理」有筆數上限（REQ-RISK-04）。
- 權重（PARAMS）：全廠共用一套，由主管在網頁調整；
  可用主管的成對比較，以網格搜尋建議權重（REQ-RISK-08）。
"""

from __future__ import annotations

import datetime as dt
import itertools
import random

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import DETECTION_THRESHOLD
from ..models import (
    CheckCountImport,
    CheckPhotoInspection,
    FactChangeRecord,
    FactComplaint,
    FactKpov,
    FactRepair,
    RiskSetting,
    RiskSnapshot,
)
from .check_monitor import check_items, item_key, key_aliases, utc
from .check_trend import item_check_counts
from .due import DUE_OVERDUE, due_status, site_today
from .lifecycle import KpovState, build_states
from .site_settings import get_settings
from .site_time import moment

# --------------------------------------------------------------------------- 權重

GROUPS = {
    "severity": "嚴重度",
    "events": "實際發生",
    "execution": "管理執行",
    "forced": "強制上榜",
    "tiers": "分級",
}


def _p(key, group, label, default, lo=0, hi=100, unit="分", hint=""):
    return {
        "key": key,
        "group": group,
        "label": label,
        "default": default,
        "min": lo,
        "max": hi,
        "unit": unit,
        "hint": hint,
    }


PARAMS: list[dict] = [
    _p("level3", "severity", "Level 3 基礎分", 25),
    _p("level2", "severity", "Level 2 基礎分", 18, hint="L2 比 L1 重：站內攔不住，要到後段才發現"),
    _p("depthPer", "severity", "偵測深度：不合格軸每超過 1 分", 1),
    _p("depthCap", "severity", "偵測深度上限", 10),
    _p("repairPer", "events", "維修每筆", 5),
    _p("repairCap", "events", "維修上限", 20),
    _p("repairDays", "events", "維修觀察天數", 30, 1, 365, "天"),
    _p("complaintPer", "events", "客訴每筆", 10),
    _p("complaintCap", "events", "客訴上限", 20),
    _p("complaintDays", "events", "客訴觀察天數", 90, 1, 365, "天"),
    _p("checkWarnPer", "execution", "點檢異常每次", 3),
    _p("checkMissedPer", "execution", "漏檢每次", 2),
    _p("checkCap", "execution", "點檢上限", 10),
    _p("checkDays", "execution", "點檢觀察天數", 30, 1, 90, "天"),
    _p("overdueLow", "execution", "改善逾期（短）", 4),
    _p("overdueMid", "execution", "改善逾期（中）", 7),
    _p("overdueHigh", "execution", "改善逾期（長）", 10),
    _p("overdueMidOver", "execution", "逾期超過幾天算「中」", 14, 1, 365, "天"),
    _p("overdueHighOver", "execution", "逾期超過幾天算「長」", 30, 1, 365, "天"),
    _p("pcnPoints", "execution", "PCN／ECN 變更未重新評估", 5),
    _p("pcnDays", "execution", "PCN／ECN 觀察天數", 30, 1, 365, "天"),
    _p("escalationDays", "forced", "Level 惡化：近幾天內", 30, 1, 365, "天"),
    _p("forcedOverdueDays", "forced", "改善逾期超過幾天", 30, 1, 365, "天"),
    _p("tierMust", "tiers", "本週必處理門檻", 60),
    _p("tierPriority", "tiers", "本週優先門檻", 40),
    _p("tierWatch", "tiers", "觀察門檻", 20),
    _p("mustLimit", "tiers", "本週必處理最多筆數", 10, 1, 50, "筆"),
]
PARAM_BY_KEY = {p["key"]: p for p in PARAMS}
DEFAULT_WEIGHTS: dict[str, int] = {p["key"]: p["default"] for p in PARAMS}
SETTING_ID = 1


def max_score(w: dict) -> int:
    """每一項都拿到上限時的總分；權重設計上應為 100。"""
    return (
        w["level3"]
        + w["depthCap"]
        + w["repairCap"]
        + w["complaintCap"]
        + w["checkCap"]
        + w["overdueHigh"]
        + w["pcnPoints"]
    )


def validate_weights(raw: dict) -> dict[str, int]:
    """補上缺的鍵、檢查範圍與先後關係；不合理時丟 ValueError（中文訊息）。"""
    w: dict[str, int] = {}
    for p in PARAMS:
        value = raw.get(p["key"], p["default"])
        try:
            value = int(value)
        except (TypeError, ValueError):
            raise ValueError(f"「{p['label']}」要是整數") from None
        if not p["min"] <= value <= p["max"]:
            raise ValueError(f"「{p['label']}」要在 {p['min']}～{p['max']} 之間")
        w[p["key"]] = value
    if w["level3"] <= w["level2"]:
        raise ValueError("Level 3 基礎分要大於 Level 2")
    if not w["overdueLow"] <= w["overdueMid"] <= w["overdueHigh"]:
        raise ValueError("改善逾期的分數要「短 ≤ 中 ≤ 長」")
    if w["overdueMidOver"] >= w["overdueHighOver"]:
        raise ValueError("逾期「中」的天數要小於「長」")
    if not w["tierMust"] > w["tierPriority"] > w["tierWatch"]:
        raise ValueError("分級門檻要「必處理 > 優先 > 觀察」")
    return w


def get_weights(session: Session) -> tuple[dict[str, int], RiskSetting | None]:
    row = session.get(RiskSetting, SETTING_ID)
    if row is None:
        return dict(DEFAULT_WEIGHTS), None
    try:
        return validate_weights(row.weights or {}), row
    except ValueError:
        return dict(DEFAULT_WEIGHTS), row


# --------------------------------------------------------------------------- 計分因子


def item_key_of(kpov: FactKpov) -> str:
    return f"{kpov.equipment_code or kpov.station}|{kpov.kpov_no or ''}"


def change_applies(record: FactChangeRecord, kpov: FactKpov) -> bool:
    """這筆 PCN／ECN 是否作用在這個 KPOV（與 KPOV 歷程時間軸相同的比對規則）。"""
    if record.kind == "PCN":
        if record.kpov_no != kpov.kpov_no:
            return False
        # 有設備ID 以設備比對；OP 站的 PCN 若匯入時未補上設備ID（舊批次），退回以站別比對
        if record.equipment_code:
            return record.equipment_code == kpov.equipment_code
        return bool(record.station) and record.station == kpov.station
    plant_wide = not record.equipment_code and not record.station
    hits = (record.equipment_code and record.equipment_code == kpov.equipment_code) or (
        record.station and record.station == kpov.station
    )
    if not plant_wide and not hits:
        return False
    return not (record.kpov_no and record.kpov_no != kpov.kpov_no)


def _in_window(value: dt.datetime | None, now: dt.datetime, days: int) -> bool:
    if value is None:
        return False
    return now - dt.timedelta(days=days) <= moment(value) <= now


def depth_of(small_y: int | None, big_y: int | None) -> int:
    """偵測深度：不合格（> 切點）那一軸超過切點的分數合計。例：小y 8＋大Y 7 → 3＋2＝5。"""
    return sum(max(0, s - DETECTION_THRESHOLD) for s in (small_y, big_y) if s is not None)


def _escalation(state: KpovState, now: dt.datetime, days: int) -> dict | None:
    """近 days 天內最後一筆已生效的惡化事件。"""
    hits = [
        e
        for e in state.events
        if e.transition == "ESCALATED" and _in_window(e.effective_at, now, days)
    ]
    if not hits:
        return None
    last = hits[-1]  # state.events 已依生效時間排序
    return {
        "from": last.level_before,
        "to": last.level_after,
        "at": utc(last.effective_at).isoformat(),
    }


def _needs_focus(state: KpovState, now: dt.datetime, contained: set[int]) -> bool:
    """Level 3 或惡化中；最後的失效都已下短期對策的，改看那些失效發生前的等級。"""
    if state.level_current != 3 and not state.is_escalated_open:
        return False
    level = state.level_current
    for event in reversed(state.events):
        if moment(event.effective_at) > now:
            continue
        if event.event_type != "DEGRADE" or event.repair_id not in contained:
            break
        level = event.level_before
    if level is None:
        return False
    return level == 3 or (state.level_baseline is not None and level > state.level_baseline)


def collect_items(
    session: Session,
    batch_id: int,
    dataset: str,
    w: dict,
    now: dt.datetime | None = None,
    *,
    focus: bool = False,
    blocked: set[tuple] = frozenset(),
    contained: set[int] = frozenset(),
) -> list[dict]:
    """目前 Level 2／3 的每個 KPOV（KPOV × 設備）與它的計分因子（REQ-RISK-01）。

    focus=True（總覽氣泡圖，v2.44）：改取 Level 3、惡化中（現況比基準嚴重），
    以及 blocked 裡的（KPOV 编号, 設備代碼）——Block 還沒解除的（v2.67，不論現況 Level）。
    contained 是短期對策已填完的維修 id：等級只是被它們拉高的就不列，不必等長期對策（v2.69）。
    """
    now = utc(now or dt.datetime.now(dt.timezone.utc))
    today = site_today(now)

    def is_blocked(s) -> bool:
        return (s.kpov.kpov_no, s.kpov.equipment_code) in blocked

    states = [
        s
        for s in build_states(session, batch_id, as_of=now)
        if (
            is_blocked(s) or _needs_focus(s, now, contained)
            if focus
            else s.level_current in (2, 3)
        )
    ]
    if not states:
        return []

    repairs = session.scalars(select(FactRepair).where(FactRepair.batch_id == batch_id)).all()
    complaints = session.scalars(
        select(FactComplaint).where(FactComplaint.batch_id == batch_id)
    ).all()
    changes = session.scalars(
        select(FactChangeRecord).where(FactChangeRecord.batch_id == batch_id)
    ).all()

    # 點檢：與點檢看板同一套異常次數與漏點檢算法
    items = check_items(session, batch_id, include_inactive=True)
    current_items = key_aliases(items)
    records = [
        r
        for r in session.scalars(
            select(CheckPhotoInspection).where(CheckPhotoInspection.dataset == dataset)
        ).all()
        if item_key(r.equipment_code, r.kpov_no, r.check_content) in current_items
    ]
    imported = session.scalars(
        select(CheckCountImport).where(CheckCountImport.dataset == dataset)
    ).all()
    per_item = item_check_counts(
        items,
        records,
        w["checkDays"],
        now=now,
        imported=imported,
        settings=get_settings(session, dataset),
    )
    checks: dict[tuple[str, str], dict[str, int]] = {}
    for (equipment, kpov_no, _content), counts in per_item.items():
        entry = checks.setdefault((equipment, kpov_no), {"warn": 0, "missed": 0})
        entry["warn"] += counts["warn"]
        entry["missed"] += counts["missed"]

    by_target: dict[tuple, list] = {}
    for r in repairs:
        by_target.setdefault(("repair", r.kpov_no, r.equipment_code), []).append(r)
    for c in complaints:
        by_target.setdefault(("complaint", c.kpov_no, c.equipment_code), []).append(c)

    out = []
    for state in states:
        kpov = state.kpov
        equipment = kpov.equipment_code
        own_repairs = by_target.get(("repair", kpov.kpov_no, equipment), []) if equipment else []
        own_complaints = (
            by_target.get(("complaint", kpov.kpov_no, equipment), []) if equipment else []
        )

        overdue = 0
        for planned, done in [(r.d8_planned_at, r.d8_done_at) for r in own_repairs] + [
            (c.planned_at, c.done_at) for c in own_complaints
        ]:
            if done is not None:
                continue
            due = due_status(planned, None, today)
            if due and due["status"] == DUE_OVERDUE:
                overdue = max(overdue, due["overdueDays"])

        unassessed = [
            r
            for r in changes
            if (r.equipment_code or r.station)  # 全廠適用的 ECN 不區分 KPOV，不計
            and _in_window(r.effective_at, now, w["pcnDays"])
            and change_applies(r, kpov)
            and not any(e.note == f"PCN#{r.id}" for e in state.events)
        ]
        check = checks.get((equipment or "", kpov.kpov_no or ""), {"warn": 0, "missed": 0})
        small_y, big_y = state.small_y_current, state.big_y_current
        out.append(
            {
                "key": item_key_of(kpov),
                "kpovNo": kpov.kpov_no,
                "kpovName": kpov.kpov_name,
                "station": kpov.station,
                "equipmentCode": equipment,
                "attribute": kpov.attribute1,
                "levelBaseline": state.level_baseline,
                "blocked": is_blocked(state),
                "factors": {
                    "level": state.level_current,
                    "smallY": small_y,
                    "bigY": big_y,
                    "depth": depth_of(small_y, big_y),
                    "repairs": sum(
                        1 for r in own_repairs if _in_window(r.tested_at, now, w["repairDays"])
                    ),
                    "complaints": sum(
                        1
                        for c in own_complaints
                        if _in_window(c.complained_at, now, w["complaintDays"])
                    ),
                    "checkWarn": check["warn"],
                    "checkMissed": check["missed"],
                    "overdueDays": overdue,
                    "changes": len(unassessed),
                    "escalation": _escalation(state, now, w["escalationDays"]),
                },
            }
        )
    return out


# --------------------------------------------------------------------------- 計分與分級


def overdue_points(days: int, w: dict) -> int:
    if days <= 0:
        return 0
    if days > w["overdueHighOver"]:
        return w["overdueHigh"]
    if days > w["overdueMidOver"]:
        return w["overdueMid"]
    return w["overdueLow"]


def score_item(f: dict, w: dict) -> tuple[int, dict[str, int]]:
    """→（總分 0–100, 各項分數）。"""
    check_raw = f["checkWarn"] * w["checkWarnPer"] + f["checkMissed"] * w["checkMissedPer"]
    points = {
        "level": {3: w["level3"], 2: w["level2"]}.get(f["level"], 0),
        "depth": min(w["depthCap"], f["depth"] * w["depthPer"]),
        "repair": min(w["repairCap"], f["repairs"] * w["repairPer"]),
        "complaint": min(w["complaintCap"], f["complaints"] * w["complaintPer"]),
        "check": min(w["checkCap"], check_raw),
        "overdue": overdue_points(f["overdueDays"], w),
        "pcn": w["pcnPoints"] if f["changes"] else 0,
    }
    return min(100, sum(points.values())), points


def forced_reasons(f: dict, w: dict) -> list[str]:
    """強制上榜（REQ-RISK-03），不看分數。"""
    out = []
    esc = f.get("escalation")
    if esc:
        out.append(f"近 {w['escalationDays']} 天 Level 惡化 {esc['from']}→{esc['to']}")
    if f["level"] == 3 and f["complaints"]:
        out.append(f"Level 3 且近 {w['complaintDays']} 天有客訴")
    if f["overdueDays"] > w["forcedOverdueDays"]:
        out.append(f"改善逾期超過 {w['forcedOverdueDays']} 天")
    return out


def reason_parts(f: dict, points: dict, w: dict) -> list[str]:
    """上榜原因（REQ-RISK-05）：有計分的項目各一句。"""
    y = "—" if f["smallY"] is None else f["smallY"]
    big = "—" if f["bigY"] is None else f["bigY"]
    parts = [f"Level {f['level']}（y{y}／Y{big}）"]
    if points["repair"]:
        parts.append(f"近 {w['repairDays']} 天維修 {f['repairs']} 筆")
    if points["complaint"]:
        parts.append(f"近 {w['complaintDays']} 天客訴 {f['complaints']} 筆")
    if points["check"]:
        what = []
        if f["checkWarn"]:
            what.append(f"異常 {f['checkWarn']} 次")
        if f["checkMissed"]:
            what.append(f"漏檢 {f['checkMissed']} 次")
        parts.append(f"近 {w['checkDays']} 天點檢" + "、".join(what))
    if points["overdue"]:
        parts.append(f"改善逾期 {f['overdueDays']} 天")
    if points["pcn"]:
        parts.append(f"近 {w['pcnDays']} 天 PCN／ECN 變更 {f['changes']} 筆未重新評估")
    return parts


TIER_MUST = "must"
TIER_PRIORITY = "priority"
TIER_WATCH = "watch"
TIER_LABELS = {TIER_MUST: "本週必處理", TIER_PRIORITY: "本週優先", TIER_WATCH: "觀察"}


def build_priority(items: list[dict], w: dict) -> dict:
    """計分、強制上榜與分級（REQ-RISK-04）。items 為 collect_items 的結果（不會被修改）。"""
    scored = []
    for item in items:
        f = item["factors"]
        score, points = score_item(f, w)
        forced = forced_reasons(f, w)
        scored.append(
            {
                **item,
                "score": score,
                "points": points,
                "forced": forced,
                "reasons": reason_parts(f, points, w),
                "overflow": False,
            }
        )
    scored.sort(
        key=lambda r: (
            not r["forced"],
            -r["score"],
            -r["factors"]["level"],
            -r["factors"]["depth"],
            r["kpovNo"] or "",
            r["key"],
        )
    )
    must_count = sum(1 for r in scored if r["forced"])
    below = 0
    listed = []
    for r in scored:
        if r["forced"]:
            r["tier"] = TIER_MUST
        elif r["score"] >= w["tierMust"]:
            if must_count < w["mustLimit"]:
                r["tier"] = TIER_MUST
                must_count += 1
            else:
                r["tier"] = TIER_PRIORITY
                r["overflow"] = True  # 分數夠，但必處理名額已滿
        elif r["score"] >= w["tierPriority"]:
            r["tier"] = TIER_PRIORITY
        elif r["score"] >= w["tierWatch"]:
            r["tier"] = TIER_WATCH
        else:
            r["tier"] = None
            below += 1
            continue
        listed.append(r)
    order = {TIER_MUST: 0, TIER_PRIORITY: 1, TIER_WATCH: 2}
    listed.sort(key=lambda r: order[r["tier"]])  # 穩定排序：同一級內維持上面的順序
    return {
        "items": listed,
        "all": scored,
        "counts": {
            TIER_MUST: sum(1 for r in listed if r["tier"] == TIER_MUST),
            TIER_PRIORITY: sum(1 for r in listed if r["tier"] == TIER_PRIORITY),
            TIER_WATCH: sum(1 for r in listed if r["tier"] == TIER_WATCH),
            "below": below,
            "total": len(scored),
        },
    }


def diff_tiers(before: dict, after: dict) -> list[dict]:
    """權重調整前後，分級有變的 KPOV（REQ-RISK-06）。"""
    old = {r["key"]: r for r in before["all"]}
    new = {r["key"]: r for r in after["all"]}
    out = []
    for key, r in new.items():
        o = old.get(key)
        old_tier = o.get("tier") if o else None
        if old_tier != r.get("tier") or (o and o["score"] != r["score"]):
            out.append(
                {
                    "key": key,
                    "kpovNo": r["kpovNo"],
                    "kpovName": r["kpovName"],
                    "station": r["station"],
                    "fromTier": old_tier,
                    "toTier": r.get("tier"),
                    "fromScore": o["score"] if o else None,
                    "toScore": r["score"],
                }
            )
    rank = {TIER_MUST: 0, TIER_PRIORITY: 1, TIER_WATCH: 2, None: 3}
    out.sort(
        key=lambda d: (
            d["fromTier"] == d["toTier"],
            min(rank[d["fromTier"]], rank[d["toTier"]]),
            -d["toScore"],
        )
    )
    return out


# --------------------------------------------------------------------------- 每週快照


def week_of(now: dt.datetime) -> str:
    year, week, _ = site_today(now).isocalendar()
    return f"{year}-W{week:02d}"


def ensure_snapshot(
    session: Session,
    dataset: str,
    batch_id: int,
    w: dict,
    result: dict,
    now: dt.datetime | None = None,
) -> RiskSnapshot:
    """這條線本週還沒有快照就存一份（REQ-RISK-07）：
    權重＋每個 Level 2／3 KPOV 的因子、分數、分級。"""
    now = utc(now or dt.datetime.now(dt.timezone.utc))
    week = week_of(now)
    row = session.scalars(
        select(RiskSnapshot).where(RiskSnapshot.dataset == dataset, RiskSnapshot.week == week)
    ).first()
    if row is not None:
        return row
    row = RiskSnapshot(
        dataset=dataset,
        week=week,
        taken_at=now,
        batch_id=batch_id,
        weights=dict(w),
        items=[
            {
                "key": r["key"],
                "kpovNo": r["kpovNo"],
                "station": r["station"],
                "equipmentCode": r["equipmentCode"],
                "factors": r["factors"],
                "score": r["score"],
                "tier": r["tier"],
                "forced": r["forced"],
            }
            for r in result["all"]
        ],
    )
    session.add(row)
    try:
        session.commit()
    except IntegrityError:  # 兩個人同時第一次打開本週清單：用先存好的那一份
        session.rollback()
        return session.scalars(
            select(RiskSnapshot).where(RiskSnapshot.dataset == dataset, RiskSnapshot.week == week)
        ).one()
    return row


# --------------------------------------------------------------------------- 主管成對比較


def _signature(f: dict) -> tuple:
    return (
        f["level"],
        f["depth"],
        f["repairs"],
        f["complaints"],
        f["checkWarn"],
        f["checkMissed"],
        f["overdueDays"],
        f["changes"],
    )


CLOSE_SCORE = 15


def pick_pair(
    scored: list[dict], judged: set[frozenset], rng: random.Random | None = None
) -> tuple[dict, dict] | None:
    """挑一組還沒比較過、因子不同的 KPOV（REQ-RISK-09）。

    優先挑目前分數相近（差 ≤ 15）的組合：這些最需要主管判斷，分數差很多的組合主管多半也同意。
    """
    rng = rng or random.Random()
    close, other = [], []
    for a, b in itertools.combinations(scored, 2):
        if frozenset((a["key"], b["key"])) in judged:
            continue
        if _signature(a["factors"]) == _signature(b["factors"]):
            continue
        (close if abs(a["score"] - b["score"]) <= CLOSE_SCORE else other).append((a, b))
    pool = close or other
    if not pool:
        return None
    a, b = rng.choice(pool)
    return (a, b) if rng.random() < 0.5 else (b, a)


# --------------------------------------------------------------------------- 網格搜尋


# （參數, 步距）：以現行權重為中心，每項試 −步距、0、＋步距
GRID: list[tuple[str, int, str]] = [
    ("level3", 3, "Level 3 基礎分"),
    ("level2", 3, "Level 2 基礎分"),
    ("repairPer", 2, "維修每筆"),
    ("complaintPer", 3, "客訴每筆"),
    ("checkWarnPer", 1, "點檢異常每次"),
    ("checkMissedPer", 1, "漏檢每次"),
    ("overdueShift", 2, "改善逾期（短／中／長同加減）"),
    ("pcnPoints", 2, "PCN／ECN 變更未重新評估"),
]
MIN_JUDGEMENTS = 20


def _apply(w: dict, combo: dict) -> dict:
    out = dict(w)
    for key, value in combo.items():
        if key == "overdueShift":
            for k in ("overdueLow", "overdueMid", "overdueHigh"):
                out[k] = w[k] + value
        else:
            out[key] = value
    return out


def grid_search(judgements: list[tuple[dict, dict]], w: dict) -> dict:
    """以主管的成對比較校準權重（REQ-RISK-08）。

    judgements：（被選為先處理的因子, 另一邊的因子）。符合率＝分數較高的一邊正是主管選的那邊的比例
    （同分算一半）。資料少時常有很多組一樣好，取「與現行權重差距最小」的那組，並列出這些組合的範圍。
    """
    n = len(judgements)
    candidates: dict[str, list[int]] = {}
    for key, step, _ in GRID:
        center = 0 if key == "overdueShift" else w[key]
        values = [center - step, center, center + step]
        if key == "overdueShift":
            values = [v for v in values if w["overdueLow"] + v >= 0]
        else:
            lo, hi = PARAM_BY_KEY[key]["min"], PARAM_BY_KEY[key]["max"]
            values = [v for v in values if lo <= v <= hi]
        candidates[key] = values

    # 各項分數只取決於自己的參數：先算好每個參數值下「選的那邊 − 另一邊」的分差，組合時直接相加
    def diffs(fn) -> list[float]:
        return [fn(chosen) - fn(other) for chosen, other in judgements]

    base = diffs(lambda f: min(w["depthCap"], f["depth"] * w["depthPer"]))
    level = {
        (l3, l2): diffs(lambda f, l3=l3, l2=l2: l3 if f["level"] == 3 else l2)
        for l3 in candidates["level3"]
        for l2 in candidates["level2"]
    }
    repair = {
        v: diffs(lambda f, v=v: min(w["repairCap"], f["repairs"] * v))
        for v in candidates["repairPer"]
    }
    complaint = {
        v: diffs(lambda f, v=v: min(w["complaintCap"], f["complaints"] * v))
        for v in candidates["complaintPer"]
    }
    check = {
        (a, b): diffs(
            lambda f, a=a, b=b: min(w["checkCap"], f["checkWarn"] * a + f["checkMissed"] * b)
        )
        for a in candidates["checkWarnPer"]
        for b in candidates["checkMissedPer"]
    }
    overdue = {
        v: diffs(lambda f, v=v: overdue_points(f["overdueDays"], _apply(w, {"overdueShift": v})))
        for v in candidates["overdueShift"]
    }
    pcn = {v: diffs(lambda f, v=v: v if f["changes"] else 0) for v in candidates["pcnPoints"]}

    def agree(parts: list[list[float]]) -> float:
        total = 0.0
        for d in map(sum, zip(*parts)):
            total += 1.0 if d > 0 else 0.5 if d == 0 else 0.0
        return total

    steps = {key: step for key, step, _ in GRID}
    current = {key: (0 if key == "overdueShift" else w[key]) for key, _, _ in GRID}
    keys = [key for key, _, _ in GRID]
    results = []
    evaluated = 0
    for values in itertools.product(*(candidates[k] for k in keys)):
        combo = dict(zip(keys, values))
        if combo["level3"] <= combo["level2"] or combo["complaintPer"] < combo["repairPer"]:
            continue
        evaluated += 1
        score = (
            agree(
                [
                    base,
                    level[(combo["level3"], combo["level2"])],
                    repair[combo["repairPer"]],
                    complaint[combo["complaintPer"]],
                    check[(combo["checkWarnPer"], combo["checkMissedPer"])],
                    overdue[combo["overdueShift"]],
                    pcn[combo["pcnPoints"]],
                ]
            )
            if n
            else 0.0
        )
        distance = sum(abs(combo[k] - current[k]) / steps[k] for k in keys)
        results.append((score, distance, combo))

    def summary(score: float) -> dict:
        return {"agree": score, "rate": (score / n) if n else None}

    current_score = next(
        (s for s, _, c in results if c == current),
        None,
    )
    if current_score is None:  # 現行權重不符合搜尋的限制條件時，另外算一次
        cur_w = w
        current_score = sum(
            1.0 if d > 0 else 0.5 if d == 0 else 0.0
            for d in (score_item(a, cur_w)[0] - score_item(b, cur_w)[0] for a, b in judgements)
        )
    best_score = max((s for s, _, _ in results), default=0.0)
    tied = [(d, c) for s, d, c in results if s == best_score]
    tied.sort(key=lambda t: t[0])
    best_combo = tied[0][1] if tied else current
    suggested = _apply(w, best_combo)
    labels = {key: label for key, _, label in GRID}
    changes = [
        {"key": k, "label": labels[k], "from": current[k], "to": best_combo[k]}
        for k in keys
        if best_combo[k] != current[k]
    ]
    ranges = [
        {
            "key": k,
            "label": labels[k],
            "current": current[k],
            "min": min(c[k] for _, c in tied) if tied else current[k],
            "max": max(c[k] for _, c in tied) if tied else current[k],
        }
        for k in keys
    ]
    return {
        "judgements": n,
        "minJudgements": MIN_JUDGEMENTS,
        "enough": n >= MIN_JUDGEMENTS,
        "evaluated": evaluated,
        "current": summary(current_score),
        "best": summary(best_score),
        "tied": len(tied),
        "changes": changes,
        "ranges": ranges,
        "suggested": suggested,
    }
