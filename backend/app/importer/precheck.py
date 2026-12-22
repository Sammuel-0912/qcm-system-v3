"""Excel 填寫檢查（v2.29，spec §34）：匯入前告訴填表的人哪些欄位沒填、哪些功能會因此出不來。

作法：把檔案用正式的匯入程式匯進一個**暫存的空資料庫**（不碰正式資料），
再逐張工作表檢查功能需要的欄位。結果依「功能」與「工作表」兩種角度整理，
每個問題都附上 Excel 列號與怎麼補。
"""

from __future__ import annotations

import datetime as dt
import re
import tempfile
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.utils import get_column_letter
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from .. import models  # noqa: F401  （註冊所有資料表給 create_all）
from ..db import Base
from ..models import FactComplaint, FactKpov
from ..services.auth import DatasetName, parse_dataset_filename
from ..services.level import compute_level
from . import mapping as M
from .excel import (
    ImportError_,
    _find_sheet,
    _provided_sheet,
    _read_table,
    _row_to_dict,
    _to_datetime,
    import_workbook,
    read_kpiv_level,
    same_line,
)

ERROR, WARN, INFO = "error", "warn", "info"

# 功能 → 需要哪些資料。status 依掛在這個功能上的問題決定（見 _feature_status）
FEATURES: list[tuple[str, str, str]] = [
    ("kpov", "四象限與 KPOV 基準 Level", "KPOV-by 站：站別、KPOV 编号、設備ID、小y／大Y偵測度"),
    (
        "history",
        "等級歷程與現況 Level",
        "修護報表的偵測方式要對得到偵測方式字典，維修的 KPOV × 設備要在 KPOV 庫裡",
    ),
    (
        "process_chart",
        "總覽・製程件數與站別風險地圖（維修）",
        "修護報表：測試時間、設備ID、KPOV 编号、偵測方式",
    ),
    (
        "complaint_chart",
        "總覽・客訴筆數與站別風險地圖",
        "客訴報表：序號、日期、設備ID、改善前品質管控力",
    ),
    ("pcn", "PCN／ECN 等級變化", "PCN 紀錄：切入時間、設備ID、KPOV 编号、切入後偵測度"),
    ("check", "點檢監控", "高風險項點檢：KPOV 编号、設備ID、點檢內容、點檢頻率"),
    ("kpiv", "點檢看板・設備參數管理等級", "KPIV 參數管理：線別、站別、設備編號、風險等級"),
    ("alarm", "設備告警", "鎖附／塗覆設備告警：設備代碼、KPOV 编号"),
    ("risk", "本週優先處理清單", "需要 Level 2／3 的 KPOV；近 30 天維修、近 90 天客訴會加分"),
]

MAX_ROWS_SHOWN = 12
MAX_ITEMS = 30
RECENT_REPAIR_DAYS = 30
RECENT_COMPLAINT_DAYS = 90


# --------------------------------------------------------------------------- 小工具


def _rows_text(rows: list[int]) -> str:
    rows = sorted(set(rows))
    if not rows:
        return ""
    shown = "、".join(str(r) for r in rows[:MAX_ROWS_SHOWN])
    more = f" 等 {len(rows)} 列" if len(rows) > MAX_ROWS_SHOWN else " 列"
    return f"第 {shown}{more}"


def _col(idx: dict[str, int], name: str) -> str:
    return get_column_letter(idx[name] + 1) if name in idx else "?"


def _raw(row: tuple, idx: dict[str, int], name: str) -> Any:
    i = idx.get(name)
    if i is None or i >= len(row):
        return None
    value = row[i]
    if isinstance(value, str) and not value.strip():
        return None
    return value


def _aware(value: dt.datetime | None) -> dt.datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)


def _level_text(value: Any) -> str:
    return re.sub(r"\s+", "", M.normalize(value)).lower()


class _Issues(list):
    def add(
        self,
        level: str,
        sheet: str | None,
        title: str,
        *,
        detail: str = "",
        where: str = "",
        fix: str = "",
        features: tuple[str, ...] = (),
        items: list[str] | None = None,
    ) -> None:
        items = items or []
        self.append(
            {
                "id": len(self),
                "level": level,
                "sheet": sheet,
                "title": title,
                "detail": detail,
                "where": where,
                "fix": fix,
                "features": list(features),
                "items": items[:MAX_ITEMS],
                "moreItems": max(0, len(items) - MAX_ITEMS),
            }
        )


