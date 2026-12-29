"""維修紀錄／客訴下載成 Excel（v2.58，spec §63）：一列一筆，含基本資料與 8D 明細。

不含等級歷程，也不含由等級歷程算出的 KPOV 等級（基準→現況）。
8D 裡的「品質管控力」是表單內容，照樣列出。
"""

from __future__ import annotations

import datetime as dt
import io
from typing import Any

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from ..config import SITE_UTC_OFFSET_HOURS
from ..importer.mapping import REPAIR_EIGHT_D_PREFIX
from .site_time import is_date_only, site_date, utc

SITE = dt.timezone(dt.timedelta(hours=SITE_UTC_OFFSET_HOURS))

# (欄名, 欄位, 欄寬)；欄位開頭 @ 取清單列（站別、KPOV 名稱要對照 KPOV 表），其餘取紀錄本身
Column = tuple[str, str, int]

REPAIR_BASIC: list[Column] = [
    ("測試時間", "tested_at", 17),
    ("序號", "serial_no", 18),
    ("機種", "product_model", 16),
    ("工單", "work_order", 14),
    ("線別", "line", 12),
    ("組別", "team", 10),
    ("站別", "@station", 18),
    ("設備ID", "equipment_code", 13),
    ("KPOV 編號", "kpov_no", 11),
    ("KPOV", "@kpovName", 18),
    ("不良代碼", "defect_code", 12),
    ("產品不良代碼", "product_defect_code", 14),
    ("不良描述", "defect_desc", 28),
    ("產品不良描述", "product_defect_desc", 28),
    ("維修零件位置", "repair_part_location", 14),
    ("責任分類", "responsibility", 12),
    ("不良原因", "defect_cause", 28),
    ("小分類", "sub_category", 14),
    ("處理對策", "countermeasure", 28),
    ("維修人員", "technician", 12),
    ("修復時間", "repaired_at", 17),
    ("責任部門", "responsible_dept", 12),
    ("維修備註", "remark", 24),
]
COMPLAINT_BASIC: list[Column] = [
    ("序號", "seq", 8),
    ("產品序號", "serial_no", 18),
    ("8D編號", "report_no", 18),
    ("廠區", "site", 10),
    ("產品廠", "plant", 10),
    ("日期", "complained_at", 12),
    ("客戶", "customer", 14),
    ("類別", "category", 12),
    ("客訴項目", "item", 28),
    ("站別", "@station", 18),
    ("設備ID", "equipment_code", 13),
    ("KPOV 編號", "kpov_no", 11),
    ("KPOV", "@kpovName", 18),
]
MEASURES: list[Column] = [
    ("緊急措施", "emergency_measure", 28),
    ("緊急措施時間", "emergency_measure_at", 14),
    ("長期措施（改善措施）", "improvement", 28),
    ("改善時間", "improvement_effective_at", 12),
]


def _side(s: str) -> list[Column]:
    kpov = "product_kpov" if s == "before" else "product_kpov_after"
    return [
        ("Y-CC/SC 檢測項目", f"big_y_item_{s}", 18),
        ("Y 偵測方式", f"big_y_method_{s}", 22),
        ("Y 偵測度", f"big_y_score_{s}", 10),
        ("y 產品 KPOV", kpov, 18),
        ("y 偵測方式", f"small_y_method_{s}", 22),
        ("y 偵測度", f"small_y_score_{s}", 10),
        ("品質管控力", f"level_{s}", 12),
        ("KPIV(x) 因子", f"kpiv_factor_{s}", 18),
        ("防呆防錯（有無）", f"kpiv_foolproof_{s}", 11),
        ("防呆防錯（簡述作業方式）", f"kpiv_foolproof_desc_{s}", 24),
        ("監控方式", f"kpiv_monitor_{s}", 11),
        ("監控方式（簡述作業方式）", f"kpiv_monitor_desc_{s}", 24),
        ("x 管控等級", f"kpiv_level_{s}", 11),
    ]


