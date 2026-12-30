"""v2.37：在系統上新增／修改 8D（維修與客訴共用，spec §42）。

- 修改存在 eight_d_edit（只存與 Excel 不同的欄位），並直接寫進目前生效批次的那一列，
  所以完成率、結案率、逾期圓餅與風險分數的改善逾期都照常計算。
- 每次匯入後由 reapply_all 重新套到新批次：以系統修改為準。等級事件在那之前已推導完，
  所以總覽、象限圖、等級異動不受 8D 修改影響。
- 改善前／改善後品質管控力（Level）不能手填：該側的偵測度有改時以 compute_level 重算。
- v2.38：系統新增的紀錄（origin = system）沒有 Excel 原值，8D 直接寫在紀錄上、
  不存 eight_d_edit，也不能還原；Level 一律由偵測度算出。修改紀錄照樣留。
- v2.57：維修的 x 管控等級、管理解判定、對策有效性判定、改善判定由 eight_d_rules 的
  公式算出，不能手填。v2.64 起 Excel 匯入的維修也一樣（儲存時才算）；客訴仍手填。
- v2.66：維修的短期、長期對策（MEASURES）也由這裡修改，和 8D 用同一份修改與修改紀錄；
  欄位沒有 d8_ 前綴，日期在 JSON 裡存成文字。改善生效日期會影響等級，改了就重算等級事件。
"""

from __future__ import annotations

import datetime as dt
from contextlib import contextmanager
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..importer.mapping import EIGHT_D_FIELDS, EIGHT_D_INT_FIELDS, REPAIR_EIGHT_D_PREFIX
from ..models import EightDEdit, EightDEditLog, FactComplaint, FactRepair, ImportBatch
from . import site_time
from .eight_d_rules import DERIVED, derive
from .level import compute_level

FIELDS: tuple[str, ...] = EIGHT_D_FIELDS
LEVEL_SIDES = {
    "level_before": ("small_y_score_before", "big_y_score_before"),
    "level_after": ("small_y_score_after", "big_y_score_after"),
}
EDITABLE: tuple[str, ...] = tuple(f for f in FIELDS if f not in LEVEL_SIDES)
DATE_FIELDS = ("planned_text", "done_text", "risk_done_text")
QTY_FIELD = "product_qty"
QTY_MAX = 999_999_999
LOG_LIMIT = 20
# 維修的短期對策（緊急措施）與長期對策（改善措施）
MEASURE_DATES = {
    "emergency_measure_at": "短期對策執行日期",
    "improvement_effective_at": "改善生效日期",
}
MEASURES = ("emergency_measure", "emergency_measure_at", "improvement", "improvement_effective_at")


class EightDInvalid(ValueError):
    """表單內容不合格；errors 為 {欄位: 訊息}。"""

    def __init__(self, errors: dict[str, str]):
        super().__init__("；".join(errors.values()))
        self.errors = errors


def prefix(kind: str) -> str:
    return REPAIR_EIGHT_D_PREFIX if kind == "repair" else ""


def record_key(kind: str, record) -> str:
    """換批次後認同一筆紀錄的鍵。

    維修：序號｜KPOV｜設備ID（同匯入合併的 _repair_key）；沒有序號時加測試時間。
    客訴：8D 編號（沒有時用產品序號、再沒有用流水號）｜KPOV。
    """
    if kind == "repair":
        if record.serial_no:
            return f"{record.serial_no}|{record.kpov_no or ''}|{record.equipment_code or ''}"
        tested = site_time.iso(record.tested_at) or ""  # SQLite 讀回不帶時區，統一後前後才相同
        return f"|{record.kpov_no or ''}|{record.equipment_code or ''}|{tested}"
    seq = f"#{record.seq}" if record.seq is not None else ""
    ident = record.report_no or record.serial_no or seq
    if not ident and getattr(record, "origin", None) == "system" and record.created_at:
        # 系統新增、沒有 8D 編號也沒有產品序號：用新增時間認（Excel 列一定有流水號，不會撞到）
        created = record.created_at
        if created.tzinfo:
            created = created.astimezone(dt.timezone.utc)
        ident = "@" + created.strftime("%Y%m%d%H%M%S%f")
    return f"{ident}|{record.kpov_no or ''}"