@dataclass
class _Kpov:
    """KPOV-by 站的檢查結果，給其他表比對用。"""

    keys: set[tuple[str, str | None]] = field(default_factory=set)
    numbers: set[str] = field(default_factory=set)
    # 同站多台設備而被略過的（KPOV 編號, 設備ID）：其他表對不到時說明原因
    dropped: set[tuple[str, str | None]] = field(default_factory=set)


def _unmatched_items(unmatched: dict[tuple, list[int]], kpov: _Kpov) -> tuple[list[str], int]:
    items = []
    dropped = 0
    for (number, code), rows in unmatched.items():
        note = ""
        if (number, code) in kpov.dropped:
            dropped += 1
            note = "（KPOV-by 站有這列，但因同站多台設備被略過）"
        items.append(f"{number} × {code}：{_rows_text(rows)}{note}")
    return items, dropped


def _dropped_note(dropped: int) -> str:
    if not dropped:
        return ""
    return f"其中 {dropped} 組是「KPOV-by 站」同站多台設備只收第一台造成的，修好那一項就對得到"


def _shift_check(rows, idx: dict[str, int], name: str, known: set[str]) -> int | None:
    """欄位裡的值大多不是已知的 KPOV 編號、隔壁欄反而是時，回傳偏移量（資料與表頭錯開）。"""
    col = idx.get(name)
    if col is None or not known:
        return None

    def hits(offset: int) -> tuple[int, int]:
        good = total = 0
        for row in rows:
            i = col + offset
            value = row[i] if 0 <= i < len(row) else None
            if value is None or not str(value).strip():
                continue
            total += 1
            good += str(value).strip() in known
        return good, total

    here, total = hits(0)
    if total == 0 or here * 2 >= total:
        return None
    for offset in (1, -1, 2, -2):
        good, n = hits(offset)
        if n and good * 2 > n:
            return offset
    return None


def _shift_issue(issues: _Issues, sheet, idx, offset: int, features: tuple[str, ...]) -> None:
    letter = _col(idx, "kpov_no")
    actual = get_column_letter(idx["kpov_no"] + 1 + offset)
    issues.add(
        ERROR,
        sheet.title,
        "資料與表頭錯開了一欄",
        detail=(
            f"「KPOV 编号」表頭在 {letter} 欄，但 KPOV 編號實際填在 {actual} 欄"
            f"（資料往{'右' if offset > 0 else '左'}偏 {abs(offset)} 欄），"
            "整張表的欄位都會讀錯（KPOV 编号讀到的是 KPOV 名稱、設備ID 讀到的是編號…）"
        ),
        fix=(
            "對照表頭把資料搬回正確的欄，或在表頭補上缺的那一欄"
            "（常見原因：從 KPOV-by 站複製資料時多帶了一欄，表頭卻沒有）"
        ),
        features=features,
    )


# --------------------------------------------------------------------------- 主流程


def precheck_workbook(path: str, filename: str) -> dict:
    """檢查一份數據庫 Excel，回傳功能檢查表與逐張工作表的問題清單。不寫入正式資料庫。"""
    issues = _Issues()
    now = dt.datetime.now(dt.timezone.utc)

    try:
        dataset: DatasetName | None = parse_dataset_filename(filename)
    except ValueError as exc:
        dataset = None
        issues.add(
            ERROR,
            None,
            "檔名格式不對，系統無法匯入",
            detail=str(exc),
            fix="把檔案改名成「廠-產品廠-線別-數據庫-月日.xlsx」，例：WJ4-MS-AT01-數據庫-1124.xlsx",
        )

    report, kpov_keys_db, complaints, fatal = _dry_run(path, filename, dataset)
    if fatal:
        issues.add(
            ERROR,
            None,
            "匯入會失敗",
            detail=fatal,
            fix="依訊息修正後再檢查一次；匯入失敗時所有功能都不會更新",
            features=tuple(k for k, _, _ in FEATURES),
        )

    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheets = _check_sheets(workbook, issues)
        kpov = _check_kpov(sheets.get("kpov"), issues)
        if kpov_keys_db is not None:
            kpov.keys = kpov_keys_db  # 匯入後的組合（OP 站已依設備對應參考補上設備代碼）
        _check_repairs(sheets.get("repair"), kpov, issues, now)
        for role, kind in (("pcn", "PCN"), ("ecn", "ECN")):
            _check_changes(sheets.get(role), kind, kpov, issues)
        _check_items(sheets.get("check_item"), kpov, issues)
        _check_kpiv_params(sheets.get("kpiv_param"), dataset, issues)
    finally:
        workbook.close()

    if complaints is not None and sheets.get("complaint") is not None:
        _check_complaints(complaints, kpov, issues, now)
    if report is not None:
        _check_report(report, issues)

    return {
        "filename": filename,
        "dataset": dataset.key if dataset else None,
        "checkedAt": now.isoformat(),
        "importable": not fatal and dataset is not None,
        "summary": {
            lvl: sum(1 for i in issues if i["level"] == lvl) for lvl in (ERROR, WARN, INFO)
        },
        "features": _feature_status(issues, report),
        "issues": issues,
        "rowCounts": report.row_counts if report else {},
        "levelEvents": report.as_dict()["levelEventSummary"] if report else None,
        "dictionary": [{"method": m, "score": s} for m, s in M.DETECTION_DICTIONARY],
    }


