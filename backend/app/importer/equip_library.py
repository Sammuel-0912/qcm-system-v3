"""設備參數等級庫匯入（v2.36，spec §41）。

兩種檔案，各廠各一份生效版本，上傳新檔整份取代：
- kpiv：「KPIV參數管理分級盤查」——整廠各線的設備參數 1～5 級。
- qc：「設備庫盤點」——各線設備 × KPOV 的小y／大Y 偵測度與使用者填的品控力等級。
  品控力等級**不在這裡算、也不存成答案**，查詢時以 services.level.compute_level 重算後再和填寫值比對。

寫入為單一交易：新版本寫完才把舊版本改為不生效，失敗不影響原本的資料。
"""

from __future__ import annotations

import datetime as dt
import unicodedata
from dataclasses import dataclass, field

import openpyxl
from sqlalchemy import insert, update
from sqlalchemy.orm import Session

from ..models import EquipKpivItem, EquipLibVersion, EquipQcItem
from ..services.zh_fold import fold
from .excel import ImportError_, read_kpiv_level

# 表頭（以 fold 比對：不分簡繁、大小寫與空白）→ 欄位；required 缺任一欄就不收這個工作表
KPIV_COLUMNS: dict[str, str] = {
    "廠區": "plant",
    "產品廠": "product_factory",
    "線別": "line",
    "SPU": "spu",
    "站別": "station",
    "設備名稱": "device_name",
    "設備編號": "device_no",
    "KPIV參數": "param",
    "風險等級": "grade_text",  # 實際表頭為「風險等級(下拉菜單選擇)」，以開頭比對
    "Remark": "remark",
}
KPIV_REQUIRED = ("plant", "product_factory", "line", "station", "param", "grade_text")

QC_COLUMNS: dict[str, str] = {
    "線別": "line",
    "設備編號": "device_no",
    "設備型號": "model",
    "型號描述": "model_desc",
    "產品類別": "product_category",
    "製程單元_繁體": "process_unit",
    "製程單元_英文": "process_unit_en",
    "分類": "category",
    "KPOV": "kpov",
    "KPOV編號": "kpov_no",
    "小y偵測度": "small_y_raw",
    "CC/SC原因": "cc_sc_reason",
    "大Y偵測度": "big_y_raw",
    "品控力等級": "filled_level",
}
QC_REQUIRED = ("line", "device_no", "kpov_no", "small_y_raw", "big_y_raw")

# 以開頭比對的表頭（後面常接下拉說明）
_PREFIX_HEADERS = {"grade_text"}
HEADER_SCAN_ROWS = 10


@dataclass
class ParsedFile:
    kind: str
    plant: str
    rows: list[dict]
    sheet: str
    warnings: list[str] = field(default_factory=list)


