"""8D 的判定公式（v2.57，spec §62）：照「客訴事件品質風險分析改善表」01020-0022-02-B，
用在所有維修紀錄（v2.64 起含 Excel 匯入的）；客訴仍手填。

x 管控等級 → 管理解判定 → 對策項目有效性判定，以及改善判定。
前端 EightDForm.tsx 有同一份，改一邊要改兩邊。
算不出來時回 None；Level 0～2 的判定與 x 無關，不必等 x 填齊。品質管控力（Level）在 services/level.py。
"""

from __future__ import annotations

from typing import Any

# (防呆防錯, 監控方式) -> x 管控等級
X_LEVELS = {
    ("V", "智能"): "A",
    ("V", "人工"): "B",
    ("V", "無"): "C",
    ("X", "智能"): "D",
    ("X", "人工"): "E",
    ("X", "無"): "F",
}
MGMT_OPTIONAL_X = ("E", "F")  # 改善前 Level 3 且 x 為這些等級：管理解選填（要有技術解）
IMPROVE_NG_X = ("C", "E", "F")  # 改善後 Level 3 且 x 為這些等級：改善判定 NG
TECH_FIELDS = (
    "tech_ccsc_interception",
    "tech_kpov_design_elimination",
    "tech_kpov_interception",
    "tech_kpiv_foolproof",
    "tech_kpiv_smart",
)


def _side_inputs(side: str) -> tuple[str, ...]:
    return tuple(
        f"{name}_{side}"
        for name in ("small_y_score", "big_y_score", "kpiv_foolproof", "kpiv_monitor")
    )


# 自動判定的欄位 -> 會影響它的填寫欄位；依計算順序排列
DERIVED: dict[str, tuple[str, ...]] = {
    "kpiv_level_before": ("kpiv_foolproof_before", "kpiv_monitor_before"),
    "kpiv_level_after": ("kpiv_foolproof_after", "kpiv_monitor_after"),
    "mgmt_verdict": _side_inputs("before"),
    "effectiveness": (*_side_inputs("before"), "mgmt_measure", *TECH_FIELDS),
    "verdict": _side_inputs("after"),
}


def _text(value: Any) -> str:
    return str(value).strip() if value is not None else ""


def x_level(foolproof: Any, monitor: Any) -> str | None:
    return X_LEVELS.get((_text(foolproof).upper(), _text(monitor)))


def _known_x(value: Any) -> str | None:
    text = _text(value).upper()
    return text if text in X_LEVELS.values() else None


def mgmt_verdict(level: int | None, x: Any) -> str | None:
    grade = _known_x(x)
    if level is None or (level == 3 and grade is None):
        return None
    return "選填" if level == 3 and grade in MGMT_OPTIONAL_X else "必填"


def effectiveness(mgmt: Any, measure: Any, tech: list[Any]) -> str | None:
    kind = _text(mgmt)
    if kind == "選填":
        return "OK" if any(_text(t) for t in tech) else "NG"
    if kind == "必填":
        return "OK" if _text(measure) else "NG"
    return None


def improve_verdict(level: int | None, x: Any) -> str | None:
    grade = _known_x(x)
    if level is None or (level == 3 and grade is None):
        return None
    return "NG" if level == 3 and grade in IMPROVE_NG_X else "OK"


def derive(values: dict[str, Any], changed: set[str]) -> None:
    """重算全部判定，直接寫回 values；Level 要先算好。

    算不出來時，相關欄位沒改（不在 changed）就保留原值，有改就清空；
    Excel 的公式錯誤（#NAME? 等）不保留。
    """
    for field, inputs in DERIVED.items():
        original = values.get(field)
        if field.startswith("kpiv_level_"):
            values[field] = x_level(*(values.get(f) for f in inputs))
        elif field == "mgmt_verdict":
            values[field] = mgmt_verdict(
                values.get("level_before"), values.get("kpiv_level_before")
            )
        elif field == "effectiveness":
            values[field] = effectiveness(
                values.get("mgmt_verdict"),
                values.get("mgmt_measure"),
                [values.get(f) for f in TECH_FIELDS],
            )
        else:
            values[field] = improve_verdict(
                values.get("level_after"), values.get("kpiv_level_after")
            )
        keep = not changed.intersection(inputs) and not _text(original).startswith("#")
        if values[field] is None and keep:
            values[field] = original