def _norm(field: str, value: Any) -> Any:
    if value is None:
        return None
    if field in EIGHT_D_INT_FIELDS or field in LEVEL_SIDES or field == QTY_FIELD:
        try:
            return int(value)
        except (TypeError, ValueError):
            return None
    text = str(value).replace("\x00", "").strip()
    return text or None


def fields_of(kind: str) -> tuple[str, ...]:
    return (*FIELDS, *MEASURES) if kind == "repair" else FIELDS


def _day(value: dt.datetime) -> str:
    return site_time.site_date(value).isoformat()


def _measure_values(record) -> dict[str, Any]:
    """短期、長期對策現在的值；只有日期的存成 YYYY-MM-DD，有時分的存 ISO。"""
    out: dict[str, Any] = {}
    for f in MEASURES:
        value = getattr(record, f)
        if f not in MEASURE_DATES:
            out[f] = _norm(f, value)
        elif value is None:
            out[f] = None
        else:
            out[f] = _day(value) if site_time.is_date_only(value) else site_time.iso(value)
    return out


def _to_column(field: str, value: Any) -> Any:
    if field in MEASURE_DATES and value is not None:
        return site_time.store(dt.datetime.fromisoformat(value))
    return value


def measure_source(record) -> dict[str, Any]:
    """在系統上改過對策的維修，Excel 原本的值（欄位型別）；沒改過的是空的。"""
    source = record.eight_d_source or {}
    return {f: _to_column(f, source[f]) for f in MEASURES if f in source}


def current_values(kind: str, record) -> dict[str, Any]:
    p = prefix(kind)
    values = {f: _norm(f, getattr(record, p + f, None)) for f in FIELDS}
    return values | _measure_values(record) if kind == "repair" else values


def source_values(kind: str, record) -> dict[str, Any]:
    """Excel 原值。舊版匯入的紀錄沒有存原值，就以目前的值當原值（還沒被系統改過）。"""
    if record.eight_d_source is None:
        record.eight_d_source = current_values(kind, record)
    if kind == "repair" and MEASURES[0] not in record.eight_d_source:
        # 匯入時只存了 8D 的原值；對策第一次修改前，目前的值就是 Excel 的值
        record.eight_d_source = {**record.eight_d_source, **_measure_values(record)}
    return {f: _norm(f, record.eight_d_source.get(f)) for f in fields_of(kind)}


def excel_source(values: dict[str, Any]) -> dict[str, Any] | None:
    """匯入時存的原值；整段都沒填時存 None。"""
    data = {f: values.get(f) for f in FIELDS}
    return data if any(v not in (None, "") for v in data.values()) else None


def validate(form: dict[str, Any], source: dict[str, Any] | None = None) -> dict[str, Any]:
    """把表單換成 {欄位: 值}；偵測度只收 1～10 的整數，完成時間要是有效日期。

    和 Excel 原值相同的欄位不檢查（例：Excel 的實際完成時間寫「待定」），不擋住其他欄位的儲存。
    """
    source = source or {}
    from ..importer.excel import _DATE_IN_TEXT

    out: dict[str, Any] = {}
    errors: dict[str, str] = {}
    for field in EDITABLE:
        raw = form.get(field)
        if _same_as_source(field, raw, source):
            out[field] = source.get(field)
            continue
        if field in EIGHT_D_INT_FIELDS:
            if raw in (None, ""):
                out[field] = None
                continue
            try:
                number = int(str(raw).strip())
            except ValueError:
                number = None
            if number is None or not 1 <= number <= 10 or str(raw).strip() not in (str(number),):
                errors[field] = "偵測度要是 1～10 的整數"
                continue
            out[field] = number
            continue
        if field == QTY_FIELD:
            digits = str(raw if raw is not None else "").strip()
            if digits and not (digits.isascii() and digits.isdigit() and int(digits) <= QTY_MAX):
                errors[field] = "產品數量要是 0 以上的整數"
                continue
            out[field] = int(digits) if digits else None
            continue
        text = _norm(field, raw)
        if field in DATE_FIELDS and text is not None:
            dates = _DATE_IN_TEXT.findall(text)
            try:
                for y, m, d in dates:
                    dt.date(int(y), int(m), int(d))
            except ValueError:
                dates = []
            if not dates:
                errors[field] = "請填有效的日期（例：2026-12-30）"
                continue
        out[field] = text
    if errors:
        raise EightDInvalid(errors)
    return out