def _dry_run(path: str, filename: str, dataset: DatasetName | None):
    """用正式匯入程式匯進暫存空資料庫，拿匯入報告與匯入後的資料。"""
    with tempfile.TemporaryDirectory(prefix="qcm-check-") as tmp:
        engine = create_engine(f"sqlite:///{Path(tmp) / 'check.db'}")
        try:
            Base.metadata.create_all(engine)
            with Session(engine) as session:
                try:
                    batch, report = import_workbook(
                        session,
                        path,
                        filename,
                        imported_by="填寫檢查",
                        dataset=dataset or DatasetName("WJ1", "CHECK", "CHECK", ""),
                    )
                except ImportError_ as exc:
                    return None, None, None, str(exc)
                kpov_keys = set(
                    session.execute(
                        select(FactKpov.kpov_no, FactKpov.equipment_code).where(
                            FactKpov.batch_id == batch.id
                        )
                    ).all()
                )
                complaints = [
                    {
                        "seq": c.seq or c.serial_no,
                        "at": c.complained_at,
                        "equipment": c.equipment_code,
                        "kpov": c.kpov_no,
                        "level": c.level_before,
                        "item": c.item,
                    }
                    for c in session.scalars(
                        select(FactComplaint).where(FactComplaint.batch_id == batch.id)
                    )
                ]
                return report, kpov_keys, complaints, None
        finally:
            engine.dispose()


# --------------------------------------------------------------------------- 各工作表

_SHEETS: list[tuple[str, str, str, tuple[str, ...]]] = [
    # (role, 顯示名稱, 缺少時的層級, 影響功能)
    ("kpov", "KPOV-by 站", ERROR, ("kpov", "history", "process_chart", "risk")),
    ("repair", "修護報表", ERROR, ("history", "process_chart", "risk")),
    ("equipment_ref", "設備對應參考", INFO, ()),
    ("complaint", "客訴報表", INFO, ("complaint_chart",)),
    ("pcn", "PCN 紀錄", INFO, ("pcn",)),
    ("ecn", "ECN 紀錄", INFO, ()),
    ("check_item", "高風險項點檢", INFO, ("check",)),
    ("kpiv_param", "KPIV 參數管理", INFO, ("kpiv",)),
]


def _check_sheets(workbook, issues: _Issues) -> dict:
    sheets: dict[str, Any] = {}
    for role, label, level, features in _SHEETS:
        sheet = _provided_sheet(workbook, role)
        sheets[role] = sheet
        if sheet is None:
            exists = _find_sheet(workbook, role) is not None
            if level == ERROR:
                detail = "這張表是必填的"
            elif role == "equipment_ref":
                detail = "首次匯入必須有這張表（或舊版的 Dim_Equipment）；之後匯入會沿用上一批"
            else:
                detail = "首次匯入時這項功能沒有資料；之後匯入會沿用上一批"
            issues.add(
                level,
                label,
                f"「{label}」{'整張是空的' if exists else '找不到這張工作表'}",
                detail=detail,
                fix=f"工作表名稱要以「{M.SHEET_PREFIXES[role][0]}」開頭",
                features=features,
            )
    alarms = [_provided_sheet(workbook, r) for r in ("alarm_screw", "alarm_coat", "alarm")]
    sheets["alarm"] = next((s for s in alarms if s is not None), None)
    if sheets["alarm"] is None:
        issues.add(
            INFO,
            "設備告警",
            "沒有設備告警資料",
            detail="「鎖附設備告警」「塗覆設備告警」都沒有提供",
            features=("alarm",),
        )
    return sheets


