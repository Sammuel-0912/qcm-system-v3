"""KPOV 字典 API（v2.31，spec §36）。

字典全公司共用，登入的人都能查；只有最高權限管理者能匯入。
搜尋結果附上目前這條線（header X-QCM-Dataset）有沒有用到這個編號，以及現在的 Level。
"""

from __future__ import annotations

import os
import shutil
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Callable

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...db import get_session
from ...importer.excel import ImportError_
from ...importer.kpov_master import (
    RemovedNotConfirmed,
    active_version,
    compare,
    import_master,
    read_master,
)
from ...models import KpovMasterItem, KpovMasterVersion, User
from ...services.check_monitor import utc
from ...services.lifecycle import build_states
from ...services.write_lock import write_lock
from ...services.zh_fold import fold, fold_keep_space
from ..deps import (
    DATASET_HEADER,
    Scope,
    current_module,
    current_scope,
    current_user,
    require_super,
)

router = APIRouter(
    prefix="/api/v1/kpov-master", tags=["KPOV 字典"], dependencies=[Depends(current_user)]
)

MAX_PAGE_SIZE = 200


def _version_out(version: KpovMasterVersion) -> dict:
    return {
        "id": version.id,
        "label": version.label,
        "filename": version.filename,
        "rowCount": version.row_count,
        "counts": version.diff_summary,
        "isActive": version.is_active,
        "importedBy": version.imported_by,
        "importedAt": utc(version.imported_at).isoformat(),
    }


def _with_upload(file: UploadFile, work: Callable[[str, str], dict]) -> dict:
    """把上傳檔存成暫存檔交給 work(path, filename)，讀不了的檔案回 422。"""
    name = os.path.basename(file.filename or "")
    if not name.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=400, detail="請上傳 .xlsx 檔案")
    folder = Path(tempfile.mkdtemp())
    try:
        path = folder / f"master{Path(name).suffix}"
        with path.open("wb") as fh:
            shutil.copyfileobj(file.file, fh)
        return work(str(path), name)
    except ImportError_ as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _read(path: str, name: str):
    try:
        return read_master(path, name)
    except ImportError_:
        raise
    except Exception as exc:  # openpyxl 讀不了的檔案（加密、損毀、不是 Excel）
        raise HTTPException(
            status_code=422, detail=f"讀不了這個檔案，請確認是正常的 Excel 檔：{exc}"
        ) from exc


@router.post("/check")
def check_master(
    file: UploadFile = File(...),
    _: User = Depends(require_super),
    session: Session = Depends(get_session),
):
    """匯入前預覽：和目前字典的差異（新增、消失、改名、其他變更）。不寫入。"""
    return _with_upload(file, lambda path, name: compare(session, _read(path, name)))


@router.post("/import")
def do_import_master(
    file: UploadFile = File(...),
    confirm_removed: bool = Form(False, alias="confirmRemoved"),
    actor: User = Depends(require_super),
    session: Session = Depends(get_session),
):
    """匯入 KPOV 總表成為新的生效版本。有編號消失時回 409，確認後帶 confirmRemoved=true 再送。"""

    def work(path: str, name: str) -> dict:
        master = _read(path, name)
        username = actor.username
        try:
            with write_lock(session, "kpov-master"):  # 同時上傳也只留一個生效版本
                return import_master(
                    session, master, imported_by=username, confirm_removed=confirm_removed
                )
        except RemovedNotConfirmed as exc:
            removed = exc.result["counts"]["removed"]
            raise HTTPException(
                status_code=409,
                detail={
                    "message": f"這份檔案比目前的字典少了 {removed} 個編號，尚未匯入。"
                    "確認要移除請帶 confirmRemoved=true 再送一次",
                    "diff": exc.result,
                },
            ) from exc

    return _with_upload(file, work)


@router.get("/versions")
def list_versions(_: User = Depends(require_super), session: Session = Depends(get_session)):
    """匯入過的版本，新到舊。"""
    rows = session.scalars(select(KpovMasterVersion).order_by(KpovMasterVersion.id.desc()))
    return [_version_out(v) for v in rows]


@router.get("")
def master_info(session: Session = Depends(get_session)):
    """生效版本，以及可用來篩選的製程類別與製程單元（含筆數）。"""
    version = active_version(session)
    if version is None:
        return {"version": None, "processCategories": []}
    groups: dict[str, dict[str, dict]] = defaultdict(dict)
    for category, zh, cn, en in session.execute(
        select(
            KpovMasterItem.process_category,
            KpovMasterItem.process_unit_zh,
            KpovMasterItem.process_unit_cn,
            KpovMasterItem.process_unit_en,
        )
        .where(KpovMasterItem.version_id == version.id)
        .order_by(KpovMasterItem.kpov_no)
    ):
        unit = groups[category or ""].setdefault(
            zh or "", {"name": zh, "nameCn": cn, "nameEn": en, "count": 0}
        )
        unit["count"] += 1
    return {
        "version": _version_out(version),
        "processCategories": [
            {
                "name": name or None,
                "count": sum(u["count"] for u in units.values()),
                "processUnits": list(units.values()),
            }
            for name, units in sorted(groups.items())
        ],
    }


