"""v2.38：在系統上新增維修與客訴紀錄（spec §43）。

- 新增的紀錄 origin = "system"，存進目前生效批次。維修跨批次累積，匯入時自然沿用；
  客訴每次整份換新，匯入時把上一批的系統新增客訴複製過來。
- 系統新增的維修和 Excel 的維修一樣推導等級事件：存檔、刪除、決定以 Excel 為主之後
  都以 rederive_batch_events 重算整個批次。
- 之後 Excel 也出現同一筆（同 record_key）時，保留系統那筆，Excel 那列存進 excel_pending，
  由新增者本人或管理者決定以系統（之後不再詢問）或以 Excel 為主。
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from sqlalchemy import DateTime, select
from sqlalchemy.orm import Session

from ..importer.mapping import EIGHT_D_FIELDS
from ..models import DimDetectionMethod, FactComplaint, FactKpov, FactRepair
from . import eight_d_edit
from .auth import can_import
from .site_time import SITE_TZ, is_date_only, moment, site_date, store

SYSTEM = "system"

# 表單上的文字欄位：{欄位: 中文名}
REPAIR_TEXT = {
    "product_model": "機種",
    "work_order": "工單",
    "line": "線別",
    "team": "組別",
    "defect_desc": "不良描述",
    "product_defect_desc": "產品不良描述",
    "defect_cause": "不良原因",
    "countermeasure": "處理對策",
    "technician": "維修人員",
    "remark": "維修備註",
    "defect_code": "不良代碼",
    "product_defect_code": "產品不良代碼",
    "repair_part_location": "維修零件位置",
    "responsibility": "責任分類",
    "emergency_measure": "緊急措施",
    "improvement": "長期措施",
}
REPAIR_METHODS = {
    "small_y_method_after": "小y偵測方式（失效後）",
    "big_y_method_after": "大Y偵測方式（失效後）",
    "small_y_method_improved": "小y偵測方式（改善後）",
    "big_y_method_improved": "大Y偵測方式（改善後）",
}
COMPLAINT_TEXT = {
    "report_no": "8D 編號",
    "customer": "客戶",
    "category": "類別",
    "item": "客訴項目",
    "site": "廠區",
    "plant": "產品廠",
    "emergency_measure": "緊急措施",
    "improvement": "長期措施",
}
DATE_LABELS = {
    "tested_at": "測試時間",
    "complained_at": "客訴日期",
    "emergency_measure_at": "緊急措施日期",
    "improvement_effective_at": "改善生效日期",
    "repaired_at": "修復時間",
}
BASE_LABELS = {
    "serial_no": "序號",
    "month": "月份",
    "station": "站別",
    "kpov_no": "KPOV 編號",
    "equipment_code": "設備ID",
    "seq": "流水號",
    **REPAIR_TEXT,
    **REPAIR_METHODS,
    **COMPLAINT_TEXT,
    **DATE_LABELS,
    "sub_category": "子分類",
    "responsible_dept": "責任單位",
}
FUTURE_SLACK = dt.timedelta(minutes=10)
SERIAL_RE = re.compile(r"^[A-Za-z0-9\-_]{4,40}$")


class RecordInvalid(ValueError):
    def __init__(self, errors: dict[str, str]):
        super().__init__("；".join(errors.values()))
        self.errors = errors


class RecordConflict(ValueError):
    def __init__(self, message: str, existing_id: int):
        super().__init__(message)
        self.existing_id = existing_id


def is_system(record) -> bool:
    return getattr(record, "origin", None) == SYSTEM


def can_manage(user, record, batch) -> bool:
    """系統新增的紀錄：新增者本人或可匯入這個廠的管理者可刪除、可決定。"""
    if can_import(user.role, user.plant, batch.plant or ""):
        return True
    return is_system(record) and record.created_by == user.username


def _text(value: Any) -> str | None:
    if value is None:
        return None
    # NUL：貼上的內容偶爾會帶，看不見，PostgreSQL 不收
    text = str(value).replace("\x00", "").strip()
    return text or None


def _parse_time(value: Any, label: str, field: str, errors: dict, *, required: bool):
    """表單的日期或日期時間。

    日期時間由前端換成帶時區的 ISO（使用者看到的是當地時間），存成 UTC；
    只有日期時和 Excel 匯入的日期欄相同（services/site_time）。
    """
    text = _text(value)
    if text is None:
        if required:
            errors[field] = f"請填{label}"
        return None
    try:
        parsed = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        errors[field] = f"{label}不是有效的日期"
        return None
    # 年份打錯（例：0206、9999）不收；太極端的日期換時區時會超出範圍，存進去後每次讀都失敗
    if not 2000 <= parsed.year <= 2100:
        errors[field] = f"{label}的年份不正確"
        return None
    return store(parsed)


def _kpov(session: Session, batch_id: int, form: dict, errors: dict) -> FactKpov | None:
    kpov_no = _text(form.get("kpovNo"))
    equipment = _text(form.get("equipmentCode"))
    if kpov_no is None:
        errors["kpov"] = "請選擇 KPOV"
        return None
    kpov = session.scalar(
        select(FactKpov).where(
            FactKpov.batch_id == batch_id,
            FactKpov.kpov_no == kpov_no,
            FactKpov.equipment_code.is_(None)
            if equipment is None
            else FactKpov.equipment_code == equipment,
        )
    )
    if kpov is None:
        errors["kpov"] = "這條線的 KPOV 清單裡沒有這個 KPOV × 設備"
    return kpov


def method_scores(session: Session, batch_id: int) -> dict[str, int]:
    return {
        m.method_name: m.score
        for m in session.scalars(
            select(DimDetectionMethod).where(DimDetectionMethod.batch_id == batch_id)
        )
    }


def form_options(session: Session, batch) -> dict:
    """新增表單用：這條線的 KPOV × 設備清單與偵測方式字典。"""
    kpovs = session.scalars(
        select(FactKpov)
        .where(FactKpov.batch_id == batch.id, FactKpov.kpov_no.is_not(None))
        .order_by(FactKpov.station, FactKpov.kpov_no, FactKpov.equipment_code)
    ).all()
    return {
        "kpovs": [
            {
                "kpovNo": k.kpov_no,
                "equipmentCode": k.equipment_code,
                "station": k.station,
                "name": k.kpov_name,
                "processUnit": k.process_unit_zh,
            }
            for k in kpovs
        ],
        "methods": [
            {"name": name, "score": score}
            for name, score in sorted(
                method_scores(session, batch.id).items(), key=lambda kv: (-kv[1], kv[0])
            )
        ],
    }


def _stamp(record, user) -> None:
    record.origin = SYSTEM
    record.created_by = user.username
    record.created_by_name = user.display_name or user.username
    record.created_at = dt.datetime.now(dt.timezone.utc)


def _done_time(eight_d: Any, tested: dt.datetime | None) -> dt.datetime | None:
    """改善生效時間＝改善對策的實際完成日（v2.48，表單不再另外填生效日期）。

    完成日只有日期；和測試同一天時改用測試時間，否則改善會排在失效之前。
    """
    from ..importer.excel import _complaint_dates

    done, all_done = _complaint_dates(_text((eight_d or {}).get("done_text")))
    if done is None or not all_done:
        return None
    if tested is not None and site_date(done) == site_date(tested):
        return tested
    return done


def build_repair(session: Session, batch, form: dict, user) -> FactRepair:
    """驗證表單並建立維修紀錄（尚未重算等級）。"""
    errors: dict[str, str] = {}
    serial = _text(form.get("serialNo"))
    if serial is None:
        errors["serialNo"] = "請填序號"
    elif not SERIAL_RE.match(serial):
        errors["serialNo"] = "序號只能有英數字、- 或 _"
    tested = _parse_time(form.get("testedAt"), "測試時間", "testedAt", errors, required=True)
    if tested is not None and moment(tested) > dt.datetime.now(dt.timezone.utc) + FUTURE_SLACK:
        errors["testedAt"] = "測試時間不能晚於現在"
    kpov = _kpov(session, batch.id, form, errors)
    values: dict[str, Any] = {}
    for field in REPAIR_TEXT:
        values[field] = _text(form.get(_camel(field)))
    scores = method_scores(session, batch.id)
    for field in REPAIR_METHODS:
        method = _text(form.get(_camel(field)))
        if method is not None and method not in scores:
            errors[_camel(field)] = "偵測方式字典裡沒有這個方式"
        values[field] = method
    for field in ("emergency_measure_at", "improvement_effective_at"):
        values[field] = _parse_time(
            form.get(_camel(field)), DATE_LABELS[field], _camel(field), errors, required=False
        )
    repaired = _parse_time(
        form.get("repairedAt"), "修復時間", "repairedAt", errors, required=False
    )
    if repaired is not None:
        if moment(repaired) > dt.datetime.now(dt.timezone.utc) + FUTURE_SLACK:
            errors["repairedAt"] = "修復時間不能晚於現在"
        elif tested is not None and moment(repaired) < moment(tested):
            errors["repairedAt"] = "修復時間不能早於測試時間"
    values["repaired_at"] = repaired
    if errors:
        raise RecordInvalid(errors)
    if (
        values["improvement_effective_at"] is None
        and values["small_y_method_improved"]
        and values["big_y_method_improved"]
    ):
        values["improvement_effective_at"] = _done_time(form.get("eightD"), tested)
    assert kpov is not None and serial is not None and tested is not None
    serial = serial.upper()
    existing = session.scalar(
        select(FactRepair).where(
            FactRepair.batch_id == batch.id,
            FactRepair.serial_no == serial,
            FactRepair.kpov_no == kpov.kpov_no,
            FactRepair.equipment_code.is_(None)
            if kpov.equipment_code is None
            else FactRepair.equipment_code == kpov.equipment_code,
        )
    )
    if existing is not None:
        raise RecordConflict("這筆維修紀錄已經存在，請直接打開它修改 8D", existing.id)
    repair = FactRepair(
        batch_id=batch.id,
        serial_no=serial,
        tested_at=tested,
        month=site_date(tested).strftime("%y%m"),
        station=kpov.station,
        kpov_no=kpov.kpov_no,
        equipment_code=kpov.equipment_code,
        **values,
    )
    _stamp(repair, user)
    return repair


def build_complaint(session: Session, batch, form: dict, user) -> FactComplaint:
    errors: dict[str, str] = {}
    complained = _parse_time(
        form.get("complainedAt"), "客訴日期", "complainedAt", errors, required=True
    )
    if _text(form.get("customer")) is None:
        errors["customer"] = "請填客戶"
    serial = _text(form.get("serialNo"))
    if serial is not None:
        from ..importer.excel import _product_serial

        if _product_serial(serial) is None:
            errors["serialNo"] = "產品序號要是 13 碼英數字（例 IOV25C75081W0）"
        else:
            serial = serial.upper()
    kpov = _kpov(session, batch.id, form, errors)
    values = {field: _text(form.get(_camel(field))) for field in COMPLAINT_TEXT}
    for field in ("emergency_measure_at", "improvement_effective_at"):
        values[field] = _parse_time(
            form.get(_camel(field)), DATE_LABELS[field], _camel(field), errors, required=False
        )
    if errors:
        raise RecordInvalid(errors)
    assert kpov is not None
    complaint = FactComplaint(
        batch_id=batch.id,
        complained_at=complained,
        serial_no=serial,
        kpov_no=kpov.kpov_no,
        equipment_code=kpov.equipment_code,
        product_kpov=kpov.kpov_name,
        **values,
    )
    _stamp(complaint, user)
    if complaint.report_no or complaint.serial_no:
        key = eight_d_edit.record_key("complaint", complaint)
        for other in session.scalars(
            select(FactComplaint).where(
                FactComplaint.batch_id == batch.id, FactComplaint.kpov_no == kpov.kpov_no
            )
        ):
            if eight_d_edit.record_key("complaint", other) == key:
                raise RecordConflict("這筆客訴已經存在，請直接打開它修改 8D", other.id)
    else:
        _reject_double_click(session, complaint)
    return complaint


def _reject_double_click(session: Session, complaint: FactComplaint) -> None:
    """沒有 8D 編號也沒有序號的客訴，內容相同也可以再新增一筆（spec §43）；但是同一人
    在前一筆還沒存完時就送出相同的內容，是連按兩次儲存，不是第二筆。"""
    arrived = session.info.get("arrived")
    if arrived is None:
        return
    same = ("complained_at", "kpov_no", "equipment_code", *COMPLAINT_TEXT)
    for other in session.scalars(
        select(FactComplaint).where(
            FactComplaint.batch_id == complaint.batch_id,
            FactComplaint.origin == SYSTEM,
            FactComplaint.created_by == complaint.created_by,
            FactComplaint.kpov_no == complaint.kpov_no,
        )
    ):
        if (
            other.created_at
            and _utc(other.created_at) >= arrived
            and all(_utc(getattr(other, f)) == _utc(getattr(complaint, f)) for f in same)
        ):
            raise RecordConflict("剛才已經存過內容相同的客訴，不用再存一次", other.id)


def _utc(value: Any) -> Any:
    # SQLite 讀回的時間不帶時區
    if isinstance(value, dt.datetime) and value.tzinfo is None:
        return value.replace(tzinfo=dt.timezone.utc)
    return value


def _camel(field: str) -> str:
    head, *rest = field.split("_")
    return head + "".join(p.title() for p in rest)


# --------------------------------------------------------------------------- Excel 也有同一筆


def jsonable(values: dict[str, Any]) -> dict[str, Any]:
    """Excel 那一列存進 excel_pending（JSON）：日期換成 ISO 字串。"""
    out = {}
    for key, value in values.items():
        if isinstance(value, dt.datetime):
            value = (value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)).isoformat()
        out[key] = value
    return out


def restore(model, values: dict[str, Any]) -> dict[str, Any]:
    """excel_pending 換回欄位值：DateTime 欄位的字串轉回 datetime，不認得的欄位略過。"""
    columns = model.__table__.columns
    out = {}
    for key, value in values.items():
        if key not in columns or key in ("id", "batch_id"):
            continue
        if isinstance(columns[key].type, DateTime) and isinstance(value, str):
            value = dt.datetime.fromisoformat(value)
        out[key] = value
    return out


def _label(kind: str, field: str) -> tuple[str, str]:
    """(欄位, 分區)：8D 欄位去掉維修的 d8_ 前綴、分區為 8d，由前端依 8D 表單的欄位名稱顯示。"""
    p = eight_d_edit.prefix(kind)
    name = field[len(p) :] if p and field.startswith(p) else field
    if (not p or field.startswith(p)) and name in _EIGHT_D_FIELDS:
        return name, "8d"
    return field, "base"


_EIGHT_D_FIELDS = set(EIGHT_D_FIELDS)


def _show(value: Any) -> str | None:
    if value is None or value == "":
        return None
    if isinstance(value, dt.datetime):
        if is_date_only(value):
            return site_date(value).isoformat()
        return moment(value).astimezone(SITE_TZ).strftime("%Y-%m-%d %H:%M")
    if isinstance(value, str):
        try:
            return _show(dt.datetime.fromisoformat(value))
        except ValueError:
            return value
    return str(value)


def pending_diff(kind: str, record) -> list[dict]:
    """待決定時，系統與 Excel 兩邊不同的欄位。"""
    if not record.excel_pending:
        return []
    model = type(record)
    excel = restore(model, record.excel_pending)
    rows = []
    for field, value in excel.items():
        if field in _SKIP_DIFF:
            continue
        mine, theirs = _show(getattr(record, field, None)), _show(value)
        # Excel 的半夜 00:00 只看得到日期，和系統的同一天 00:00 是同一個時間
        if mine != theirs and f"{theirs} 00:00" != mine:
            name, section = _label(kind, field)
            rows.append(
                {
                    "field": name,
                    "section": section,
                    "label": BASE_LABELS.get(name, name),
                    "system": mine,
                    "excel": theirs,
                }
            )
    return rows


_SKIP_DIFF = {
    "eight_d_source",
    "origin",
    "created_by",
    "created_by_name",
    "created_at",
    "excel_pending",
    "prefer",
    "d8_planned_at",
    "d8_done_at",
    "planned_at",
    "done_at",
}


def creation_info(kind: str, record, user, batch) -> dict:
    """明細側欄用：誰新增、能不能刪、待決定的對照。"""
    system = is_system(record)
    return {
        "origin": "system" if system else "excel",
        "createdBy": record.created_by_name if system else None,
        "createdAt": _iso(record.created_at) if system else None,
        "canDelete": system and can_manage(user, record, batch)
        if kind == "complaint"
        else can_manage(user, record, batch),
        "canResolve": bool(record.excel_pending) and can_manage(user, record, batch),
        "prefer": record.prefer,
        "pending": pending_diff(kind, record),
    }


def _iso(value: dt.datetime | None) -> str | None:
    if value is None:
        return None
    return (value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)).isoformat()


def use_excel(kind: str, record) -> None:
    """以 Excel 為主：用 Excel 那一列取代內容，之後就是一般的 Excel 紀錄。"""
    model = type(record)
    values = restore(model, record.excel_pending or {})
    for column in model.__table__.columns:
        name = column.name
        if name in ("id", "batch_id") or name in _META:
            continue
        setattr(record, name, values.get(name))
    p = eight_d_edit.prefix(kind)
    record.eight_d_source = eight_d_edit.excel_source(
        {f: values.get(p + f) for f in EIGHT_D_FIELDS}
    )
    for name in _META:
        setattr(record, name, None)


_META = (
    "eight_d_source",
    "origin",
    "created_by",
    "created_by_name",
    "created_at",
    "excel_pending",
    "prefer",
)