def _check_kpov(sheet, issues: _Issues) -> _Kpov:
    kpov = _Kpov()
    if sheet is None:
        return kpov
    try:
        idx, rows, _ = _read_table(
            sheet, M.KPOV_COLUMNS, M.KPOV_REQUIRED, "kpov", duplicates={"station": "station_group"}
        )
    except ImportError_:
        return kpov  # 匯入失敗的訊息已經列出
    name = sheet.title
    no_number: list[int] = []
    no_equipment: list[int] = []
    bad_score: list[int] = []
    mismatch: list[str] = []
    mismatch_rows: list[int] = []
    seen: dict[tuple, list[tuple[int, str | None]]] = defaultdict(list)
    for row_no, row in enumerate(rows, start=rows.start):
        data = _row_to_dict(row, idx)
        if not data.get("station") or not data.get("kpov_name"):
            continue
        attribute1 = data.get("attribute1") or "UNKNOWN"
        number = data.get("kpov_no")
        code = data.get("equipment_code")
        if not number:
            no_number.append(row_no)
        if not code and attribute1 != "OP":
            no_equipment.append(row_no)
        small, big = data.get("small_y_score"), data.get("big_y_score")
        if not all(isinstance(v, int) and 1 <= v <= 10 for v in (small, big)):
            bad_score.append(row_no)
        level = compute_level(small, big)
        source = data.get("level_source")
        if source and level is not None and _level_text(source) != f"level{level}":
            mismatch_rows.append(row_no)
            mismatch.append(
                f"第 {row_no} 列 {data['kpov_name']}（{code or '—'}）：填 {source}，"
                f"依小y {small}／大Y {big} 應為 Level {level}"
            )
        group = seen[(attribute1, data["station"], number or "")]
        group.append((row_no, code))
        if number:
            kpov.numbers.add(number)
            if len(group) == 1:  # 匯入只收每組的第一列
                kpov.keys.add((number, code))

    if no_number:
        issues.add(
            ERROR,
            name,
            "KPOV 编号空白",
            where=_rows_text(no_number),
            detail="沒有編號的 KPOV 對不到維修、客訴、PCN，等級也不會變動",
            fix=f"補上「KPOV 编号」（{_col(idx, 'kpov_no')} 欄）",
            features=("kpov", "history"),
        )
    if no_equipment:
        issues.add(
            ERROR,
            name,
            "CTP 站的設備ID 空白",
            where=_rows_text(no_equipment),
            detail="Level 以「KPOV × 設備」計算，沒有設備ID 就對不到維修與客訴",
            fix=(
                f"補上「設備ID」（{_col(idx, 'equipment_code')} 欄）；"
                "OP 人工站可空白，改由「設備對應參考」對應"
            ),
            features=("kpov", "history", "process_chart"),
        )
    if bad_score:
        issues.add(
            ERROR,
            name,
            "小y／大Y偵測度空白或不是 1–10 的整數",
            where=_rows_text(bad_score),
            detail="偵測度是 Level 的來源，缺了這列不會出現在四象限",
            fix=(
                f"在「小y偵測度」（{_col(idx, 'small_y_score')} 欄）與「大Y偵測度」"
                f"（{_col(idx, 'big_y_score')} 欄）填 1–10 的整數"
            ),
            features=("kpov", "risk"),
        )
    if mismatch:
        issues.add(
            WARN,
            name,
            "品控力等級與偵測度算出的不同",
            where=_rows_text(mismatch_rows),
            detail="系統以偵測度計算 Level（分數 > 5 為該軸偵測弱），品控力等級欄只用來對照",
            fix=(
                f"確認偵測度分數是否正確；「品控力等級」（{_col(idx, 'level_source')} 欄）"
                "可照系統算出的修正。只差在寫法（Level1／level 1）不算不一致"
            ),
            features=("kpov",),
            items=mismatch,
        )
    dup_rows: list[int] = []
    multi_equipment: list[str] = []
    for (_, station, number), hits in seen.items():
        if len(hits) < 2:
            continue
        dup_rows.extend(r for r, _ in hits[1:])
        first_code = hits[0][1]
        for _, code in hits[1:]:
            if code != first_code:
                kpov.dropped.add((number, code))
        codes = list(dict.fromkeys(c for _, c in hits if c))
        if len(codes) > 1:
            multi_equipment.append(
                f"{station}・{number}：{len(codes)} 台（{'、'.join(codes)}），只收 {codes[0]}"
            )
    if multi_equipment:
        issues.add(
            ERROR,
            name,
            "同一站別、同一 KPOV 編號掛在多台設備上，只會收第一台",
            where=_rows_text(dup_rows),
            detail=(
                "系統目前以「屬性1 × 站別 × KPOV 編號」辨識一筆 KPOV，同站其他設備的列會被略過，"
                "這些設備的維修、PCN、點檢就對不到 KPOV"
            ),
            fix=(
                f"在「站別」（{_col(idx, 'station')} 欄，表頭有兩個「站別」，改後面那個）"
                "替每台設備取不同名稱，例：「組合-1」「組合-2」；修護報表、PCN、點檢的站別照著改"
            ),
            features=("kpov", "history", "pcn", "check"),
            items=multi_equipment,
        )
    elif dup_rows:
        issues.add(
            WARN,
            name,
            "重複的 KPOV 列",
            where=_rows_text(dup_rows),
            detail="同一站別、同一 KPOV 編號、同一設備出現兩次以上，只收第一列",
            fix="刪掉重複的列",
            features=("kpov",),
        )
    return kpov


