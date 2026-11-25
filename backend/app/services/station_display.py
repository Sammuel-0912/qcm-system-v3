"""站別的顯示名稱與順序（v2.25，spec §30）。

站別清單一律由該資料集生效批次的 KPOV 庫產生（設備代碼區分站，順序＝KPOV 庫列序），
各廠匯入自己的表就看到自己的站。現場名稱與順序由「產線設定」決定（services/site_settings.py，
管理者在網頁維護；PM1 沒存過設定時用現場確認的預設）。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FactKpov
from .site_settings import SiteSettings, get_settings, order_stations


def station_order(session: Session, batch_id: int) -> list[tuple[str, str]]:
    """（設備代碼, KPOV 庫站名），依 KPOV 數據庫第一次出現的順序（不套用對調）。"""
    seen: dict[str, str] = {}
    for code, station in session.execute(
        select(FactKpov.equipment_code, FactKpov.station)
        .where(FactKpov.batch_id == batch_id)
        .order_by(FactKpov.id)
    ):
        if code and code not in seen:
            seen[code] = station
    return list(seen.items())


def station_list(
    session: Session, batch_id: int, dataset: str | None, settings: SiteSettings | None = None
) -> list[dict]:
    """該批次的站別清單：設備代碼、KPOV 庫站名、
    顯示名稱、屬性（CTP／OP），已依產線設定排好順序。
    """
    settings = settings or get_settings(session, dataset)
    seen: dict[str, dict] = {}
    for code, station, attribute in session.execute(
        select(FactKpov.equipment_code, FactKpov.station, FactKpov.attribute1)
        .where(FactKpov.batch_id == batch_id)
        .order_by(FactKpov.id)
    ):
        if code and code not in seen:
            seen[code] = {
                "equipmentCode": code,
                "station": station,
                "attribute": attribute or "UNKNOWN",
            }
    for item in seen.values():
        item["displayName"] = settings.station_names.get(item["equipmentCode"]) or item["station"]
    return order_stations(list(seen.values()), settings)
