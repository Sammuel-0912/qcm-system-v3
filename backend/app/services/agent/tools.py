"""AI 風險助理的唯讀工具（REQ-AGT-02／03，spec §35）。

- 每個工具都直接呼叫系統現有的查詢（與網頁上看到的是同一份計算），不另寫一套。
- 範圍固定在這次執行的資料集（一條線），模型不能指定別條線。
- 只讀不寫：不呼叫會存快照、改設定的函式。
- 送給模型的欄位採白名單：客戶名稱、負責人、產品序號一律不帶（REQ-AGT-03）。

模型只能呼叫 TOOLS 裡的名稱；其他名稱或不合規格的參數由 run_tool 拒絕（L2）。
"""

from __future__ import annotations

import datetime as dt
from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...models import RiskSnapshot
from .. import risk as R

# 送給模型的清單筆數上限：控制輸入量（費用）與模型可能看漏的範圍
MAX_LIST = 30


@dataclass
class Param:
    type: str  # integer／string
    description: str
    enum: tuple[str, ...] | None = None
    minimum: int | None = None
    maximum: int | None = None
    default: object = None


@dataclass
class Tool:
    name: str
    description: str
    params: dict[str, Param]
    fn: Callable[[Session, object, dict], dict]

    def json_schema(self) -> dict:
        props = {}
        for key, p in self.params.items():
            prop: dict = {"type": p.type, "description": p.description}
            if p.enum:
                prop["enum"] = list(p.enum)
            if p.minimum is not None:
                prop["minimum"] = p.minimum
            if p.maximum is not None:
                prop["maximum"] = p.maximum
            props[key] = prop
        return {"type": "object", "properties": props}


class ToolRejected(Exception):
    """L2：白名單外的工具或不合規格的參數。訊息會回給模型，也記在執行紀錄。"""


def _pick(row: dict, keys: tuple[str, ...]) -> dict:
    return {k: row.get(k) for k in keys}


# --------------------------------------------------------------------------- 工具本體


def get_risk_priority(session: Session, scope, args: dict) -> dict:
    """本週優先處理清單：與「本週優先處理清單」頁同一份計算（services/risk.py）。"""
    w, _ = R.get_weights(session)
    now = dt.datetime.now(dt.timezone.utc)
    result = R.build_priority(R.collect_items(session, scope.batch.id, scope.dataset, w, now), w)
    limit = args.get("limit", 15)
    return {
        "dataset": scope.dataset,
        "week": R.week_of(now),
        "maxScore": R.max_score(w),
        "tierLabels": R.TIER_LABELS,
        "thresholds": {
            "must": w["tierMust"],
            "priority": w["tierPriority"],
            "watch": w["tierWatch"],
            "mustLimit": w["mustLimit"],
        },
        "counts": result["counts"],
        "items": [
            {
                "kpovNo": r["kpovNo"],
                "kpovName": r["kpovName"],
                "station": r["station"],
                "equipmentCode": r["equipmentCode"],
                "tier": r["tier"],
                "score": r["score"],
                "forced": r["forced"],
                "reasons": r["reasons"],
            }
            for r in result["items"][:limit]
        ],
        "listedTotal": len(result["items"]),
    }