def _repair_table(sheet):
    header_text = "".join(
        M.header_key(c) for row in sheet.iter_rows(max_row=8, values_only=True) for c in row
    )
    legacy = M.header_key(M.REPAIR_V1_MARKER) in header_text
    repair_map = M.REPAIR_COLUMNS if legacy else M.REPAIR_COLUMNS_V2
    return _read_table(sheet, repair_map, M.REPAIR_REQUIRED, "repair")


_METHOD_FIELDS = (
    "small_y_method_after",
    "big_y_method_after",
    "small_y_method_improved",
    "big_y_method_improved",
)


def _check_repairs(sheet, kpov: _Kpov, issues: _Issues, now: dt.datetime) -> dict:
    info: dict[str, Any] = {}
    if sheet is None:
        return info
    name = sheet.title
    try:
        idx, rows, _ = _repair_table(sheet)
    except ImportError_:
        return info
    names = dict(M.DETECTION_DICTIONARY)

    shift = _shift_check(rows, idx, "kpov_no", kpov.numbers)
    if shift:
        _shift_issue(issues, sheet, idx, shift, ("history", "process_chart"))

    used: dict[str, list[int]] = defaultdict(list)
    skipped: list[int] = []
    no_time: list[int] = []
    bad_time: list[tuple[int, Any]] = []
    no_after: list[int] = []
    no_improve_time: list[int] = []
    unmatched: dict[tuple, list[int]] = defaultdict(list)
    tested: list[dt.datetime] = []
    count = 0
    for row_no, row in enumerate(rows, start=rows.start):
        data = _row_to_dict(row, idx)
        if not data.get("equipment_code") and not data.get("kpov_no"):
            continue
        count += 1
        if not data.get("kpov_no") or (not data.get("equipment_code") and not data.get("station")):
            skipped.append(row_no)
            continue
        raw_time = _raw(row, idx, "tested_at")
        if raw_time is None:
            no_time.append(row_no)
        elif data.get("tested_at") is None:
            bad_time.append((row_no, raw_time))
        else:
            tested.append(_aware(data["tested_at"]))
        for method_field in _METHOD_FIELDS:
            if data.get(method_field):
                used[data[method_field].strip()].append(row_no)
        if not data.get("small_y_method_after") or not data.get("big_y_method_after"):
            no_after.append(row_no)
        improved = data.get("small_y_method_improved") or data.get("big_y_method_improved")
        if (
            improved
            and "improvement_effective_at" in idx
            and not data.get("improvement_effective_at")
        ):
            no_improve_time.append(row_no)
        code = data.get("equipment_code")
        if code and (data["kpov_no"], code) not in kpov.keys:
            unmatched[(data["kpov_no"], code)].append(row_no)
    info["count"] = count

    events = ("history", "process_chart", "pcn", "risk")
    missing = {m: r for m, r in used.items() if m not in names}
    for method, rows_used in sorted(missing.items()):
        issues.add(
            ERROR,
            name,
            f"偵測方式「{method}」不在偵測方式字典裡",
            where=_rows_text(rows_used),
            detail=(
                "偵測方式字典是全廠固定的一套（系統內建，見頁面下方），寫法要一字不差"
                "（全形／半形括號、空白都算不同），否則這筆維修不會產生等級事件"
            ),
            fix="改成字典裡的寫法（建議用下拉選單填，避免打錯字）",
            features=events,
        )
    if skipped:
        issues.add(
            ERROR,
            name,
            "維修紀錄缺 KPOV 编号或設備ID",
            where=_rows_text(skipped),
            detail="這些列不會匯入",
            fix=(
                f"補上「KPOV 编号」（{_col(idx, 'kpov_no')} 欄）與"
                f"「設備ID」（{_col(idx, 'equipment_code')} 欄）"
            ),
            features=("history", "process_chart"),
        )
    if unmatched:
        items, dropped = _unmatched_items(unmatched, kpov)
        issues.add(
            ERROR,
            name,
            "維修的 KPOV × 設備在 KPOV 庫找不到",
            where=_rows_text([r for rs in unmatched.values() for r in rs]),
            detail="對不到的組合算不出 Level，也不會算進氣泡圖的件數。" + _dropped_note(dropped),
            fix="修正修護報表的 KPOV 编号／設備ID，或在「KPOV-by 站」補上這個組合",
            features=("history", "process_chart"),
            items=items,
        )
    if no_time or bad_time:
        issues.add(
            WARN,
            name,
            "測試時間空白或格式讀不到",
            where=_rows_text(no_time + [r for r, _ in bad_time]),
            detail="測試時間是製程件數與等級惡化的發生時間，空白的列不會算進總覽的製程件數",
            fix=f"「測試時間」（{_col(idx, 'tested_at')} 欄）填日期時間，例：2026/11/20 14:36",
            features=("process_chart", "history"),
            items=[f"第 {r} 列：「{v}」" for r, v in bad_time],
        )
    if no_after:
        issues.add(
            WARN,
            name,
            "惡化後的小y／大y 偵測方式空白",
            where=_rows_text(no_after),
            detail="系統會試著用 8D 區塊的偵測度換算；換算不出來就不會產生惡化事件",
            fix=(
                f"填「小y偵測方式」（{_col(idx, 'small_y_method_after')} 欄）與「大y偵測方式」"
                f"（{_col(idx, 'big_y_method_after')} 欄），用字典裡的寫法"
            ),
            features=("history", "process_chart"),
        )
    if no_improve_time:
        issues.add(
            WARN,
            name,
            "有填改善後偵測方式，但改善時間空白",
            where=_rows_text(no_improve_time),
            detail="沒有改善時間就不會產生改善事件，現況會停在惡化後的 Level",
            fix=f"填「改善時間」（{_col(idx, 'improvement_effective_at')} 欄）",
            features=("history",),
        )
    if tested:
        latest = max(tested)
        recent = sum(1 for t in tested if t >= now - dt.timedelta(days=RECENT_REPAIR_DAYS))
        if recent == 0:
            issues.add(
                INFO,
                name,
                f"近 {RECENT_REPAIR_DAYS} 天沒有維修紀錄",
                detail=(
                    f"這份檔案最新的維修是 {latest:%Y-%m-%d}，總覽切到「月」時製程件數會是 0；"
                    "本週優先處理清單也不會因維修加分"
                ),
                fix="資料本身沒有錯，不用修改；總覽預設看「年」",
                features=("process_chart",),
            )
    return info


