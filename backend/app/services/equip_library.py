"""設備參數等級庫查詢（v2.36，spec §41）。

- 參數等級管理：KPIV 參數 1～5 級；設備台數以「一台設備取它所有參數中最高的一級」計。
- 品控力模組：品控力等級一律以 compute_level(小y, 大Y) 重算，使用者填的等級只用來比對，
  絕不拿來當答案。
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter, defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import EquipKpivItem, EquipLibVersion, EquipQcItem
from .check_monitor import utc
from .level import compute_level
from .zh_fold import fold

GRADES = (1, 2, 3, 4, 5)
LEVELS = (0, 1, 2, 3)
# 比對結果
MATCH, MISMATCH, UNRATED, UNFILLED, UNREADABLE = "match", "mismatch", "unrated", "unfilled", "unreadable"
_FILLED = re.compile(r"^(?:level|lv|l)?([0-3])$")


def active_version(session: Session, kind: str, plant: str) -> EquipLibVersion | None:
    return session.scalar(
        select(EquipLibVersion).where(
            EquipLibVersion.kind == kind,
            EquipLibVersion.plant == plant,
            EquipLibVersion.is_active.is_(True),
        )
    )


def version_out(version: EquipLibVersion | None) -> dict | None:
    if version is None:
        return None
    return {
        "id": version.id,
        "filename": version.filename,
        "rowCount": version.row_count,
        "warnings": version.warnings or [],
        "importedBy": version.imported_by,
        "importedAt": utc(version.imported_at).isoformat(),
    }


def versions(session: Session, kind: str, plant: str, limit: int = 10) -> list[dict]:
    rows = session.scalars(
        select(EquipLibVersion)
        .where(EquipLibVersion.kind == kind, EquipLibVersion.plant == plant)
        .order_by(EquipLibVersion.imported_at.desc(), EquipLibVersion.id.desc())
        .limit(limit)
    )
    return [{**version_out(v), "isActive": v.is_active} for v in rows]


def _options(values: list[str | None], group: bool = False) -> list[dict]:
    """下拉選項附筆數。group=True 時不分大小寫與簡繁合併（例：COATING／Coating、测试／測試），
    顯示最常用的寫法；value 為合併後的鍵。"""
    counts: Counter[str] = Counter()
    variants: dict[str, Counter[str]] = defaultdict(Counter)
    for v in values:
        if not v:
            continue
        key = fold(v) if group else v
        counts[key] += 1
        variants[key][v] += 1
    labels = {key: c.most_common(1)[0][0] for key, c in variants.items()}
    return [
        {"value": key, "label": labels[key], "count": counts[key]}
        for key in sorted(counts, key=lambda k: labels[k])
    ]


def _device_key(item: EquipKpivItem) -> str:
    # 沒有設備編號的列以「線別＋設備名稱」當一台
    if item.device_no:
        return item.device_no.upper()
    return f"{item.product_factory}|{item.line}|{item.device_name or item.station}"


def kpiv_view(
    session: Session,
    plant: str,
    product_factory: str | None = None,
    spu: str | None = None,
    line: str | None = None,
    grade: int | None = None,
) -> dict:
    version = active_version(session, "kpiv", plant)
    if version is None:
        return {"version": None, "options": None, "stats": None, "rows": []}
    items = list(
        session.scalars(
            select(EquipKpivItem)
            .where(EquipKpivItem.version_id == version.id)
            .order_by(EquipKpivItem.row_no)
        )
    )
    # 選了產品廠，SPU 與線別的選項只列該產品廠的
    by_factory = [i for i in items if not product_factory or i.product_factory == product_factory]
    options = {
        "productFactories": _options([i.product_factory for i in items]),
        "spus": _options([i.spu for i in by_factory], group=True),
        "lines": _options([i.line for i in by_factory]),
    }
    scoped = [
        i
        for i in by_factory
        if (not spu or fold(i.spu or "") == spu) and (not line or i.line == line)
    ]

    # 統計不套用等級篩選，卡片才看得到各級台數
    device_grades: dict[str, list[int]] = defaultdict(list)
    device_seen: set[str] = set()
    for i in scoped:
        key = _device_key(i)
        device_seen.add(key)
        if i.grade is not None:
            device_grades[key].append(i.grade)
    device_level = {k: (max(device_grades[k]) if device_grades[k] else None) for k in device_seen}
    per_grade = Counter(lv for lv in device_level.values() if lv is not None)
    stats = {
        "devices": len(device_seen),
        "params": len(scoped),
        "grades": {str(g): per_grade.get(g, 0) for g in GRADES},
        "ungraded": sum(1 for lv in device_level.values() if lv is None),
    }

    shown = [i for i in scoped if grade is None or device_level[_device_key(i)] == grade]
    shown.sort(
        key=lambda i: (
            -(device_level[_device_key(i)] or 0),
            i.product_factory or "",
            i.line or "",
            i.row_no,
        )
    )
    rows = [
        {
            "rowNo": i.row_no,
            "productFactory": i.product_factory,
            "line": i.line,
            "spu": i.spu,
            "station": i.station,
            "deviceName": i.device_name,
            "deviceNo": i.device_no,
            "param": i.param,
            "grade": i.grade,
            "gradeText": i.grade_text,
            "deviceGrade": device_level[_device_key(i)],
            "remark": i.remark,
        }
        for i in shown
    ]
    return {"version": version_out(version), "options": options, "stats": stats, "rows": rows}


def read_filled_level(text: str | None) -> int | None:
    """使用者填的品控力等級「Level 1」「level1」「L1」→ 1；看不懂回 None。只用來比對。"""
    key = re.sub(r"\s+", "", unicodedata.normalize("NFKC", text or "")).lower()
    match = _FILLED.match(key)
    return int(match.group(1)) if match else None


def _judge(item: EquipQcItem) -> tuple[int | None, int | None, str]:
    computed = compute_level(item.small_y, item.big_y)
    filled = read_filled_level(item.filled_level)
    if computed is None:
        result = UNRATED
    elif not item.filled_level:
        result = UNFILLED
    elif filled is None:
        result = UNREADABLE
    else:
        result = MATCH if filled == computed else MISMATCH
    return computed, filled, result


def qc_view(
    session: Session,
    plant: str,
    line: str | None = None,
    unit: str | None = None,
    device: str | None = None,
    level: int | None = None,
    result: str | None = None,
) -> dict:
    version = active_version(session, "qc", plant)
    if version is None:
        return {"version": None, "options": None, "stats": None, "rows": []}
    items = list(
        session.scalars(
            select(EquipQcItem).where(EquipQcItem.version_id == version.id).order_by(EquipQcItem.row_no)
        )
    )
    by_line = [i for i in items if not line or i.line == line]
    options = {
        "lines": _options([i.line for i in items]),
        "units": _options([i.process_unit for i in by_line]),
        "devices": _options([i.device_no for i in by_line]),
    }
    scoped = [
        i
        for i in by_line
        if (not unit or i.process_unit == unit) and (not device or i.device_no == device)
    ]
    judged = [(i, *_judge(i)) for i in scoped]

    # 統計不套用 Level 與比對結果篩選
    levels = Counter(c for _, c, _, _ in judged if c is not None)
    results = Counter(r for _, _, _, r in judged)
    stats = {
        "rows": len(judged),
        "devices": len({i.device_no for i in scoped if i.device_no}),
        "levels": {str(lv): levels.get(lv, 0) for lv in LEVELS},
        "results": {k: results.get(k, 0) for k in (MATCH, MISMATCH, UNRATED, UNFILLED, UNREADABLE)},
    }

    shown = [
        row
        for row in judged
        if (level is None or row[1] == level) and (not result or row[3] == result)
    ]
    # 不一致排最前面，再依 Excel 列序
    order = {MISMATCH: 0, UNREADABLE: 1, UNRATED: 2, UNFILLED: 3, MATCH: 4}
    shown.sort(key=lambda r: (order[r[3]], r[0].row_no))
    rows = [
        {
            "rowNo": i.row_no,
            "line": i.line,
            "deviceNo": i.device_no,
            "model": i.model,
            "modelDesc": i.model_desc,
            "processUnit": i.process_unit,
            "category": i.category,
            "kpov": i.kpov,
            "kpovNo": i.kpov_no,
            "smallY": i.small_y,
            "smallYRaw": i.small_y_raw,
            "bigY": i.big_y,
            "bigYRaw": i.big_y_raw,
            "ccScReason": i.cc_sc_reason,
            "computedLevel": computed,
            "filledLevel": i.filled_level,
            "filledLevelValue": filled,
            "result": res,
        }
        for i, computed, filled, res in shown
    ]
    return {"version": version_out(version), "options": options, "stats": stats, "rows": rows}
