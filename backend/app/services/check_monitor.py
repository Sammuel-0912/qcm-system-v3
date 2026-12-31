"""Level 3 高風險項點檢監控 — 點檢項目（fact_check_item）× 點檢紀錄。

點檢紀錄有兩個來源，一律視為同一種點檢：
  - ar_inspection：AR 掃 marker 後逐項按正常／異常
  - check_photo_inspection：免掃碼，拍照上傳即算點檢

點檢項目每次匯入都重建，AR 點檢紀錄則持續累積，兩者以
(設備代碼, KPOV 編號, 點檢內容) 自然鍵對應，不建外鍵（理由同 ArDevice.equipment_code）。
"""

from __future__ import annotations

import datetime as dt

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import SITE_UTC_OFFSET_HOURS
from ..models import (
    ArInspection,
    CheckPhotoInspection,
    DatasetCheckItem,
    FactCheckItem,
    ImportBatch,
)
from .frequency import KIND_DAILY, KIND_SHIFT, frequency_kind
from .site_settings import SiteSettings, default_settings, picked_models, split_models

STATUS_OK = "ok"  # 最近一次正常，且未超過點檢間隔
STATUS_WARN = "warn"  # 最近一次點檢結果異常
STATUS_OVERDUE = "overdue"  # 最近一次正常，但已超過點檢間隔
STATUS_NEVER = "never"  # 從未點檢


# 班內時段狀態
SLOT_OK = "ok"  # 該時段有點檢且結果正常
SLOT_WARN = "warn"  # 該時段有點檢但結果異常（算完成，標紅）
SLOT_MISSED = "missed"  # 時段已過卻沒點檢
SLOT_CURRENT = "current"  # 進行中的時段，尚未點檢
SLOT_UPCOMING = "upcoming"  # 尚未到的時段


SITE_TZ = dt.timezone(dt.timedelta(hours=SITE_UTC_OFFSET_HOURS))


