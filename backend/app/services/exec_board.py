"""管理層看板（v2.39，spec §44）：全公司 → 廠區 → 產品廠 → 線別。

資料來源是各資料集（一條線）的生效批次；每一層的數字都是底下各線的加總，不另外存。

- 等級分布：某一時間點各 KPOV×設備 的等級＝基準等級套上該時間點以前生效的最後一筆等級事件，
  與總覽的「現況」口徑相同；未來才生效的「預計改善」不算。
- 風險佔比＝(Level 2 + Level 3) ÷ 已評等級的 KPOV 數；目標值見 config.EXEC_RISK_TARGET。
- 新增高風險：期間內生效、使 KPOV×設備 從 Level 0／1（或未評）變成 Level 2／3 的等級事件數；
  已改善：從 Level 2／3 降到 Level 0／1 的事件數（以前一個等級比，不看 transition 欄位，
  L2→L3 這類高風險之間的變化不算）。
- 改善率＝已改善 ÷（期初 Level 2+3 ＋ 新增高風險）。
- 8D：期間內預計完成（且不晚於今天）的維修 8D；完成率＝有實際完成的比例，
  逾期＝其中仍未完成且已過預計日的筆數。日期一律用廠區當地日期（services/due）。
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import EXEC_RISK_TARGET
from ..models import FactRepair, ImportBatch
from .auth import PLANTS
from .due import SITE_TZ, site_date, site_today
from .lifecycle import build_states
from .query import active_datasets

PERIODS = (1, 3, 12)
HIGH = 2  # Level 2 以上為高風險
TREND_MONTHS = 12
LEVELS = ("plant", "factory", "line")
LEVEL_LABELS = {"company": "全公司", "plant": "廠區", "factory": "產品廠", "line": "線別"}


def _utc(value: dt.datetime) -> dt.datetime:
    return value.replace(tzinfo=dt.timezone.utc) if value.tzinfo is None else value


def _site_midnight(day: dt.date) -> dt.datetime:
    """廠區當地某日 00:00 的 UTC 時間。"""
    return dt.datetime.combine(day, dt.time(), tzinfo=SITE_TZ).astimezone(dt.timezone.utc)


def _add_months(day: dt.date, months: int) -> dt.date:
    index = day.year * 12 + day.month - 1 + months
    return dt.date(index // 12, index % 12 + 1, 1)


@dataclass
class _Target:
    """一個 KPOV×設備：基準等級與依生效時間排序的（生效時間, 等級, transition）。"""

    baseline: int | None
    events: list[tuple[dt.datetime, int | None, str]]

    def crossings(self):
        """→ (生效時間, 'up'|'down')：跨過高風險門檻（Level 2）的事件。"""
        prev = self.baseline
        for effective, after, _ in self.events:
            was, now = (prev or 0) >= HIGH, (after or 0) >= HIGH
            if now and not was:
                yield effective, "up"
            elif was and not now:
                yield effective, "down"
            prev = after

    def level_at(self, moment: dt.datetime) -> int | None:
        level = self.baseline
        for effective, after, _ in self.events:
            if effective > moment:
                break
            level = after
        return level


@dataclass
class _Line:
    batch: ImportBatch
    targets: list[_Target]
    repairs: list[tuple[dt.date | None, dt.date | None]]  # (預計完成日, 實際完成日)

    @property
    def key(self) -> tuple[str, str, str]:
        return (self.batch.plant or "", self.batch.factory or "", self.batch.line_code or "")


@dataclass
class _Window:
    start: dt.date  # 含
    end: dt.date  # 不含
    now: dt.datetime
    today: dt.date

    @property
    def start_at(self) -> dt.datetime:
        return _site_midnight(self.start)

    @property
    def end_at(self) -> dt.datetime:
        return min(_site_midnight(self.end), self.now)


def load_lines(session: Session) -> list[_Line]:
    lines = []
    for batch in active_datasets(session):
        if not batch.plant:
            continue
        targets = [
            _Target(
                baseline=state.level_baseline,
                events=[
                    (_utc(e.effective_at), e.level_after, e.transition) for e in state.events
                ],
            )
            for state in build_states(session, batch.id)
        ]
        repairs = [
            (site_date(r.d8_planned_at), site_date(r.d8_done_at))
            for r in session.scalars(select(FactRepair).where(FactRepair.batch_id == batch.id))
        ]
        lines.append(_Line(batch=batch, targets=targets, repairs=repairs))
    return lines


@dataclass
class _Acc:
    levels: list[int] = field(default_factory=lambda: [0, 0, 0, 0])
    unrated: int = 0
    start_high: int = 0
    new_high: int = 0
    improved: int = 0
    d8_total: int = 0
    d8_done: int = 0
    d8_overdue: int = 0

    def add_line(self, line: _Line, window: _Window) -> None:
        start_at, end_at = window.start_at, window.end_at
        for target in line.targets:
            level = target.level_at(end_at)
            if level is None:
                self.unrated += 1
            else:
                self.levels[level] += 1
            if (target.level_at(start_at) or 0) >= HIGH:
                self.start_high += 1
            for effective, direction in target.crossings():
                # end_at 不晚於現在，未來才生效的事件自然不算
                if start_at <= effective < end_at:
                    if direction == "up":
                        self.new_high += 1
                    else:
                        self.improved += 1
        for planned, done in line.repairs:
            if planned is None or not (window.start <= planned < window.end):
                continue
            if planned > window.today:
                continue
            self.d8_total += 1
            if done is not None:
                self.d8_done += 1
            elif planned < window.today:
                self.d8_overdue += 1

    def out(self) -> dict:
        rated = sum(self.levels)
        high = self.levels[2] + self.levels[3]
        base = self.start_high + self.new_high
        return {
            "kpovTotal": rated + self.unrated,
            "rated": rated,
            "unrated": self.unrated,
            "levels": list(self.levels),
            "highRisk": high,
            "risk": high / rated if rated else None,
            "startHigh": self.start_high,
            "newHigh": self.new_high,
            "improved": self.improved,
            "improveRate": self.improved / base if base else None,
            "d8Total": self.d8_total,
            "d8Done": self.d8_done,
            "d8Rate": self.d8_done / self.d8_total if self.d8_total else None,
            "d8Overdue": self.d8_overdue,
        }


def _metrics(lines: list[_Line], window: _Window) -> dict:
    acc = _Acc()
    for line in lines:
        acc.add_line(line, window)
    return acc.out()


def parse_path(path: str | None) -> list[str]:
    parts = [p.strip().upper() for p in (path or "").split("/") if p.strip()]
    if len(parts) > len(LEVELS):
        raise ValueError("path 最多三層：廠區/產品廠/線別")
    if parts and parts[0] not in PLANTS:
        raise ValueError(f"廠區只能是 {'、'.join(PLANTS)}")
    return parts


def summary(
    session: Session, path: str | None, period: int, now: dt.datetime | None = None
) -> dict:
    if period not in PERIODS:
        raise ValueError(f"period 只能是 {'、'.join(map(str, PERIODS))}（月／季／年）")
    parts = parse_path(path)
    now = now or dt.datetime.now(dt.timezone.utc)
    today = site_today(now)
    month_start = today.replace(day=1)
    current = _Window(_add_months(month_start, 1 - period), _add_months(month_start, 1), now, today)
    previous = _Window(_add_months(current.start, -period), current.start, now, today)

    all_lines = load_lines(session)
    scoped = [line for line in all_lines if list(line.key[: len(parts)]) == parts]
    if parts and not scoped:
        raise LookupError("找不到這個範圍的資料")
    depth = len(parts)
    level = "company" if depth == 0 else LEVELS[depth - 1]

    children = []
    if depth < len(LEVELS):
        groups: dict[str, list[_Line]] = {}
        for line in scoped:
            groups.setdefault(line.key[depth], []).append(line)
        names = list(PLANTS) if depth == 0 else sorted(groups)
        for name in names:
            members = groups.get(name, [])
            children.append(
                {
                    "key": name,
                    "path": "/".join([*parts, name]),
                    "off": not members,
                    "lineCount": len(members),
                    "current": _metrics(members, current) if members else None,
                    "previous": _metrics(members, previous) if members else None,
                }
            )

    months = [_add_months(month_start, -i) for i in range(TREND_MONTHS - 1, -1, -1)]
    windows = [_Window(m, _add_months(m, 1), now, today) for m in months]

    def trend(lines: list[_Line]) -> list[dict]:
        points = []
        for w in windows:
            m = _metrics(lines, w)
            points.append(
                {
                    "risk": m["risk"],
                    "highRisk": m["highRisk"],
                    "rated": m["rated"],
                    "newHigh": m["newHigh"],
                    "improved": m["improved"],
                }
            )
        return points

    child_trends = {
        c["key"]: trend([line for line in scoped if line.key[depth] == c["key"]])
        for c in children
        if not c["off"]
    }
    return {
        "path": parts,
        "level": level,
        "levelLabel": LEVEL_LABELS[level],
        "childLevel": LEVELS[depth] if depth < len(LEVELS) else None,
        "childLevelLabel": LEVEL_LABELS[LEVELS[depth]] if depth < len(LEVELS) else None,
        "period": period,
        "target": EXEC_RISK_TARGET,
        "asOf": today.isoformat(),
        "range": {"start": current.start.isoformat(), "end": current.end.isoformat()},
        "previousRange": {"start": previous.start.isoformat(), "end": previous.end.isoformat()},
        "lineCount": len(scoped),
        "current": _metrics(scoped, current),
        "previous": _metrics(scoped, previous),
        "children": children,
        "trend": {
            "months": [m.strftime("%Y-%m") for m in months],
            "total": trend(scoped),
            "children": child_trends,
        },
        "dataset": "-".join(parts) if depth == len(LEVELS) else None,
    }


def company_risk(session: Session, now: dt.datetime | None = None) -> float | None:
    """模塊頁卡片用：全公司目前的風險佔比。"""
    now = now or dt.datetime.now(dt.timezone.utc)
    today = site_today(now)
    window = _Window(today.replace(day=1), _add_months(today.replace(day=1), 1), now, today)
    return _metrics(load_lines(session), window)["risk"]
