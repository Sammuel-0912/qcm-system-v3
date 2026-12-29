"""紀錄時間的規則（REQ-REC-09）：資料庫一律存 UTC，Excel 與畫面上的時間是廠區時間。

同一個欄位有時只填日期、有時填到時分，兩種要分得出來：

- 只有日期：存成那一天的 00:00:00 UTC（既有格式，API 直接取前 10 碼就是日期）。
- 有時分：廠區時間換成 UTC。剛好落在 00:00:00 UTC 的（廠區 08:00）多加 1 微秒，否則會和
  「只有日期」一模一樣，08:00 的維修會丟掉時間。畫面與匯出只到分或秒，看不到這 1 微秒。

Excel 分不出「只填日期」和「剛好半夜 00:00」，一律當成只有日期。
比較先後、判斷是否已發生用 moment()；分日、分月用 site_date()；不要直接比資料庫的值。
"""

from __future__ import annotations

import datetime as dt

from ..config import SITE_UTC_OFFSET_HOURS

SITE_TZ = dt.timezone(dt.timedelta(hours=SITE_UTC_OFFSET_HOURS))
_MARK = dt.timedelta(microseconds=1)


def utc(value: dt.datetime | None) -> dt.datetime | None:
    """資料庫的值補上時區（SQLite 讀回不帶時區，一律是 UTC）。"""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=dt.timezone.utc)
    return value.astimezone(dt.timezone.utc)


def iso(value: dt.datetime | None) -> str | None:
    """API 輸出：帶時區的 UTC。"""
    return utc(value).isoformat() if value else None


def is_date_only(value: dt.datetime) -> bool:
    return utc(value).time() == dt.time.min


def store(value: dt.datetime) -> dt.datetime:
    """外部來的時間 → 存進資料庫的值。不帶時區的是廠區時間；00:00 當成只有日期。"""
    if value.tzinfo is None:
        if value.time() == dt.time.min:
            return value.replace(tzinfo=dt.timezone.utc)
        value = value.replace(tzinfo=SITE_TZ)
    value = value.astimezone(dt.timezone.utc)
    return value + _MARK if is_date_only(value) else value


def moment(value: dt.datetime | None) -> dt.datetime | None:
    """比較先後用的實際時刻：只有日期的，從廠區那一天的 00:00 算起。"""
    if value is None:
        return None
    value = utc(value)
    if is_date_only(value):
        return value.replace(tzinfo=SITE_TZ).astimezone(dt.timezone.utc)
    return value


def site_date(value: dt.datetime | None) -> dt.date | None:
    """廠區當地日期。"""
    if value is None:
        return None
    value = utc(value)
    return value.date() if is_date_only(value) else value.astimezone(SITE_TZ).date()
