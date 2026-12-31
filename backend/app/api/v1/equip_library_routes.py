"""設備參數等級庫 API（v2.36，spec §41）。

資料依廠區分開，廠別取目前選的線（header X-QCM-Dataset）；登入且有該廠權限就能看，
最高權限管理者與該廠的廠管理者可以上傳新檔（整份取代，舊版本保留紀錄）。
"""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from ...db import get_session
from ...importer.equip_library import parse_kpiv, parse_qc, save
from ...importer.excel import ImportError_
from ...services import equip_library as E
from ...services.auth import can_import, dataset_plant, module_key, module_of
from ...services.write_lock import write_lock
from ..deps import Scope, current_scope, current_user

router = APIRouter(
    prefix="/api/v1/equip-levels", tags=["設備參數等級庫"], dependencies=[Depends(current_user)]
)

RESULTS = (E.MATCH, E.MISMATCH, E.UNRATED, E.UNFILLED, E.UNREADABLE)


def _plant(scope: Scope) -> str:
    return dataset_plant(scope.dataset)


def _library(scope: Scope) -> str:
    """盤查表存放的代號：一廠一份，DQA 與 MQA 各自一份（spec §87）。"""
    return module_key(_plant(scope), module_of(scope.dataset))


def _meta(session: Session, scope: Scope, kind: str) -> dict:
    plant = _plant(scope)
    return {
        "plant": plant,
        "canImport": can_import(scope.user.role, scope.user.plant, plant),
        "history": E.versions(session, kind, _library(scope)),
    }


@router.get("/kpiv")
def get_kpiv(
    product_factory: str | None = Query(None, alias="productFactory"),
    spu: str | None = None,
    line: str | None = None,
    grade: int | None = Query(None, ge=1, le=5),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
) -> dict:
    view = E.kpiv_view(session, _library(scope), product_factory or None, spu or None, line or None, grade)
    return {**_meta(session, scope, "kpiv"), **view}


@router.get("/qc")
def get_qc(
    line: str | None = None,
    unit: str | None = None,
    device: str | None = None,
    level: int | None = Query(None, ge=0, le=3),
    result: str | None = Query(None, pattern="^(" + "|".join(RESULTS) + ")$"),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
) -> dict:
    view = E.qc_view(session, _library(scope), line or None, unit or None, device or None, level, result)
    return {**_meta(session, scope, "qc"), **view}


def _import(kind: str, file: UploadFile, scope: Scope, session: Session) -> dict:
    plant = _plant(scope)
    if not can_import(scope.user.role, scope.user.plant, plant):
        raise HTTPException(status_code=403, detail=f"只有最高權限管理者或 {plant} 的廠管理者可以匯入")
    name = os.path.basename(file.filename or "")
    if not name.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=400, detail="請上傳 .xlsx 檔案")
    folder = Path(tempfile.mkdtemp())
    try:
        path = folder / f"upload{Path(name).suffix}"
        with path.open("wb") as fh:
            shutil.copyfileobj(file.file, fh)
        parsed = parse_kpiv(str(path), plant) if kind == "kpiv" else parse_qc(str(path), plant)
    except ImportError_ as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    parsed.plant = _library(scope)
    imported_by = scope.user.display_name or scope.user.username
    with write_lock(session, f"equip:{kind}:{parsed.plant}"):  # 同時上傳也只留一個生效版本
        version = save(session, parsed, name, imported_by)
    return {"version": E.version_out(version), "sheet": parsed.sheet}


@router.post("/kpiv/import")
def import_kpiv(
    file: UploadFile = File(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
) -> dict:
    return _import("kpiv", file, scope, session)


@router.post("/qc/import")
def import_qc(
    file: UploadFile = File(...),
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
) -> dict:
    return _import("qc", file, scope, session)
