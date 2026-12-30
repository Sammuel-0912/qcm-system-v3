"""點檢看板的趨勢與分布（spec §18）。

- 每日異常次數：拍照點檢結果為異常的次數，依所屬班別的開班日（夜班跨午夜記為開班當天）。
- v2.25：班別、起算日、不生產的星期改為每條線各自設定（產線設定，services/site_settings.py）；
  班別帶生效日，每一天用當天生效的那一版。
- 每日漏點檢數：各點檢項目在該日各班的點檢時段（與點檢監控相同，見 check_monitor._slots）中，
  時段已結束卻沒有點檢的格數。只從這條線第一筆拍照點檢所在的班開始算，避免系統啟用前的日子全算漏點檢。
  v2.12：另有起算日（CHECK_MISSED_FROM，之前為試運行）；不生產的星期（CHECK_OFF_WEEKDAYS，預設週日）
  與整班沒有任何點檢紀錄的班別（視為沒開線）都不算漏點檢。
- v2.50：漏點檢也依點檢項目分布（missedItems），各項加總等於期間內漏點檢數。
- KPIV 點檢內容分布：期間內各點檢項目的異常次數與佔全部點檢的比例（前端只畫有異常的項目）。
- 最高權限管理者「匯入歷史點檢數量」的資料（spec §19）也算進每日異常次數與分布；
  v2.11 起也算進點檢時段：時段內有匯入的點檢就不算漏點檢（依設備代碼＋點檢內容對回點檢項目，
  對不到的不算）。
  起算點仍是第一筆拍照點檢所在的班，匯入的舊資料不會讓起算點提前。
- v2.15：異常次數、分布與站別卡片也從起算日算（counts_on）；
不生產的星期可由看板勾選是否排除（預設排除），
  排除時異常次數與漏點檢都不算那幾天。
"""

from __future__ import annotations

import datetime as dt
from types import SimpleNamespace

from ..models import CheckCountImport, CheckPhotoInspection, FactCheckItem
from .check_monitor import (
    SITE_TZ,
    SLOT_CURRENT,
    SLOT_MISSED,
    SLOT_UPCOMING,
    _slots,
    current_shift,
    due_this_shift,
    item_interval,
    item_key,
    key_aliases,
    made_this_shift,
    shift_bounds,
    shift_of,
    utc,
)
from .site_settings import SiteSettings, default_settings, split_models


def _shifts_of_day(day: dt.date, settings: SiteSettings) -> list[dict]:
    shifts = []
    for i, shift in enumerate(settings.shifts_on(day)):
        start, end = shift_bounds(day, shift)
        shifts.append(
            {
                "name": shift.name,
                "hours": shift.hours,
                "first": i == 0,
                "names": [s.name for s in settings.shifts_on(day)],
                "start": start.astimezone(dt.timezone.utc),
                "end": end.astimezone(dt.timezone.utc),
            }
        )
    return shifts


def _rule_at(item, shift: dict):
    """這一班適用的頻率／班別／機種：設定改過時，改之前就結束的班用當時的設定。"""
    for old in getattr(item, "old_rules", None) or []:
        if shift["end"] <= dt.datetime.fromisoformat(old["until"]):
            return SimpleNamespace(
                frequency=old["frequency"],
                interval_hours=old["intervalHours"],
                shifts=old["shifts"],
                models=old["models"],
            )
    return item


def counts_on(
    at: dt.datetime, exclude_off_days: bool = True, settings: SiteSettings | None = None
) -> bool:
    """這筆點檢（拍照或匯入）是否算進點檢看板：所屬班的開班日不早於起算日，且（排除時）不是不生產的星期。"""
    settings = settings or default_settings()
    day = shift_of(utc(at), settings)["date"]
    return day >= settings.check_from and not (
        exclude_off_days and day.weekday() in settings.off_weekdays
    )