# 欄名與順序同 8D 明細（frontend EightDForm.SECTIONS）
EIGHT_D: list[tuple[str, list[Column]]] = [
    ("現狀盤查（品質管控力）", [("製程單元", "process_unit", 16), *_side("before")]),
    (
        "原因分析",
        [
            ("發生原因", "cause_occur", 30),
            ("流出原因", "cause_escape", 30),
            ("風險排查", "risk_check", 24),
            ("風險判定", "risk_verdict", 12),
            ("風險區間", "risk_range", 18),
            ("產品數量", "product_qty", 10),
            ("風險評估", "risk_assessment", 24),
            ("處理方式", "risk_action", 24),
            ("完成時間", "risk_done_text", 13),
        ],
    ),
    (
        "改善對策",
        [
            ("管理解・判定", "mgmt_verdict", 12),
            ("管理解・管理對策（流程卡控）", "mgmt_measure", 28),
            ("技術解・CC/SC 設備攔截", "tech_ccsc_interception", 24),
            ("技術解・KPOV 設計消除", "tech_kpov_design_elimination", 24),
            ("技術解・KPOV 設備攔截", "tech_kpov_interception", 24),
            ("技術解・KPIV 防呆防錯", "tech_kpiv_foolproof", 24),
            ("技術解・KPIV 智能監控", "tech_kpiv_smart", 24),
            ("對策內容", "countermeasure", 36),
            ("責任人", "owner", 16),
            ("預計完成時間", "planned_text", 14),
            ("實際完成時間", "done_text", 14),
            ("對策項目有效性判定", "effectiveness", 13),
        ],
    ),
    ("改善後盤查", [*_side("after"), ("改善判定", "verdict", 11)]),
]

TITLES = {"repair": "製程風險管理", "complaint": "客訴案件管理"}
FILLS = ("1F5C7A", "0086DB")  # 相鄰分組交錯兩色
TIME_FIELDS = ("tested_at", "repaired_at")


def _value(field: str, value: Any) -> tuple[Any, str | None]:
    """(儲存格內容, 日期格式)。時刻換成廠區時間；只有日期意義的欄位同畫面，取日期。"""
    if value is None or value == "":
        return None, None
    if isinstance(value, dt.datetime):
        if field in TIME_FIELDS and not is_date_only(value):
            return utc(value).astimezone(SITE).replace(tzinfo=None), "yyyy-mm-dd hh:mm"
        return site_date(value), "yyyy-mm-dd"
    if field.startswith("level_"):
        return f"Level {value}", None
    if isinstance(value, str):
        return ILLEGAL_CHARACTERS_RE.sub("", value), None
    return value, None


def build(kind: str, items: list[tuple[dict, Any]]) -> io.BytesIO:
    """items：(清單列, 紀錄)，順序就是輸出順序。"""
    prefix = REPAIR_EIGHT_D_PREFIX if kind == "repair" else ""
    groups = [
        ("基本資料", REPAIR_BASIC if kind == "repair" else COMPLAINT_BASIC, ""),
        ("緊急與長期措施", MEASURES, ""),
        *((title, columns, prefix) for title, columns in EIGHT_D),
    ]
    wb = Workbook()
    ws = wb.active
    ws.title = TITLES[kind]
    center = Alignment(horizontal="center", vertical="center", wrap_text=True)
    line = Side(style="thin", color="CBD5E1")
    border = Border(left=line, right=line, top=line, bottom=line)

    columns: list[tuple[str, str]] = []  # (欄位, 前綴)
    for i, (title, group, group_prefix) in enumerate(groups):
        start = len(columns) + 1
        fill = PatternFill("solid", fgColor=FILLS[i % 2])
        for name, field, width in group:
            columns.append((field, group_prefix))
            col = len(columns)
            ws.cell(2, col, name)
            ws.column_dimensions[get_column_letter(col)].width = width
            for row in (1, 2):
                cell = ws.cell(row, col)
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill, cell.alignment, cell.border = fill, center, border
        ws.cell(1, start, title)
        ws.merge_cells(start_row=1, end_row=1, start_column=start, end_column=len(columns))
    ws.row_dimensions[1].height = 22
    ws.row_dimensions[2].height = 34

    body = Alignment(vertical="center", wrap_text=True)
    for row, (listed, record) in enumerate(items, start=3):
        for col, (field, field_prefix) in enumerate(columns, start=1):
            raw = (
                listed.get(field[1:])
                if field.startswith("@")
                else getattr(record, field_prefix + field)
            )
            value, number_format = _value(field, raw)
            cell = ws.cell(row, col, value)
            if isinstance(value, str):
                cell.data_type = "s"  # 使用者填的「=…」當文字，不可變成公式
            if number_format:
                cell.number_format = number_format
            cell.alignment = center if not isinstance(value, str) else body
            cell.border = border
    last = get_column_letter(len(columns))
    ws.auto_filter.ref = f"A2:{last}{len(items) + 2}"
    ws.freeze_panes = "C3" if kind == "repair" else "D3"

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)
    return buffer