def validate_measures(form: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    """表單有帶的短期、長期對策欄位；日期沒改的保留原本的時分。"""
    from .record_create import _parse_time

    out: dict[str, Any] = {}
    errors: dict[str, str] = {}
    for field in MEASURES:
        if field not in form:
            continue
        text = _norm(field, form[field])
        if field in MEASURE_DATES and text is not None:
            old = current.get(field)
            if old is not None and text == _day(_to_column(field, old)):
                text = old
            else:
                value = _parse_time(text, MEASURE_DATES[field], field, errors, required=False)
                if value is not None:
                    text = _day(value) if site_time.is_date_only(value) else site_time.iso(value)
        out[field] = text
    if errors:
        raise EightDInvalid(errors)
    return out


def _validate_all(kind: str, form: dict, source: dict, current: dict) -> dict[str, Any]:
    values: dict[str, Any] = {}
    errors: dict[str, str] = {}
    checks = [lambda: validate(form, source)]
    if kind == "repair":
        checks.append(lambda: validate_measures(form, current))
    for check in checks:
        try:
            values |= check()
        except EightDInvalid as err:
            errors |= err.errors
    if errors:
        raise EightDInvalid(errors)
    return values


def _same_as_source(field: str, raw: Any, source: dict[str, Any]) -> bool:
    original = source.get(field)
    if original is None:
        return False
    return str(raw).strip() == str(original).strip() if raw is not None else False


def final_values(source: dict[str, Any], edits: dict[str, Any]) -> dict[str, Any]:
    values = {**source, **edits}
    for level_field, (small, big) in LEVEL_SIDES.items():
        if small in edits or big in edits:
            values[level_field] = compute_level(values[small], values[big])
    return values


def _judge(values: dict[str, Any], changed: set[str]) -> None:
    """維修的自動判定；Excel 沒有 Level 但兩個偵測度都有時，先補算 Level。"""
    for level_field, (small, big) in LEVEL_SIDES.items():
        if None not in (values[small], values[big]) and values[level_field] is None:
            values[level_field] = compute_level(values[small], values[big])
    derive(values, changed)


def apply(kind: str, record, edits: dict[str, Any]) -> None:
    """把 Excel 原值加上系統修改寫回這一列（含由完成時間文字推出的日期）。"""
    values = final_values(source_values(kind, record), edits)
    if kind == "repair" and edits:
        _judge(values, set())  # 重新匯入後 Excel 的欄位可能變了，判定跟著重算
    _write(kind, record, values)


def _get_edit(session: Session, dataset: str, kind: str, key: str) -> EightDEdit | None:
    return session.scalar(
        select(EightDEdit).where(
            EightDEdit.dataset == dataset, EightDEdit.kind == kind, EightDEdit.record_key == key
        )
    )


def _shown(field: str, value: Any) -> Any:
    return _day(_to_column(field, value)) if field in MEASURE_DATES and value else value


def _log(session, dataset, kind, key, action, before, after, user) -> None:
    changes = [
        {"field": f, "old": _shown(f, before.get(f)), "new": _shown(f, after.get(f))}
        for f in fields_of(kind)
        if before.get(f) != after.get(f)
    ]
    session.add(
        EightDEditLog(
            dataset=dataset,
            kind=kind,
            record_key=key,
            action=action,
            changes=changes,
            user_name=user,
            created_at=dt.datetime.now(dt.timezone.utc),
        )
    )


def _is_system(record) -> bool:
    return getattr(record, "origin", None) == "system"


def write_system(session, dataset, kind, record, form, user) -> bool:
    """系統新增的紀錄：表單直接寫進紀錄，Level 一律由偵測度算出。由呼叫端 commit。"""
    before = current_values(kind, record)
    values = _validate_all(kind, form, before, before)
    if kind == "repair":
        values = {f: v for f, v in values.items() if f not in DERIVED}
    after = {**before, **values}
    for level_field, (small, big) in LEVEL_SIDES.items():
        after[level_field] = (
            compute_level(after[small], after[big])
            if after[small] is not None or after[big] is not None
            else None
        )
    if kind == "repair":
        derive(after, {f for f, v in values.items() if v != before.get(f)})
    if before == after:
        return False
    _write(kind, record, after)
    _log(session, dataset, kind, record_key(kind, record), "save", before, after, user)
    return True


def _write(kind: str, record, values: dict[str, Any]) -> None:
    from ..importer.excel import _complaint_dates

    p = prefix(kind)
    for field in FIELDS:
        setattr(record, p + field, values[field])
    planned, _ = _complaint_dates(values["planned_text"])
    done, all_done = _complaint_dates(values["done_text"])
    setattr(record, p + "planned_at", planned)
    setattr(record, p + "done_at", done if all_done else None)
    if kind == "repair":
        for field in MEASURES:
            setattr(record, field, _to_column(field, values[field]))


@contextmanager
def _releveling(session: Session, kind: str, record):
    """長期對策的內容或生效日期有變時重算等級事件（在 commit 之前）。"""
    from ..importer.level_events import rederive_and_record, uses_import_time

    if kind != "repair":
        yield
        return

    def used():  # 等級事件用到的兩欄
        return record.improvement, site_time.utc(record.improvement_effective_at)

    before = used()
    fallback = uses_import_time(session, record.batch_id)
    yield
    if used() != before:
        session.flush()
        batch = session.get(ImportBatch, record.batch_id)
        rederive_and_record(session, batch, fallback=fallback)


def save(session: Session, dataset: str, kind: str, record, form: dict, user: str | None) -> bool:
    """儲存整張表單；回傳是否有變動。只把與 Excel 原值不同的欄位存成修改。"""
    if _is_system(record):
        with _releveling(session, kind, record):
            changed = write_system(session, dataset, kind, record, form, user)
        session.commit()
        return changed
    source = source_values(kind, record)
    before = current_values(kind, record)
    values = _validate_all(kind, form, source, before)
    if kind == "repair":
        values = {f: v for f, v in values.items() if f not in DERIVED}
    if kind == "repair":  # 表單沒帶對策欄位時維持原樣
        values = {f: before[f] for f in MEASURES} | values
    edits = {f: v for f, v in values.items() if v != source.get(f)}
    after = final_values(source, edits)
    if kind == "repair":
        after.update({f: before[f] for f in DERIVED})
        _judge(after, {f for f, v in values.items() if v != before.get(f)})
        edits |= {f: after[f] for f in DERIVED if after[f] != source.get(f)}
    if before == after:
        return False
    key = record_key(kind, record)
    edit = _get_edit(session, dataset, kind, key)
    now = dt.datetime.now(dt.timezone.utc)
    if edits:
        if edit is None:
            edit = EightDEdit(dataset=dataset, kind=kind, record_key=key)
            session.add(edit)
        edit.fields = edits
        edit.updated_by = user
        edit.updated_at = now
    elif edit is not None:
        session.delete(edit)
    with _releveling(session, kind, record):
        _write(kind, record, after)
    _log(session, dataset, kind, key, "save", before, after, user)
    session.commit()
    return True


def revert(session: Session, dataset: str, kind: str, record, user: str | None) -> bool:
    """還原成 Excel 的值；沒有修改（或是系統新增的紀錄）時回傳 False。"""
    if _is_system(record):
        return False
    key = record_key(kind, record)
    edit = _get_edit(session, dataset, kind, key)
    if edit is None:
        return False
    before = current_values(kind, record)
    session.delete(edit)
    with _releveling(session, kind, record):
        apply(kind, record, {})
    _log(session, dataset, kind, key, "revert", before, current_values(kind, record), user)
    session.commit()
    return True


def info(session: Session, dataset: str, kind: str, record) -> dict:
    """明細側欄用：哪些欄位是系統修改、誰最後改、最近的修改紀錄。"""
    key = record_key(kind, record)
    edit = None if _is_system(record) else _get_edit(session, dataset, kind, key)
    logs = session.scalars(
        select(EightDEditLog)
        .where(
            EightDEditLog.dataset == dataset,
            EightDEditLog.kind == kind,
            EightDEditLog.record_key == key,
        )
        .order_by(EightDEditLog.created_at.desc(), EightDEditLog.id.desc())
        .limit(LOG_LIMIT)
    ).all()
    edited = sorted(edit.fields) if edit else []
    # 偵測度有改，該側的品質管控力也是系統算出來的
    for level_field, sides in LEVEL_SIDES.items():
        if any(s in edited for s in sides):
            edited.append(level_field)

    def iso(value: dt.datetime | None) -> str | None:
        if value is None:
            return None
        return (value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)).isoformat()

    last = logs[0] if logs and _is_system(record) else None
    return {
        "edited": edited,
        "editedBy": edit.updated_by if edit else (last.user_name if last else None),
        "editedAt": iso(edit.updated_at) if edit else (iso(last.created_at) if last else None),
        "system": _is_system(record),
        "log": [
            {
                "action": log.action,
                "user": log.user_name,
                "at": iso(log.created_at),
                "changes": log.changes,
            }
            for log in logs
        ],
    }


