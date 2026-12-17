"""設備參數（KPIV）管理等級 × Level 3 點檢項目（v2.34，spec §39）。

等級 1～5 級來自「KPIV 參數管理」工作表，越高代表參數越沒有管理、風險越高。
點檢項目沿用點檢監控的清單（「高風險項點檢」工作表），以設備代碼對到該設備的參數。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FactKpivParam
from .check_monitor import check_items
from .station_display import station_list

# 內容照盤查表「定義」頁的圖片
DEFINITIONS = (
    {
        "level": 1,
        "risk": "低風險",
        "definition": "系統自動設定＋系統自動修改",
        "description": "配方調用、換線自動下發、系統閉環調整，人不直接改參數",
        "trace": "可追溯：日誌含觸發原因、批次、操作人",
    },
    {
        "level": 2,
        "risk": "低風險",
        "definition": "人工發起＋系統執行修改",
        "description": "人員在授權界面提交變更，系統保存下發參數",
        "trace": "可追溯：操作人、時間、原／新值、變更理由、審批記錄、日誌留存",
    },
    {
        "level": 3,
        "risk": "中風險",
        "definition": "人工修改＋系統自動留痕",
        "description": "設備 HMI 直接改，MES 自帶變更日誌",
        "trace": "可追溯：賬號、時間、前後參數；需確認日誌不可篡改",
    },
    {
        "level": 4,
        "risk": "高風險",
        "definition": "人工修改＋無系統留痕",
        "description": "現場改參數，只靠手寫登記記錄",
        "trace": "紙質追溯：易丟失、漏記、實時核驗難",
    },
    {
        "level": 5,
        "risk": "極高風險",
        "definition": "人工修改＋無任何記錄",
        "description": "PLC 後臺直接改，不留任何記錄",
        "trace": "無法追溯",
    },
)

RISKS = {d["level"]: d["risk"] for d in DEFINITIONS}


def device_level(rows: list[FactKpivParam]) -> dict:
    """一台設備的最高等級與各參數（由高到低）。

    level 為 null：audited=false 是盤查表沒有這一站，true 是等級都看不懂。
    """
    rows = sorted(rows, key=lambda p: -(p.level or 0))
    level = rows[0].level if rows else None
    return {
        "level": level,
        "risk": RISKS.get(level),
        "audited": bool(rows),
        "params": [{"param": p.param_name, "level": p.level} for p in rows],
    }


def batch_params(session: Session, batch_id: int) -> list[FactKpivParam]:
    return list(
        session.scalars(
            select(FactKpivParam)
            .where(FactKpivParam.batch_id == batch_id)
            .order_by(FactKpivParam.id)
        )
    )


def params_by_code(rows: list[FactKpivParam]) -> dict[str, list[FactKpivParam]]:
    found: dict[str, list[FactKpivParam]] = {}
    for p in rows:
        if p.equipment_code:
            found.setdefault(p.equipment_code, []).append(p)
    return found


def kpiv_overview(session: Session, batch_id: int, dataset: str) -> dict:
    """這條線的設備參數盤查，以及每個 Level 3 點檢項目所用設備的等級。"""
    stations = {
        s["equipmentCode"]: (i, s["displayName"])
        for i, s in enumerate(station_list(session, batch_id, dataset))
    }

    def place(code: str | None, station: str | None) -> tuple[int, str | None]:
        return stations.get(code, (len(stations), station))

    params = []
    audited = batch_params(session, batch_id)
    by_code = params_by_code(audited)
    for p in audited:
        order, name = place(p.equipment_code, p.station)
        row = {
            "id": p.id,
            "station": name,
            "equipmentCode": p.equipment_code,
            "equipmentName": p.equipment_name,
            "param": p.param_name,
            "level": p.level,
            "levelSource": p.level_source,
            "remark": p.remark,
        }
        params.append(((-(p.level or 0), order, p.id), row))

    # 同一站、同一 KPOV 可能有多項點檢內容，併成一列
    groups: dict[tuple, dict] = {}
    for item in check_items(session, batch_id):
        key = (item.equipment_code or item.station, item.kpov_no)
        if key not in groups:
            order, name = place(item.equipment_code, item.station)
            device = device_level(by_code.get(item.equipment_code, []))
            groups[key] = {
                "sort": (-(device["level"] or 0), not device["audited"], order, item.id),
                "station": name,
                "equipmentCode": item.equipment_code,
                "kpovNo": item.kpov_no,
                "kpovName": item.kpov_name,
                "checkContents": [],
                **device,
            }
        groups[key]["checkContents"].append(item.check_content)

    items = sorted(groups.values(), key=lambda g: g["sort"])
    return {
        "definitions": DEFINITIONS,
        "items": [{k: v for k, v in g.items() if k != "sort"} for g in items],
        "params": [row for _, row in sorted(params, key=lambda p: p[0])],
    }