def _text(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = unicodedata.normalize("NFKC", str(value)).replace("_x000D_", " ").strip()
    return text or None


def _match_headers(row: tuple, columns: dict[str, str]) -> dict[str, int]:
    keys = {fold(header): fname for header, fname in columns.items()}
    found: dict[str, int] = {}
    for idx, cell in enumerate(row):
        key = fold(_text(cell) or "")
        if not key:
            continue
        for header_key, fname in keys.items():
            hit = key.startswith(header_key) if fname in _PREFIX_HEADERS else key == header_key
            if hit and fname not in found:
                found[fname] = idx
                break
    return found


def _find_table(wb, columns: dict[str, str], required: tuple[str, ...], label: str):
    """回傳 (工作表, 表頭列號, 欄位位置)。找第一個含全部必要欄位的工作表。"""
    best_missing: tuple[str, list[str]] | None = None
    labels = {fname: header for header, fname in columns.items()}
    for ws in wb.worksheets:
        for row_no, row in enumerate(
            ws.iter_rows(min_row=1, max_row=HEADER_SCAN_ROWS, values_only=True), start=1
        ):
            found = _match_headers(row, columns)
            missing = [f for f in required if f not in found]
            if not missing:
                return ws, row_no, found
            if found and (best_missing is None or len(missing) < len(best_missing[1])):
                best_missing = (ws.title, missing)
    if best_missing:
        sheet, missing = best_missing
        names = "、".join(labels[f] for f in missing)
        raise ImportError_(f"這不是{label}：工作表「{sheet}」缺少欄位 {names}")
    raise ImportError_(f"這不是{label}：找不到含「{'、'.join(labels[f] for f in required)}」的表頭")


def _rows(ws, header_row: int, found: dict[str, int]) -> list[dict]:
    out = []
    for row_no, row in enumerate(
        ws.iter_rows(min_row=header_row + 1, values_only=True), start=header_row + 1
    ):
        data = {f: _text(row[i]) if i < len(row) else None for f, i in found.items()}
        if not any(data.values()):
            continue
        data["row_no"] = row_no
        out.append(data)
    return out


def _score(raw: str | None) -> int | None:
    """偵測度只收 1～10 的整數；空白、文字或超出範圍回 None（算不出 Level）。"""
    if raw is None:
        return None
    try:
        number = float(raw)
    except ValueError:
        return None
    if not number.is_integer() or not 1 <= number <= 10:
        return None
    return int(number)


def _open(path: str):
    try:
        return openpyxl.load_workbook(path, data_only=True, read_only=True)
    except Exception as exc:  # 加密、損毀、不是 Excel
        raise ImportError_(f"讀不了這個檔案，請確認是正常的 Excel 檔：{exc}") from exc


def parse_kpiv(path: str, plant: str) -> ParsedFile:
    """讀 KPIV 參數管理分級盤查。只收廠區＝plant 的列，其他廠略過並警告。"""
    wb = _open(path)
    try:
        ws, header_row, found = _find_table(
            wb, KPIV_COLUMNS, KPIV_REQUIRED, "KPIV 參數管理分級盤查"
        )
        raw = _rows(ws, header_row, found)
        sheet = ws.title
    finally:
        wb.close()
    rows, other_plant, unreadable = [], 0, []
    for data in raw:
        if (data.get("plant") or "").upper() != plant.upper():
            other_plant += 1
            continue
        data["grade"] = read_kpiv_level(data.get("grade_text"))
        if data["grade"] is None:
            unreadable.append(data["row_no"])
        rows.append(data)
    if not rows:
        raise ImportError_(f"檔案裡沒有 {plant} 的資料（廠區欄要填 {plant}）")
    warnings = []
    if other_plant:
        warnings.append(f"略過 {other_plant} 列其他廠區的資料，只收 {plant}")
    if unreadable:
        shown = "、".join(map(str, unreadable[:20])) + ("…" if len(unreadable) > 20 else "")
        warnings.append(
            f"第 {shown} 列的風險等級空白或看不懂，共 {len(unreadable)} 列標為「未判定」；"
            "請用下拉選項（1級～5級）"
        )
    return ParsedFile("kpiv", plant, rows, sheet, warnings)


def parse_qc(path: str, plant: str) -> ParsedFile:
    """讀設備庫盤點。偵測度不是 1～10 整數的列仍收進來，標為算不出 Level 並警告。"""
    wb = _open(path)
    try:
        ws, header_row, found = _find_table(wb, QC_COLUMNS, QC_REQUIRED, "設備庫盤點")
        rows = _rows(ws, header_row, found)
        sheet = ws.title
    finally:
        wb.close()
    if not rows:
        raise ImportError_("設備庫盤點沒有任何資料列")
    bad = []
    for data in rows:
        data["small_y"] = _score(data.get("small_y_raw"))
        data["big_y"] = _score(data.get("big_y_raw"))
        if data["small_y"] is None or data["big_y"] is None:
            bad.append(data["row_no"])
    warnings = []
    if bad:
        shown = "、".join(map(str, bad[:20])) + ("…" if len(bad) > 20 else "")
        warnings.append(
            f"第 {shown} 列的小y／大Y 偵測度空白或不是 1～10 的整數，共 {len(bad)} 列算不出品控力等級"
        )
    return ParsedFile("qc", plant, rows, sheet, warnings)


def save(session: Session, parsed: ParsedFile, filename: str, imported_by: str | None) -> EquipLibVersion:
    """寫入新版本並設為生效，同廠同種類的舊版本改為不生效（保留紀錄）。"""
    version = EquipLibVersion(
        kind=parsed.kind,
        plant=parsed.plant,
        filename=filename,
        row_count=len(parsed.rows),
        warnings=parsed.warnings,
        is_active=False,
        imported_by=imported_by,
        imported_at=dt.datetime.now(dt.timezone.utc),
    )
    session.add(version)
    session.flush()
    model = EquipKpivItem if parsed.kind == "kpiv" else EquipQcItem
    columns = {c.name for c in model.__table__.columns} - {"id", "version_id"}
    session.execute(
        insert(model),
        [{"version_id": version.id, **{k: row.get(k) for k in columns}} for row in parsed.rows],
    )
    session.execute(
        update(EquipLibVersion)
        .where(
            EquipLibVersion.kind == parsed.kind,
            EquipLibVersion.plant == parsed.plant,
            EquipLibVersion.id != version.id,
        )
        .values(is_active=False)
    )
    version.is_active = True
    session.commit()
    return version