def get_risk_snapshot_diff(session: Session, scope, args: dict) -> dict:
    """最近兩份每週快照的差異：新上榜、離榜、分級改變（快照由清單頁每週第一次打開時存下）。"""
    snaps = session.scalars(
        select(RiskSnapshot)
        .where(RiskSnapshot.dataset == scope.dataset)
        .order_by(RiskSnapshot.week.desc())
        .limit(2)
    ).all()
    if len(snaps) < 2:
        return {
            "available": False,
            "message": "快照不足兩週，無法和上週比較",
            "weeks": [s.week for s in snaps],
        }
    cur, prev = snaps
    rank = {R.TIER_MUST: 0, R.TIER_PRIORITY: 1, R.TIER_WATCH: 2, None: 3}
    old = {r["key"]: r for r in prev.items or []}
    new = {r["key"]: r for r in cur.items or []}
    entered, left, moved = [], [], []
    for key in sorted(set(old) | set(new)):
        o, n = old.get(key), new.get(key)
        ot = o.get("tier") if o else None
        nt = n.get("tier") if n else None
        if ot == nt:
            continue
        r = n or o
        row = {
            "kpovNo": r.get("kpovNo"),
            "station": r.get("station"),
            "equipmentCode": r.get("equipmentCode"),
            "fromTier": ot,
            "toTier": nt,
            "fromScore": o.get("score") if o else None,
            "toScore": n.get("score") if n else None,
        }
        if ot is None:
            entered.append(row)
        elif nt is None:
            left.append(row)
        else:
            row["direction"] = "up" if rank[nt] < rank[ot] else "down"
            moved.append(row)
    return {
        "available": True,
        "currentWeek": cur.week,
        "previousWeek": prev.week,
        "entered": entered[:MAX_LIST],
        "left": left[:MAX_LIST],
        "tierChanged": moved[:MAX_LIST],
        "counts": {"entered": len(entered), "left": len(left), "tierChanged": len(moved)},
    }


_LEVEL_KEYS = (
    "station",
    "kpovNo",
    "kpovName",
    "equipmentCode",
    "transition",
    "effectiveAt",
    "occurredAt",
    "levelChanged",
    "levelOrig",
    "source",
)


def get_level_events(session: Session, scope, args: dict) -> dict:
    """Level 惡化或改善紀錄：與首頁「等級異動」同一份查詢。"""
    from ...api.v1.routes import list_level_changes

    out = list_level_changes(
        station=None,
        line=None,
        attribute=None,
        target=None,
        window=args.get("window", "month"),
        kind=args.get("kind", "escalated"),
        page=1,
        page_size=MAX_LIST,
        scope=scope,
        session=session,
    )
    return {
        "window": out["window"],
        "since": out["since"],
        "kind": out["kind"],
        "counts": out["counts"],
        "total": out["total"],
        "items": [_pick(r, _LEVEL_KEYS) for r in out["items"]],
    }


def _filters(limit: int):
    from ...api.v1.routes import ListFilters

    return ListFilters(
        occurred_from=None,
        occurred_to=None,
        group=[],
        station=[],
        kpov=[],
        improved_from=None,
        improved_to=None,
        due=None,
        page=1,
        page_size=limit,
    )


# 不含 customer（客戶名稱）、owner（負責人）、serialNo（產品序號）
COMPLAINT_KEYS = (
    "complainedAt",
    "category",
    "item",
    "station",
    "kpovNo",
    "kpovName",
    "equipmentCode",
    "levelBefore",
    "levelAfter",
    "due",
    "plannedAt",
    "doneAt",
    "effectiveness",
    "verdict",
    "causeOccur",
    "countermeasure",
    "improvement",
    "improvementAt",
)


def get_complaints(session: Session, scope, args: dict) -> dict:
    """客訴清單（新到舊）：與「客訴案件管理」同一份查詢，去掉客戶、負責人、序號。"""
    from ...api.v1.routes import list_complaints

    out = list_complaints(f=_filters(args.get("limit", 20)), scope=scope, session=session)
    return {
        "total": out["total"],
        "dueStats": out["dueStats"],
        "rate": out["rate"],
        "items": [_pick(r, COMPLAINT_KEYS) for r in out["items"]],
    }


# 不含 serialNo（產品序號）；修護報表本來就沒有人名欄位
REPAIR_KEYS = (
    "testedAt",
    "productModel",
    "line",
    "station",
    "equipmentCode",
    "kpovNo",
    "kpovName",
    "defectDesc",
    "emergencyMeasure",
    "improvement",
    "improvedAt",
    "improvePlanned",
    "levelBefore",
    "levelAfter",
    "due",
)


def get_repairs(session: Session, scope, args: dict) -> dict:
    """製程維修紀錄（新到舊）：與「製程風險管理」同一份查詢，去掉產品序號。"""
    from ...api.v1.routes import list_repairs

    out = list_repairs(f=_filters(args.get("limit", 20)), scope=scope, session=session)
    return {
        "total": out["total"],
        "dueStats": out["dueStats"],
        "rate": out["rate"],
        "items": [_pick(r, REPAIR_KEYS) for r in out["items"]],
    }