def check_trend(
    items: list[FactCheckItem],
    records: list[CheckPhotoInspection],
    days: int,
    now: dt.datetime | None = None,
    imported: list[CheckCountImport] = (),
    exclude_off_days: bool = True,
    settings: SiteSettings | None = None,
) -> dict:
    """items：目前的點檢項目；records：這條線的拍照點檢紀錄（任意順序）；imported：這條線匯入的歷史點檢數量。"""
    payload, _ = _trend(items, records, days, now, imported, exclude_off_days, settings)
    return payload


def item_check_counts(
    items: list[FactCheckItem],
    records: list[CheckPhotoInspection],
    days: int,
    now: dt.datetime | None = None,
    imported: list[CheckCountImport] = (),
    settings: SiteSettings | None = None,
) -> dict[tuple, dict[str, int]]:
    """近 days 天各點檢項目的異常次數與漏點檢格數（風險優先分數用，spec §33）。

    鍵為 check_monitor.item_key；算法與點檢看板相同（排除不生產的星期）。
    """
    _, per_item = _trend(items, records, days, now, imported, True, settings)
    return per_item


def _trend(
    items: list[FactCheckItem],
    records: list[CheckPhotoInspection],
    days: int,
    now: dt.datetime | None,
    imported: list[CheckCountImport],
    exclude_off_days: bool,
    settings: SiteSettings | None,
) -> tuple[dict, dict[tuple, dict[str, int]]]:
    settings = settings or default_settings()
    off_weekdays = settings.off_weekdays
    now = utc(now or dt.datetime.now(dt.timezone.utc))
    today = now.astimezone(SITE_TZ).date()
    first_day = today - dt.timedelta(days=days - 1)
    since = _shifts_of_day(first_day, settings)[0]["start"]

    records = sorted(records, key=lambda r: utc(r.inspected_at), reverse=True)
    # 匯入列沒有 KPOV 編號：依設備代碼＋點檢內容對回目前的點檢項目，對不到的另列一項
    aliases = key_aliases(items)
    by_content: dict[tuple, tuple] = {}
    for known, current in aliases.items():
        by_content.setdefault((known[0], known[2]), current)

    def _key(r) -> tuple:
        key = item_key(r.equipment_code, getattr(r, "kpov_no", None), r.check_content)
        if key not in aliases and not key[1]:
            return by_content.get((key[0], key[2]), key)
        return aliases.get(key, key)

    # 點檢時段：拍照點檢＋匯入的點檢（_slots 需要新到舊）
    by_item: dict[tuple, list] = {}
    for r in sorted([*records, *imported], key=lambda r: utc(r.inspected_at), reverse=True):
        by_item.setdefault(_key(r), []).append(r)
    # 漏點檢從第一筆拍照點檢所在的班開始算，且不早於起算日
    tracking_from = (
        current_shift(utc(records[-1].inspected_at), settings)["start"] if records else None
    )
    if tracking_from is not None:
        tracking_from = max(
            tracking_from, _shifts_of_day(settings.check_from, settings)[0]["start"]
        )
    # 有點檢紀錄（拍照或匯入，不限目前點檢項目）的班別；整班都沒有紀錄視為沒開線
    worked_shifts = {
        current_shift(utc(r.inspected_at), settings)["start"] for r in [*records, *imported]
    }

    models_in: dict[dt.datetime, set[str]] = {}  # 各班點檢過的機種
    for r in records:
        if getattr(r, "product_model", None):
            start = current_shift(utc(r.inspected_at), settings)["start"]
            models_in.setdefault(start, set()).update(split_models(r.product_model))

    per_item: dict[tuple, dict[str, int]] = {}
    item_due: dict[tuple, int] = {}  # 各點檢項目已到點檢時間的格數
    series = []
    due = 0  # 已到點檢時間的格數（不含進行中尚未點、未到的時段）
    for offset in range(days):
        day = first_day + dt.timedelta(days=offset)
        missed = expected = day_due = 0
        for shift in _shifts_of_day(day, settings):
            if shift["start"] > now or tracking_from is None or shift["start"] < tracking_from:
                continue
            if (exclude_off_days and day.weekday() in off_weekdays) or shift[
                "start"
            ] not in worked_shifts:
                continue
            for item in items:
                rule = _rule_at(item, shift)
                # 每日一次只算當天第一個適用的班；限定機種的項目只算有點檢那個機種的班
                if not due_this_shift(rule, shift) or not made_this_shift(
                    rule, models_in.get(shift["start"], set())
                ):
                    continue
                interval = item_interval(rule, shift)
                key = item_key(item.equipment_code, item.kpov_no, item.check_content)
                slots = _slots(by_item.get(key, []), shift, interval, now, item)
                expected += len(slots)
                slots_due = sum(
                    1 for s in slots if s["state"] not in (SLOT_CURRENT, SLOT_UPCOMING)
                )
                due += slots_due
                day_due += slots_due
                item_due[key] = item_due.get(key, 0) + slots_due
                item_missed = sum(1 for s in slots if s["state"] == SLOT_MISSED)
                missed += item_missed
                if item_missed:
                    entry = per_item.setdefault(key, {"warn": 0, "missed": 0})
                    entry["missed"] += item_missed
        series.append(
            {
                "date": day.isoformat(),
                "warn": 0,
                "inspected": 0,
                "missed": missed,
                "expected": expected,
                "due": day_due,
            }
        )

    index = {row["date"]: row for row in series}
    in_range = [
        r
        for r in [*records, *imported]
        if since <= utc(r.inspected_at) <= now
        and counts_on(r.inspected_at, exclude_off_days, settings)
    ]
    for r in in_range:
        row = index.get(shift_of(utc(r.inspected_at), settings)["date"].isoformat())
        if row is None:  # 期間第一天 08:00 前的紀錄屬於前一天夜班
            continue
        row["inspected"] += 1
        row["warn"] += r.status == "warn"

    # KPIV 點檢內容分布：以點檢項目為單位
    meta = {item_key(i.equipment_code, i.kpov_no, i.check_content): i for i in items}
    dist: dict[tuple, dict] = {}
    for r in in_range:
        key = _key(r)
        item = meta.get(key)
        entry = dist.setdefault(
            key,
            {
                "station": item.station
                if item
                else (getattr(r, "station", None) or r.equipment_code),
                "equipmentCode": r.equipment_code,
                "kpovNo": item.kpov_no if item else getattr(r, "kpov_no", None),
                "checkContent": item.check_content if item else r.check_content,
                "kpivControlLevel": item.kpiv_control_level if item else None,
                "total": 0,
                "warn": 0,
            },
        )
        entry["total"] += 1
        entry["warn"] += r.status == "warn"
        if r.status == "warn":
            per_item.setdefault(key, {"warn": 0, "missed": 0})["warn"] += 1
    total = len(in_range)
    warn = sum(1 for r in in_range if r.status == "warn")
    imported_ids = {id(r) for r in imported}
    imported_in_range = sum(1 for r in in_range if id(r) in imported_ids)
    payload = {
        "days": days,
        "since": since.isoformat(),
        "countFrom": settings.check_from.isoformat(),
        "excludeOffDays": exclude_off_days,
        "trackingFrom": tracking_from.isoformat() if tracking_from else None,
        "series": series,
        "items": sorted(
            dist.values(), key=lambda e: (-e["warn"], -e["total"], e["station"] or "")
        ),
        "missedItems": sorted(
            (
                {
                    "station": item.station,
                    "equipmentCode": item.equipment_code,
                    "kpovNo": item.kpov_no,
                    "checkContent": item.check_content,
                    "missed": per_item[key]["missed"],
                    "due": item_due[key],
                }
                for key, item in meta.items()
                if per_item.get(key, {}).get("missed")
            ),
            key=lambda e: (-e["missed"], e["station"] or "", e["checkContent"] or ""),
        ),
        "totals": {
            "total": total,
            "ok": total - warn,
            "warn": warn,
            "missed": sum(row["missed"] for row in series),
            "due": due,
            "imported": imported_in_range,
        },
    }
    return payload, per_item
