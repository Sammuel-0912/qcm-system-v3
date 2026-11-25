"""點檢頻率文字的解讀（高風險項點檢的「點檢頻率」欄）。

v2.26 起數據庫範本的頻率欄改為下拉選單（spec §31）：每班一次／每 1 小時／每 2 小時／每 4
小時／每日一次。
舊檔案的自由文字仍照原規則解讀：寫小時數（2h、2hr、2小時）＝每 N 小時；含「班」＝每班一次；
「每日／每天」＝每日一次（只算當天第一班，使用者選 A）。
"""

from __future__ import annotations

import re

KIND_HOURS = "hours"
KIND_SHIFT = "shift"
KIND_DAILY = "daily"

# Excel 範本下拉選單的選項（順序即顯示順序）
FREQUENCY_OPTIONS = ("每班一次", "每 1 小時", "每 2 小時", "每 4 小時", "每日一次")

_HOURS = re.compile(r"(\d+(?:\.\d+)?)\s*(h|hr|小時)", re.IGNORECASE)
_DAILY = re.compile(r"每\s*[日天]|[日天]\s*/\s*次|次\s*/\s*[日天]")


def frequency_kind(frequency: str | None) -> tuple[str | None, float | None]:
    """（種類, 小時數）：每 N 小時 -> (hours, N)；每班一次 -> (shift, None)；每日一次 -> (daily,
    None)；讀不懂 -> (None, None)。
    """
    text = frequency or ""
    match = _HOURS.search(text)
    if match:
        return KIND_HOURS, float(match.group(1))
    if "班" in text:
        return KIND_SHIFT, None
    if _DAILY.search(text):
        return KIND_DAILY, None
    return None, None
