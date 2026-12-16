"""KPOV 總表匯入（全公司字典，v2.31，spec §36）。

先讀檔、檢查、和目前生效版本比差異，再決定要不要寫入；check 與 import 走同一段程式。
寫入為單一交易：新版本寫完才把舊版本改為不生效，失敗不影響原本的字典。
"""

from __future__ import annotations

import os
import re
from collections import defaultdict
from dataclasses import dataclass

import openpyxl
from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from ..models import FactKpov, ImportBatch, KpovMasterItem, KpovMasterVersion
from ..services.zh_fold import fold
from . import mapping as M
from .excel import ImportError_, _read_table, _row_to_dict

FIELDS = tuple(M.KPOV_MASTER_COLUMNS.values())
_LABELS = {field: header for header, field in M.KPOV_MASTER_COLUMNS.items()}
# 搜尋關鍵字會比對的欄位
SEARCH_FIELDS = (
    "kpov_no",
    "kpov_name",
    "category",
    "process_unit_zh",
    "process_unit_cn",
    "process_unit_en",
    "process_category",
)
# 差異明細每類最多回幾筆（總筆數另外給）
DETAIL_LIMIT = 200

_NUMBER = re.compile(r"K\d{5}")
_VERSION = re.compile(r"(?<!\d)(\d{8})(?:[\s_-]*(F\d+))?(?![A-Za-z0-9])", re.IGNORECASE)


class RemovedNotConfirmed(Exception):
    """新檔少了現有的編號，且呼叫端沒有確認。"""

    def __init__(self, result: dict):
        super().__init__("有編號消失")
        self.result = result


@dataclass
class MasterFile:
    label: str
    filename: str
    items: dict[str, dict]  # 編號 -> 欄位


def version_label(filename: str) -> str:
    """檔名裡的版本，例：「…汇总表20260806 F00.xlsx」→「20260806 F00」；取不到用檔名。"""
    stem = os.path.splitext(os.path.basename(filename))[0].strip()
    match = _VERSION.search(stem)
    if not match:
        return stem
    return " ".join(part.upper() for part in match.groups() if part)


def _rows_text(rows: list[int]) -> str:
    shown = "、".join(str(n) for n in rows[:10])
    return f"第 {shown} 列" + (f" 等 {len(rows)} 列" if len(rows) > 10 else "")


def read_master(path: str, filename: str) -> MasterFile:
    """讀出總表並檢查；有問題就整份不收（字典是共用的，不能只收一半）。"""
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        wanted = M.header_key(M.KPOV_MASTER_SHEET)
        sheet = next((s for s in workbook.worksheets if M.header_key(s.title) == wanted), None)
        if sheet is None:
            raise ImportError_(
                f"找不到工作表「{M.KPOV_MASTER_SHEET}」。這裡只收全公司的 KPOV 總表；"
                "各廠的數據庫檔請到「總覽」頁用「匯入資料」"
            )
        idx, rows, _ = _read_table(
            sheet, M.KPOV_MASTER_COLUMNS, M.KPOV_MASTER_REQUIRED, "kpov_master"
        )
    finally:
        workbook.close()

    items: dict[str, dict] = {}
    first_row: dict[str, int] = {}
    no_number: list[int] = []
    no_name: list[int] = []
    bad_number: list[str] = []
    repeated: list[str] = []
    for row_no, row in enumerate(rows, start=rows.start):
        raw = _row_to_dict(row, idx)
        data = {field: raw.get(field) for field in FIELDS}
        if not any(data.values()):
            continue
        number = (data["kpov_no"] or "").upper()
        if not number:
            no_number.append(row_no)
            continue
        if not _NUMBER.fullmatch(number):
            bad_number.append(f"第 {row_no} 列「{data['kpov_no']}」")
            continue
        if number in first_row:
            repeated.append(f"{number}（第 {first_row[number]}、{row_no} 列）")
            continue
        first_row[number] = row_no
        if not data["kpov_name"]:
            no_name.append(row_no)
            continue
        data["kpov_no"] = number
        items[number] = data

    problems: list[str] = []
    if no_number:
        problems.append(f"KPOV 编号空白：{_rows_text(no_number)}")
    if no_name:
        problems.append(f"KPOV 名稱空白：{_rows_text(no_name)}")
    for title, found in (("KPOV 编号格式不是 K＋5 碼", bad_number), ("KPOV 编号重複", repeated)):
        if found:
            more = f" 等 {len(found)} 筆" if len(found) > 10 else ""
            problems.append(f"{title}：{'、'.join(found[:10])}{more}")
    if problems:
        raise ImportError_("總表有錯誤，整份沒有匯入。" + "；".join(problems))
    if not items:
        raise ImportError_(f"工作表「{sheet.title}」沒有任何 KPOV")
    return MasterFile(version_label(filename), os.path.basename(filename), items)