def _optional_scope(
    user: User = Depends(current_user),
    session: Session = Depends(get_session),
    x_qcm_dataset: str | None = Header(None, alias=DATASET_HEADER),
    module: str = Depends(current_module),
) -> Scope | None:
    """字典不綁線別：這條線還沒有資料時照樣能查，只是沒有使用狀況。別廠仍回 403。"""
    try:
        return current_scope(user, session, x_qcm_dataset, None, module)
    except HTTPException as exc:
        if exc.status_code == 404:
            return None
        raise


def _usage(session: Session, scope: Scope, numbers: set[str]) -> dict[str, list[dict]]:
    used: dict[str, list[dict]] = defaultdict(list)
    for state in build_states(session, scope.batch.id) if numbers else []:
        kpov = state.kpov
        if kpov.kpov_no in numbers:
            used[kpov.kpov_no].append(
                {
                    "station": kpov.station,
                    "equipmentCode": kpov.equipment_code,
                    "attribute1": kpov.attribute1,
                    "kpovName": kpov.kpov_name,  # 線上檔案的寫法，可能和字典不同
                    "levelBaseline": state.level_baseline,
                    "levelCurrent": state.level_current,
                }
            )
    return used


def _rank(number: str, name: str, words: list[str]) -> int:
    """編號完全相符 → 名稱完全相符 → 名稱開頭相符 → 其他。"""
    number, name = fold(number), fold(name)
    if number in words:
        return 0
    if name in words:
        return 1
    return 2 if any(name.startswith(w) for w in words) else 3


@router.get("/search")
def search_master(
    q: str = Query("", max_length=100),
    process_category: str | None = Query(None, alias="processCategory"),
    process_unit: str | None = Query(None, alias="processUnit"),
    category: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=MAX_PAGE_SIZE, alias="pageSize"),
    scope: Scope | None = Depends(_optional_scope),
    session: Session = Depends(get_session),
):
    """搜尋 KPOV 字典。q 以空白分隔多個關鍵字，全部都要符合；簡體、繁體都查得到。

    同一個名稱常有多個編號（例：「漏塗覆」分人工線、自動線），請一併看分类與製程單元。
    """
    version = active_version(session)
    out = {
        "version": {"id": version.id, "label": version.label} if version else None,
        "dataset": scope.label if scope else None,
        "total": 0,
        "page": page,
        "pageSize": page_size,
        "items": [],
    }
    if version is None:
        return out

    words = fold_keep_space(q).split()
    query = select(
        KpovMasterItem.id,
        KpovMasterItem.kpov_no,
        KpovMasterItem.kpov_name,
        KpovMasterItem.process_category,
        KpovMasterItem.process_unit_zh,
        KpovMasterItem.process_unit_cn,
        KpovMasterItem.category,
    ).where(KpovMasterItem.version_id == version.id)
    for word in words:
        query = query.where(KpovMasterItem.search_text.contains(word, autoescape=True))

    # 名稱本身有空白時（例：「IGBT crack」），整串接起來也要能算完全相符
    targets = [*words, "".join(words)]
    matched = []
    for row in session.execute(query):
        if process_category and fold(process_category) != fold(row.process_category):
            continue
        if process_unit and fold(process_unit) not in (
            fold(row.process_unit_zh),
            fold(row.process_unit_cn),
        ):
            continue
        if category and fold(category) != fold(row.category):
            continue
        matched.append((_rank(row.kpov_no, row.kpov_name, targets), row.kpov_no, row.id))
    matched.sort()

    ids = [i for _, _, i in matched[(page - 1) * page_size : page * page_size]]
    by_id = {
        item.id: item
        for item in session.scalars(select(KpovMasterItem).where(KpovMasterItem.id.in_(ids)))
    }
    items = [by_id[i] for i in ids]
    used = _usage(session, scope, {i.kpov_no for i in items}) if scope else {}
    out["total"] = len(matched)
    out["items"] = [
        {
            "kpovNo": i.kpov_no,
            "kpovName": i.kpov_name,
            "category": i.category,
            "processCategory": i.process_category,
            "processUnit": i.process_unit_zh,
            "processUnitCn": i.process_unit_cn,
            "processUnitEn": i.process_unit_en,
            "processNature": i.process_nature,
            "attribute": i.attribute,
            "attribute1": i.attribute1,
            "spuSeq": i.spu_seq,
            "spuEdms": i.spu_edms,
            # null＝不知道（沒有線別資料）；空陣列＝這條線沒有用到
            "usage": used.get(i.kpov_no, []) if scope else None,
        }
        for i in items
    ]
    return out
