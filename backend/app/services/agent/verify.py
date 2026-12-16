"""L1 數字核對（REQ-AGT-04，spec §35）。

把回答裡的每個數字和這次執行所有工具回傳值裡的數字比對：找得到就是「已核對」，
找不到就是「找不到來源」。只做機械比對，不判斷說法對不對（那是 L4／L5 的事）。

略過（不算資料值）：
- 日期與時間：2026-11-03、2026/11/03、11/03、11 月 3 日、2026 年、2026-W48、08:30
- 序數：第 1 項、行首的清單編號「1.」「2、」「3)」
- 夾在英數代號裡的數字：PM1、WJ1、K012、y7（代號本身不是數值）
百分比：95.1% 也接受來源為 0.951（比率）的情況，依回答顯示的小數位數四捨五入比對。
"""

from __future__ import annotations

import json
import re

_SKIP_PATTERNS = [
    r"\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}\s*日?",  # 完整日期
    r"\d{4}-W\d{1,2}",  # ISO 週
    r"\d{1,2}\s*月\s*\d{1,2}\s*日",
    r"(?<![\d.])\d{1,2}/\d{1,2}(?![\d/])",  # 11/03
    r"\d{4}\s*年",
    r"\d{1,2}\s*月(?!份?\s*\d)",
    r"\d{1,2}:\d{2}(?::\d{2})?",  # 時間
    r"第\s*\d+",  # 序數
    r"^[\s*#>-]*\d+\s*(?:[.)]\s|[、）])",  # 行首清單編號
]
_SKIP_RE = re.compile("|".join(f"(?:{p})" for p in _SKIP_PATTERNS), re.MULTILINE)
# 前後緊鄰英文字母、底線或連字號的數字視為代號的一部分
_NUM_RE = re.compile(r"(?<![A-Za-z0-9_.\-])(\d+(?:\.\d+)?)(%?)(?![A-Za-z0-9_\-])")
_SRC_NUM_RE = re.compile(r"-?\d+(?:\.\d+)?")


def source_numbers(results: list) -> set[float]:
    """工具回傳值裡所有數字：數值欄位本身，
    以及字串欄位裡出現的數字（例如原因文字「近 30 天維修 3 筆」）。"""
    out: set[float] = set()

    def walk(v):
        if isinstance(v, bool) or v is None:
            return
        if isinstance(v, (int, float)):
            out.add(float(v))
        elif isinstance(v, str):
            out.update(float(m) for m in _SRC_NUM_RE.findall(v))
        elif isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, (list, tuple)):
            for x in v:
                walk(x)

    walk(json.loads(json.dumps(results, default=str)))
    return out


def _matches(value: float, decimals: int, percent: bool, sources: set[float]) -> bool:
    tol = 0.5 * 10 ** (-decimals) + 1e-9
    for s in sources:
        if abs(s - value) <= tol:
            return True
        if percent and abs(s * 100 - value) <= tol:
            return True
    return False


def verify_answer(answer: str, results: list) -> dict:
    sources = source_numbers(results)
    skipped_spans = [m.span() for m in _SKIP_RE.finditer(answer)]

    def in_skipped(start: int, end: int) -> bool:
        return any(s <= start and end <= e for s, e in skipped_spans)

    items = []
    skipped = 0
    for m in _NUM_RE.finditer(answer):
        start, end = m.span()
        if in_skipped(start, end):
            skipped += 1
            continue
        text, pct = m.group(1), m.group(2) == "%"
        decimals = len(text.split(".")[1]) if "." in text else 0
        items.append(
            {
                "text": m.group(0),
                "start": start,
                "end": end,
                "verified": _matches(float(text), decimals, pct, sources),
            }
        )
    ok = sum(1 for i in items if i["verified"])
    return {
        "items": items,
        "checked": len(items),
        "verified": ok,
        "unverified": len(items) - ok,
        "skipped": skipped,
        "rate": round(ok / len(items), 4) if items else None,
    }