def active_version(session: Session) -> KpovMasterVersion | None:
    return session.scalars(
        select(KpovMasterVersion)
        .where(KpovMasterVersion.is_active.is_(True))
        .order_by(KpovMasterVersion.id.desc())
        .limit(1)
    ).first()


def _lines_using(session: Session, numbers: set[str]) -> dict[str, list[str]]:
    """哪些線的生效資料還在用這些編號。"""
    used: dict[str, set[str]] = defaultdict(set)
    for number, dataset in session.execute(
        select(FactKpov.kpov_no, ImportBatch.dataset)
        .join(ImportBatch, ImportBatch.id == FactKpov.batch_id)
        .where(ImportBatch.is_active.is_(True))
        .distinct()
    ):
        if number in numbers and dataset:
            used[number].add(dataset)
    return {number: sorted(lines) for number, lines in used.items()}


def compare(session: Session, master: MasterFile) -> dict:
    """新檔和目前生效版本的差異。"""
    current = active_version(session)
    old: dict[str, dict] = {}
    if current is not None:
        for item in session.scalars(
            select(KpovMasterItem).where(KpovMasterItem.version_id == current.id)
        ):
            old[item.kpov_no] = {field: getattr(item, field) for field in FIELDS}

    new = master.items
    added = sorted(new.keys() - old.keys())
    removed = sorted(old.keys() - new.keys())
    renamed: list[dict] = []
    changed: list[dict] = []
    for number in sorted(new.keys() & old.keys()):
        before, after = old[number], new[number]
        if before["kpov_name"] != after["kpov_name"]:
            renamed.append(
                {
                    "kpovNo": number,
                    "before": before["kpov_name"],
                    "after": after["kpov_name"],
                    # 只是簡繁或空白寫法不同，不是換了內容
                    "variantOnly": fold(before["kpov_name"]) == fold(after["kpov_name"]),
                }
            )
        fields = [
            {"field": _LABELS[f], "before": before[f], "after": after[f]}
            for f in FIELDS
            if f not in ("kpov_no", "kpov_name") and before[f] != after[f]
        ]
        if fields:
            changed.append({"kpovNo": number, "kpovName": after["kpov_name"], "fields": fields})

    used = _lines_using(session, set(removed)) if removed else {}
    return {
        "label": master.label,
        "filename": master.filename,
        "rowCount": len(new),
        "currentLabel": current.label if current else None,
        "unchanged": current is not None
        and current.label == master.label
        and not (added or removed or renamed or changed),
        "counts": {
            "added": len(added),
            "removed": len(removed),
            "renamed": len(renamed),
            "changed": len(changed),
        },
        "detailLimit": DETAIL_LIMIT,
        "added": [
            {
                "kpovNo": n,
                "kpovName": new[n]["kpov_name"],
                "processUnit": new[n]["process_unit_zh"],
            }
            for n in added[:DETAIL_LIMIT]
        ],
        "removed": [
            {
                "kpovNo": n,
                "kpovName": old[n]["kpov_name"],
                "processUnit": old[n]["process_unit_zh"],
                "usedBy": used.get(n, []),
            }
            # 還有線在用的排前面，不會被筆數上限截掉
            for n in sorted(removed, key=lambda n: (n not in used, n))[:DETAIL_LIMIT]
        ],
        "renamed": renamed[:DETAIL_LIMIT],
        "changed": changed[:DETAIL_LIMIT],
    }


def import_master(
    session: Session,
    master: MasterFile,
    *,
    imported_by: str | None = None,
    confirm_removed: bool = False,
) -> dict:
    """匯入總表，回傳差異與版本 id。內容與版本都沒變時不建新版本。"""
    result = compare(session, master)
    if result["unchanged"]:
        return {**result, "versionId": active_version(session).id}
    if result["counts"]["removed"] and not confirm_removed:
        raise RemovedNotConfirmed(result)
    try:
        version = KpovMasterVersion(
            label=master.label,
            filename=master.filename,
            row_count=len(master.items),
            diff_summary=result["counts"],
            is_active=False,
            imported_by=imported_by,
        )
        session.add(version)
        session.flush()
        session.execute(
            insert(KpovMasterItem),
            [
                {
                    **data,
                    "version_id": version.id,
                    "search_text": "\n".join(fold(data[f]) for f in SEARCH_FIELDS),
                }
                for data in master.items.values()
            ],
        )
        session.execute(
            update(KpovMasterVersion)
            .where(KpovMasterVersion.is_active.is_(True))
            .values(is_active=False)
        )
        version.is_active = True
        session.commit()
    except Exception:
        session.rollback()
        raise
    return {**result, "versionId": version.id}