def _check_changes(sheet, kind: str, kpov: _Kpov, issues: _Issues) -> None:
    if sheet is None:
        return
    try:
        idx, rows, _ = _read_table(
            sheet, M.CHANGE_COLUMNS, M.CHANGE_REQUIRED, kind.lower(), paired=M.CHANGE_PAIRED
        )
    except ImportError_:
        return
    name = sheet.title
    features = ("pcn", "history")
    shift = _shift_check(rows, idx, "kpov_no", kpov.numbers)
    if shift:
        _shift_issue(issues, sheet, idx, shift, features)
    no_time: list[int] = []
    bad_time: list[tuple[int, Any]] = []
    no_number: list[int] = []
    no_after: list[int] = []
    unmatched: dict[tuple, list[int]] = defaultdict(list)
    for row_no, row in enumerate(rows, start=rows.start):
        data = _row_to_dict(row, idx)
        raw_time = _raw(row, idx, "effective_at")
        if raw_time is None and not data.get("content"):
            continue
        if raw_time is None:
            no_time.append(row_no)
        elif _to_datetime(raw_time) is None:
            bad_time.append((row_no, raw_time))
        if kind == "PCN":
            if not data.get("kpov_no"):
                no_number.append(row_no)
                continue
            if not data.get("small_y_after") or not data.get("big_y_after"):
                no_after.append(row_no)
        code = data.get("equipment_code")
        if data.get("kpov_no") and code and (data["kpov_no"], code) not in kpov.keys:
            unmatched[(data["kpov_no"], code)].append(row_no)

    if no_time or bad_time:
        issues.add(
            ERROR,
            name,
            "切入時間空白或格式讀不到",
            where=_rows_text(no_time + [r for r, _ in bad_time]),
            detail="沒有切入時間的變更不會改變 Level",
            fix=f"「切入時間」（{_col(idx, 'effective_at')} 欄）填日期，例：2025/12/01",
            features=features,
            items=[f"第 {r} 列：「{v}」" for r, v in bad_time],
        )
    if no_number:
        issues.add(
            WARN,
            name,
            "PCN 沒有 KPOV 编号",
            where=_rows_text(no_number),
            detail="沒有編號的 PCN 不會匯入",
            fix=f"補上「KPOV 编号」（{_col(idx, 'kpov_no')} 欄）",
            features=features,
        )
    if no_after:
        issues.add(
            WARN,
            name,
            "切入後的小y／大y 偵測度空白",
            where=_rows_text(no_after),
            detail="切入後偵測度決定 PCN 之後的 Level，空白就不會改變 Level",
            fix=f"在「{kind} 切入後」下方的小y／大y 偵測方式欄填分數（1–10）或字典裡的偵測方式",
            features=features,
        )
    if unmatched:
        items, dropped = _unmatched_items(unmatched, kpov)
        issues.add(
            WARN,
            name,
            f"{kind} 的 KPOV × 設備在 KPOV 庫找不到",
            where=_rows_text([r for rs in unmatched.values() for r in rs]),
            detail="對不到的變更只會出現在清單，不會改變 Level。" + _dropped_note(dropped),
            fix="修正設備ID／KPOV 编号，或在「KPOV-by 站」補上這個組合",
            features=features,
            items=items,
        )