def shift_bounds(day: dt.date, shift) -> tuple[dt.datetime, dt.datetime]:
    """某個廠區日期開班的那一班的起訖（廠區時間）。"""
    start = dt.datetime.combine(
        day, dt.time(shift.start_minute // 60, shift.start_minute % 60), tzinfo=SITE_TZ
    )
    return start, start + dt.timedelta(hours=shift.hours)


def current_shift(now: dt.datetime, settings: SiteSettings | None = None) -> dict:
    """依廠區當地時間找出「目前或剛結束」的班別。

    兩班之間的空檔（例：18–20、06–08）顯示剛結束的那一班，讓交接時還看得到結果。
    班別依產線設定（v2.25）：每一天用當天生效的那一版班別。回傳的 start / end 為 UTC。
    """
    settings = settings or default_settings()
    local_now = utc(now).astimezone(SITE_TZ)
    best = None
    for day_offset in (-1, 0):
        day = local_now.date() + dt.timedelta(days=day_offset)
        for shift in settings.shifts_on(day):
            start, end = shift_bounds(day, shift)
            if start <= local_now and (best is None or start > best[0]):
                best = (start, end, shift)
    start, end, shift = best  # type: ignore[misc]
    day = start.date()
    return {
        "name": shift.name,
        # 當天第一班（每日一次的點檢只算這一班，v2.26）
        "first": shift == settings.shifts_on(day)[0],
        "names": [s.name for s in settings.shifts_on(day)],
        "exportName": shift.export_name,
        "hours": shift.hours,
        "start": start.astimezone(dt.timezone.utc),
        "end": end.astimezone(dt.timezone.utc),
        "label": f"{shift.name} {start:%H:%M}–{end:%H:%M}",
        "ended": local_now >= end,
    }


def shift_of(at: dt.datetime, settings: SiteSettings | None = None) -> dict:
    """某筆點檢屬於哪一班：與 current_shift 同一套規則，空檔歸入剛結束的班。

    date 為開班當天的廠區日期——夜班跨午夜時（例：10/16 02:00）記為前一天（10/15）夜班。
    name 為匯出報表用的班別名稱（例：日班匯出為「白班」，可在產線設定改）。
    """
    shift = current_shift(at, settings)
    return {"name": shift["exportName"], "date": shift["start"].astimezone(SITE_TZ).date()}


def item_interval(item: FactCheckItem, shift: dict | None = None) -> dt.timedelta:
    """點檢間隔。每班一次（「開線/班」）、
    每日一次在該班＝該班的時數，只畫 1 格（v2.25／v2.26）。
    """
    kind, _ = frequency_kind(getattr(item, "frequency", None))
    if shift is not None and kind in (KIND_SHIFT, KIND_DAILY):
        return dt.timedelta(hours=float(shift["hours"]))
    return dt.timedelta(hours=float(item.interval_hours or 2))


def due_this_shift(item: FactCheckItem, shift: dict) -> bool:
    """這一班要不要點：每日一次只算當天第一個適用的班，其他班不檢查（使用者選 A，v2.26）；
    其餘頻率在適用的班別每班都要。
    """
    kind, _ = frequency_kind(getattr(item, "frequency", None))
    names = _applicable_shifts(item, shift)
    if names is None:
        return kind != KIND_DAILY or bool(shift.get("first"))
    return shift["name"] == names[0] if kind == KIND_DAILY else shift["name"] in names


def _applicable_shifts(item, shift: dict) -> list[str] | None:
    """當天有哪幾班要點；None＝全部。班別改過名、當天一個都對不到時當成全部，不讓項目默默消失。"""
    wanted = getattr(item, "shifts", None) or []
    return [n for n in shift.get("names", []) if n in wanted] or None


def made_this_shift(item, models: set[str]) -> bool:
    """有限定機種的項目，該班點檢過其中一個機種才算要點；整班沒選過的機種視為沒生產。"""
    wanted = getattr(item, "models", None)
    return not wanted or bool(models & set(wanted))


def _skip_reason(item, shift: dict, models: set[str]) -> str | None:
    if not due_this_shift(item, shift):
        names = _applicable_shifts(item, shift)
        if frequency_kind(getattr(item, "frequency", None))[0] == KIND_DAILY:
            return f"每日一次，只在{names[0] if names else '第一班'}點檢"
        return f"只在{'、'.join(names or [])}點檢"
    if not made_this_shift(item, models):
        return f"本班還沒有機種 {'、'.join(item.models)} 的點檢"
    return None


def _off_at(item, end: dt.datetime) -> bool:
    """這個時段結束時，項目還沒新增或已停用。"""
    return any(
        (start is None or dt.datetime.fromisoformat(start) < end)
        and (stop is None or end <= dt.datetime.fromisoformat(stop))
        for start, stop in getattr(item, "off_periods", None) or []
    )


Record = ArInspection | CheckPhotoInspection


def _slots(
    records: list[Record], shift: dict, interval: dt.timedelta, now: dt.datetime, item=None
) -> list[dict]:
    """把班別切成數個點檢時段，每段取該段內最後一次點檢的結果。

    同一時段點檢多次只算一格，避免短時間內連按灌高完成度。
    item 還沒新增或停用期間的時段不列（有點檢的仍列）。
    """
    count = max(1, round((shift["end"] - shift["start"]) / interval))
    slots = []
    for i in range(count):
        start = shift["start"] + interval * i
        end = start + interval
        # records 已依時間新到舊排序，第一筆落在區間內的就是最後一次
        hit = next((r for r in records if start <= utc(r.inspected_at) < end), None)
        if hit is None and _off_at(item, end):
            continue
        if hit is not None:
            state = SLOT_WARN if hit.status == "warn" else SLOT_OK
        elif end <= now:
            state = SLOT_MISSED
        elif start <= now:
            state = SLOT_CURRENT
        else:
            state = SLOT_UPCOMING
        slots.append(
            {
                "start": start.isoformat(),
                "end": end.isoformat(),
                "state": state,
                "inspectedAt": utc(hit.inspected_at).isoformat() if hit else None,
                "photoUrl": getattr(hit, "photo_url", None) if hit else None,
            }
        )
    return slots


def utc(value: dt.datetime) -> dt.datetime:
    # SQLite 讀回的 datetime 不帶時區
    return (
        value.replace(tzinfo=dt.timezone.utc)
        if value.tzinfo is None
        else value.astimezone(dt.timezone.utc)
    )


def item_key(equipment_code: str | None, kpov_no: str | None, check_content: str | None) -> tuple:
    return (equipment_code or "", kpov_no or "", (check_content or "").strip())


def key_aliases(items: list) -> dict[tuple, tuple]:
    """點檢紀錄的鍵 -> 目前項目的鍵：點檢內容改過的項目，改之前的紀錄仍算它的。"""
    out = {}
    for i in items:
        key = item_key(i.equipment_code, i.kpov_no, i.check_content)
        out[key] = key
    for i in items:
        for old in getattr(i, "old_keys", None) or []:
            out.setdefault(tuple(old), item_key(i.equipment_code, i.kpov_no, i.check_content))
    return out


def check_items(
    session: Session,
    batch_id: int,
    equipment_codes: set[str] | None = None,
    include_inactive: bool = False,
) -> list[DatasetCheckItem] | list[FactCheckItem]:
    """這條線的點檢項目（Level 3 高風險項目＋設備參數 4、5 級）。

    以系統設定（dataset_check_item）為準；這條線還沒有設定時用批次裡的 Excel 項目。
    include_inactive：統計歷史紀錄時連停用的一起，停用前的紀錄才不會消失。
    """
    dataset = session.scalar(select(ImportBatch.dataset).where(ImportBatch.id == batch_id))
    rows = session.scalars(
        select(DatasetCheckItem)
        .where(DatasetCheckItem.dataset == dataset)
        .order_by(DatasetCheckItem.id)
    ).all()
    if rows:
        return [
            r
            for r in rows
            if (r.active or include_inactive)
            and (equipment_codes is None or r.equipment_code in equipment_codes)
        ]
    query = select(FactCheckItem).where(FactCheckItem.batch_id == batch_id)
    if equipment_codes is not None:
        query = query.where(FactCheckItem.equipment_code.in_(equipment_codes))
    items = session.scalars(query.order_by(FactCheckItem.id)).all()
    # 來源表同一項目可能重複列出（例：K00048 + 同一點檢內容出現兩次），只保留第一筆
    seen: set[tuple] = set()
    unique = []
    for item in items:
        key = item_key(item.equipment_code, item.kpov_no, item.check_content)
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    return unique


def check_history(
    session: Session, items: list, dataset: str | None = None
) -> dict[tuple, list[Record]]:
    """每個點檢項目的紀錄（AR＋拍照），新到舊；鍵為目前項目的 item_key。"""
    aliases = key_aliases(items)
    codes = {key[0] for key in aliases if key[0]}
    history: dict[tuple, list[Record]] = {}
    if codes:
        records: list[Record] = [
            *session.scalars(
                select(ArInspection).where(
                    ArInspection.equipment_code.in_(codes), ArInspection.check_content.is_not(None)
                )
            ),
            *session.scalars(
                select(CheckPhotoInspection).where(
                    CheckPhotoInspection.equipment_code.in_(codes),
                    *([CheckPhotoInspection.dataset == dataset] if dataset is not None else []),
                )
            ),
        ]
        records.sort(key=lambda r: (utc(r.inspected_at), r.id), reverse=True)
        for record in records:
            key = item_key(record.equipment_code, record.kpov_no, record.check_content)
            history.setdefault(aliases.get(key, key), []).append(record)
    return history


def monitor_rows(
    session: Session,
    items: list[FactCheckItem],
    now: dt.datetime | None = None,
    dataset: str | None = None,
    settings: SiteSettings | None = None,
    model: str | None = None,
) -> list[dict]:
    """dataset 給定時只採計該資料集（一條線）的拍照點檢：不同廠可能有相同的設備代碼。
    model：拍照頁選的機種（或「全部」），視為本班正在生產。
    """
    now = utc(now or dt.datetime.now(dt.timezone.utc))
    history = check_history(session, items, dataset)
    shift = current_shift(now, settings)
    models = set(picked_models(dataset, model)) if model else _models_in(session, dataset, shift, now)
    rows = []
    for item in items:
        interval = item_interval(item, shift)
        daily = frequency_kind(getattr(item, "frequency", None))[0] == KIND_DAILY
        # 逾期判斷：每日一次以 24 小時為準，其餘同點檢間隔
        partial = daily or getattr(item, "shifts", None) or getattr(item, "models", None)
        due_after = dt.timedelta(hours=24) if partial else interval
        records = history.get(item_key(item.equipment_code, item.kpov_no, item.check_content), [])
        last = records[0] if records else None
        last_at = utc(last.inspected_at) if last else None
        if last is None:
            status = STATUS_NEVER
        elif last.status == "warn":
            status = STATUS_WARN
        elif now - last_at > due_after:
            status = STATUS_OVERDUE
        else:
            status = STATUS_OK
        skip = _skip_reason(item, shift, models)
        slots = [] if skip else _slots(records, shift, interval, now, item)
        if not slots and not skip:
            skip = "本班結束後才新增"
        done = sum(1 for slot in slots if slot["state"] in (SLOT_OK, SLOT_WARN))
        rows.append(
            {
                "id": item.id,
                "station": item.station,
                "attribute": item.attribute1,
                "equipmentCode": item.equipment_code,
                "kpovNo": item.kpov_no,
                "kpovName": item.kpov_name,
                "kind": "level3" if item.kpov_no else "param",
                "models": getattr(item, "models", None) or [],
                "level": item.level_source,
                "checkContent": item.check_content,
                "kpivControlLevel": item.kpiv_control_level,
                "frequency": item.frequency,
                "intervalHours": interval.total_seconds() / 3600,
                "status": status,
                "lastResult": last.status if last else None,
                "lastInspectedAt": last_at.isoformat() if last_at else None,
                "lastPhotoUrl": getattr(last, "photo_url", None) if last else None,
                "lastNote": getattr(last, "note", None) if last else None,
                "nextDueAt": (last_at + due_after).isoformat() if last_at else None,
                "overdue": bool(last_at and now - last_at > due_after),
                # 每日一次在非第一班：本班不需點檢，沒有時段（前端顯示「本班免點檢」，
                # 不計入平均完成率）
                "dueThisShift": not skip,
                "skipReason": skip,
                "slots": slots,
                "completed": done,
                "progress": round(done / len(slots) * 100) if slots else 100,
                "count24h": sum(
                    1 for r in records if now - utc(r.inspected_at) <= dt.timedelta(hours=24)
                ),
            }
        )
    return rows


def _models_in(
    session: Session, dataset: str | None, shift: dict, now: dt.datetime
) -> set[str]:
    """這條線本班點檢過的機種。"""
    if dataset is None:
        return set()
    rows = session.execute(
        select(CheckPhotoInspection.product_model, CheckPhotoInspection.inspected_at).where(
            CheckPhotoInspection.dataset == dataset,
            CheckPhotoInspection.product_model.is_not(None),
            CheckPhotoInspection.inspected_at >= shift["start"] - dt.timedelta(days=1),
        )
    )
    # 時區邊界在 Python 端判斷（SQLite 存的時間不帶時區）
    return {
        m
        for text, at in rows
        if shift["start"] <= utc(at) <= max(now, shift["end"])
        for m in split_models(text)
    }


def shift_payload(now: dt.datetime | None = None, settings: SiteSettings | None = None) -> dict:
    shift = current_shift(utc(now or dt.datetime.now(dt.timezone.utc)), settings)
    return {**shift, "start": shift["start"].isoformat(), "end": shift["end"].isoformat()}


def summarize_rows(rows: list[dict]) -> dict:
    summary = {STATUS_OK: 0, STATUS_WARN: 0, STATUS_OVERDUE: 0, STATUS_NEVER: 0}
    for row in rows:
        summary[row["status"]] += 1
    summary["total"] = len(rows)
    slots = [slot for row in rows for slot in row["slots"]]
    due_rows = [r for r in rows if r.get("dueThisShift", True)]
    summary["progress"] = (
        round(sum(r["progress"] for r in due_rows) / len(due_rows)) if due_rows else 0
    )
    summary["missedSlots"] = sum(1 for s in slots if s["state"] == SLOT_MISSED)
    summary["warnSlots"] = sum(1 for s in slots if s["state"] == SLOT_WARN)
    return summary