def reapply_all(session: Session, batch, report) -> None:
    """匯入後把這個資料集的系統修改套到新批次；對不到紀錄的保留並提出警告。"""
    edits = session.scalars(select(EightDEdit).where(EightDEdit.dataset == batch.dataset)).all()
    if not edits:
        return
    models = {"repair": FactRepair, "complaint": FactComplaint}
    records: dict[tuple[str, str], Any] = {}
    for kind, model in models.items():
        if not any(e.kind == kind for e in edits):
            continue
        for record in session.scalars(select(model).where(model.batch_id == batch.id)):
            records[(kind, record_key(kind, record))] = record
    from ..importer.level_events import rederive_batch_events, uses_import_time

    fallback = uses_import_time(session, batch.id)
    applied = 0
    for edit in edits:
        record = records.get((edit.kind, edit.record_key))
        if record is not None and _is_system(record):
            continue  # 系統新增的紀錄 8D 直接寫在紀錄上，舊的修改不套
        if record is None:
            label = "維修" if edit.kind == "repair" else "客訴"
            report.warnings.append(
                f"系統上修改過 8D 的{label}紀錄（{edit.record_key.strip('|')}）"
                "在這次資料中找不到，"
                "修改先保留，紀錄回來時會再套用"
            )
            continue
        apply(edit.kind, record, edit.fields)
        applied += 1
    report.row_counts["eightDEdits"] = applied
    session.flush()
    if any({"improvement", "improvement_effective_at"} & set(e.fields) for e in edits):
        # 等級事件是用 Excel 的改善時間推導的，改用系統上改過的重算一次
        fresh = type(report)()
        report.row_counts["levelEvents"] = rederive_batch_events(
            session, batch, fresh, fallback=fallback
        )
        report.level_events = fresh.level_events