def _check_items(sheet, kpov: _Kpov, issues: _Issues) -> None:
    if sheet is None:
        return
    try:
        idx, rows, _ = _read_table(
            sheet, M.CHECK_ITEM_COLUMNS, M.CHECK_ITEM_REQUIRED, "check_item"
        )
    except ImportError_:
        return
    features = ("check", "risk")
    shift = _shift_check(rows, idx, "kpov_no", kpov.numbers)
    if shift:
        _shift_issue(issues, sheet, idx, shift, features)
        return  # 欄位都讀錯了，逐列檢查沒有意義
    unmatched: dict[tuple, list[int]] = defaultdict(list)
    no_frequency: list[int] = []
    for row_no, row in enumerate(rows, start=rows.start):
        data = _row_to_dict(row, idx)
        if not data.get("check_content") or not data.get("kpov_no"):
            continue
        if not data.get("frequency"):
            no_frequency.append(row_no)
        code = data.get("equipment_code")
        if code and (data["kpov_no"], code) not in kpov.keys:
            unmatched[(data["kpov_no"], code)].append(row_no)
    if no_frequency:
        issues.add(
            WARN,
            sheet.title,
            "點檢頻率空白",
            where=_rows_text(no_frequency),
            detail="沒有頻率就判斷不了漏檢，暫以預設頻率計算",
            fix=f"「點檢頻率」（{_col(idx, 'frequency')} 欄）用範本的下拉選項",
            features=("check",),
        )
    if unmatched:
        items, dropped = _unmatched_items(unmatched, kpov)
        issues.add(
            WARN,
            sheet.title,
            "點檢項目的 KPOV × 設備在 KPOV 庫找不到",
            where=_rows_text([r for rs in unmatched.values() for r in rs]),
            detail="點檢異常不會連到 KPOV 的 Level 與風險分數。" + _dropped_note(dropped),
            fix="修正設備ID／KPOV 编号，或在「KPOV-by 站」補上這個組合",
            features=features,
            items=items,
        )