def get_check_stats(session: Session, scope, args: dict) -> dict:
    """拍照點檢：各站正常／異常次數，以及近 N 天的異常與漏點檢（與點檢看板同一份計算）。"""
    from ...api.v1.routes import check_inspection_stats, check_inspection_trend

    stations = check_inspection_stats(exclude_off_days=True, scope=scope, session=session)
    trend = check_inspection_trend(
        days=args.get("days", 14), exclude_off_days=True, scope=scope, session=session
    )
    return {
        "stations": stations[:MAX_LIST],
        "recent": {
            "days": trend["days"],
            "since": trend["since"],
            "totals": trend["totals"],
            "topWarnItems": trend["items"][:10],
        },
    }


# --------------------------------------------------------------------------- 白名單

_LIMIT = Param("integer", "最多回傳幾筆", minimum=1, maximum=MAX_LIST)

TOOLS: dict[str, Tool] = {
    t.name: t
    for t in (
        Tool(
            "get_risk_priority",
            "本週優先處理清單：每個上榜 KPOV 的分級（must 本週必處理、priority 本週優先、"
            "watch 觀察）、系統算好的分數、強制上榜原因與計分原因。",
            {"limit": _LIMIT},
            get_risk_priority,
        ),
        Tool(
            "get_risk_snapshot_diff",
            "本週和上週清單快照的差異：新上榜、離榜、分級升降。",
            {},
            get_risk_snapshot_diff,
        ),
        Tool(
            "get_level_events",
            "Level 惡化（escalated）或改善（improved）紀錄。",
            {
                "kind": Param("string", "惡化或改善", enum=("escalated", "improved")),
                "window": Param(
                    "string", "期間：近 7／30／365 天", enum=("week", "month", "year")
                ),
            },
            get_level_events,
        ),
        Tool(
            "get_complaints",
            "客訴清單（新到舊），含期限狀態、改善判定與對策；不含客戶名稱、負責人與序號。",
            {"limit": _LIMIT},
            get_complaints,
        ),
        Tool(
            "get_repairs",
            "製程維修紀錄（新到舊），含不良描述、緊急與長期措施、Level 變化與 8D 期限狀態。",
            {"limit": _LIMIT},
            get_repairs,
        ),
        Tool(
            "get_check_stats",
            "拍照點檢統計：各站正常／異常次數與良率，"
            "近 N 天的異常數、漏點檢數與異常最多的點檢項目。",
            {"days": Param("integer", "近幾天", minimum=1, maximum=90)},
            get_check_stats,
        ),
    )
}


def validate_args(tool: Tool, args: dict | None) -> dict:
    args = dict(args or {})
    unknown = set(args) - set(tool.params)
    if unknown:
        raise ToolRejected(f"{tool.name} 沒有參數 {', '.join(sorted(unknown))}")
    for key, p in tool.params.items():
        if key not in args or args[key] is None:
            args.pop(key, None)
            continue
        value = args[key]
        if p.type == "integer":
            # 模型常把整數送成 3.0
            if isinstance(value, float) and value.is_integer():
                value = int(value)
            if not isinstance(value, int) or isinstance(value, bool):
                raise ToolRejected(f"{tool.name}.{key} 必須是整數")
            if (p.minimum is not None and value < p.minimum) or (
                p.maximum is not None and value > p.maximum
            ):
                raise ToolRejected(f"{tool.name}.{key} 超出範圍 {p.minimum}～{p.maximum}")
        elif p.enum and value not in p.enum:
            raise ToolRejected(f"{tool.name}.{key} 只能是 {'／'.join(p.enum)}")
        args[key] = value
    return args


def run_tool(session: Session, scope, name: str, args: dict | None) -> tuple[dict, dict]:
    """執行白名單內的工具，回傳（實際使用的參數, 結果）。

    不在白名單或參數不合規格就丟 ToolRejected。
    """
    tool = TOOLS.get(name)
    if tool is None:
        raise ToolRejected(f"不允許的工具：{name}")
    clean = validate_args(tool, args)
    return clean, tool.fn(session, scope, clean)