def _check_complaints(complaints: list[dict], kpov: _Kpov, issues: _Issues, now) -> None:
    name = "客訴報表"
    features = ("complaint_chart", "risk")
    if not complaints:
        issues.add(
            WARN,
            name,
            "沒有讀到任何客訴",
            detail="系統只讀 A 欄「序號」是數字流水號或 13 碼產品序號的列",
            fix="確認每筆客訴的 A 欄有填序號",
            features=features,
        )
        return

    def label(c):
        return f"序號 {c['seq']}" + (f"（{c['item']}）" if c.get("item") else "")

    checks = [
        (
            [c for c in complaints if not c["at"]],
            ERROR,
            "客訴日期空白或格式讀不到",
            "沒有日期就不會算進任何期間的客訴筆數",
            "「日期」（E 欄）填日期，例：2026/5/10",
        ),
        (
            [c for c in complaints if not c["equipment"]],
            WARN,
            "客訴沒有設備ID",
            "站別風險地圖無法歸到站別",
            "「設備ID」（AY 欄）填設備代碼",
        ),
        (
            [c for c in complaints if c["level"] is None],
            WARN,
            "改善前品質管控力空白",
            "客訴案件管理會看不到這筆客訴改善前的 Level",
            "「品質管控力」（P 欄）填 Level 0–3",
        ),
        (
            [
                c
                for c in complaints
                if c["equipment"] and c["kpov"] and (c["kpov"], c["equipment"]) not in kpov.keys
            ],
            WARN,
            "客訴的 KPOV × 設備在 KPOV 庫找不到",
            "本週優先處理清單不會因這筆客訴加分",
            "修正設備ID（AY 欄）／KPOV編號（AZ 欄），或在「KPOV-by 站」補上這個組合",
        ),
    ]
    for hits, level, title, detail, fix in checks:
        if hits:
            issues.add(
                level,
                name,
                title,
                where="、".join(label(c) for c in hits[:MAX_ROWS_SHOWN]),
                detail=detail,
                fix=fix,
                features=features,
            )
    dated = [_aware(c["at"]) for c in complaints if c["at"]]
    if dated:
        latest = max(dated)
        if latest < now - dt.timedelta(days=30):
            within_90 = latest >= now - dt.timedelta(days=RECENT_COMPLAINT_DAYS)
            issues.add(
                INFO,
                name,
                "近 30 天沒有客訴",
                detail=(
                    f"最新一筆客訴是 {latest:%Y-%m-%d}，總覽切到「月」時客訴筆數會是 0"
                    + ("" if within_90 else "；超過 90 天，本週優先處理清單也不會因客訴加分")
                ),
                fix="資料本身沒有錯，不用修改；總覽預設看「年」",
                features=("complaint_chart",),
            )


# 匯入報告裡、上面已經逐項整理過的警告，不再重複列出
_COVERED = ("KPOV 第", "修護報表第", "KPIV 參數管理第", "未提供「")


def _check_kpiv_params(sheet, dataset: DatasetName | None, issues: _Issues) -> None:
    if sheet is None or dataset is None:
        return
    try:
        idx, rows, _ = _read_table(
            sheet, M.KPIV_PARAM_COLUMNS, M.KPIV_PARAM_REQUIRED, "kpiv_param"
        )
    except ImportError_:
        return  # 缺欄位已由試匯入回報
    line = (dataset.plant, dataset.factory, dataset.line)
    unreadable = []
    for row_no, row in enumerate(rows, start=rows.start):
        data = _row_to_dict(row, idx)
        if (
            data.get("param_name")
            and same_line(data, *line)
            and read_kpiv_level(data.get("level_source")) is None
        ):
            unreadable.append(row_no)
    if unreadable:
        issues.add(
            WARN,
            sheet.title,
            "風險等級空白或看不懂",
            where=_rows_text(unreadable),
            detail="這些設備參數會標為「未判定」",
            fix=f"「風險等級」（{_col(idx, 'level_source')} 欄）用下拉選項（1級～5級）",
            features=("kpiv",),
        )


def _check_report(report, issues: _Issues) -> None:
    alarms = [u for u in report.unmatched_keys if u["table"] == "fact_alarm"]
    if alarms:
        issues.add(
            WARN,
            "設備告警",
            "告警的 KPOV × 設備在 KPOV 庫找不到",
            detail="這些告警連不到 KPOV",
            fix="修正告警表的 KPOV 编号／設備代碼，或在「KPOV-by 站」補上這個組合",
            features=("alarm",),
            items=[f"{u['kpovNo']} × {u['equipmentCode']}：{u['count']} 筆" for u in alarms],
        )
    others = [w for w in report.warnings if not w.startswith(_COVERED)]
    if others:
        issues.add(
            INFO,
            None,
            "匯入時的其他提醒",
            detail="正式匯入時也會看到這些提醒，請確認是否符合現場狀況",
            items=others,
        )


def _feature_status(issues: list[dict], report) -> list[dict]:
    counts = report.row_counts if report else {}
    data_keys = {
        "complaint_chart": "complaints",
        "pcn": "pcnRecords",
        "check": "checkItems",
        "kpiv": "kpivParams",
        "alarm": "alarms",
    }
    out = []
    for key, label, needs in FEATURES:
        related = [i for i in issues if key in i["features"]]
        levels = {i["level"] for i in related}
        if ERROR in levels:
            status = "blocked"
        elif WARN in levels:
            status = "partial"
        elif key in data_keys and not counts.get(data_keys[key]):
            status = "nodata"
        elif INFO in levels:
            status = "note"
        else:
            status = "ok"
        out.append(
            {
                "key": key,
                "label": label,
                "needs": needs,
                "status": status,
                "issues": [i["id"] for i in related],
            }
        )
    return out
