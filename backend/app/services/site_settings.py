"""產線設定（v2.25 第二階段，spec §30）：每個資料集（一條線）各自的班別、點檢起算日、不生產星期、
站別顯示。

- 沒有存過設定的線用系統預設：班別＝config.CHECK_SHIFTS、起算日＝QCM_CHECK_MISSED_FROM、
  不生產星期＝QCM_CHECK_OFF_WEEKDAYS；站名＝KPOV 庫站名、順序＝KPOV 庫列序。
  PM1（WJ1-DCS-PM1）另有現場確認的站名與站序對調（v2.23／v2.24），作為它的預設。
- 班別帶生效日（DatasetShiftVersion）：某一天用「生效日不晚於那天」的最新一版；
  沒有版本或那天早於第一版時用系統預設班別。
- 時區仍是整個系統一個值（QCM_SITE_UTC_OFFSET）：完成期限、匯入點檢數量等都依它換算廠區日期。
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import CHECK_MISSED_FROM, CHECK_OFF_WEEKDAYS, CHECK_SHIFTS
from ..importer.mapping import PM1_DATASET
from ..models import DatasetSetting, DatasetShiftVersion
from .auth import base_key

# 匯出報表用的班別名稱（使用者慣稱白班）；首頁仍顯示「日班」
DEFAULT_EXPORT_NAMES = {"日班": "白班"}
MAX_SHIFTS = 4


@dataclass(frozen=True)
class Shift:
    name: str
    start_minute: int  # 廠區時間，從 00:00 起算的分鐘
    hours: float
    export_name: str

    @property
    def start_text(self) -> str:
        return f"{self.start_minute // 60:02d}:{self.start_minute % 60:02d}"

    def as_dict(self) -> dict:
        return {
            "name": self.name,
            "start": self.start_text,
            "hours": self.hours,
            "exportName": self.export_name,
        }


DEFAULT_SHIFTS: tuple[Shift, ...] = tuple(
    Shift(name, hour * 60, float(length), DEFAULT_EXPORT_NAMES.get(name, name))
    for name, hour, length in CHECK_SHIFTS
)

# PM1 現場確認的站名與站序（原本寫死在前端 layoutConfig.ts）；存過設定後以存的為準
_PM1_STATION_NAMES = {
    "OT00420112": "鎖PWB板機1",
    "OT00420110": "鎖螺柱",
    "OT00420118": "鎖電感",
    "OT00420104": "鎖銅排",
    "OT00420105": "鎖保險絲",
    "OT00420108": "鎖軟銅排2",
    "OT00420114": "鎖上蓋1",
    "OT00420115": "鎖上蓋2",
    "OT00420102": "輔綫自動鎖付",
    "OT00400010": "散熱膏塗布",
    "A0001": "插線/理線",
    "A0002": "固定散熱片（人工二）",
    "A0003": "鎖後蓋（人工三）",
    "A0004": "固定銅排/ 電感（人工四）",
    "A0005": "固定保險絲/軟銅排（人工五）",
    "A0006": "軟銅排1（人工六）",
    "A0007": "固定絕緣片/PWB板",
    "A0008": "鎖PWB板（人工八）",
}
# 拍照點檢要先選的機種；沒列到的線不分機種（總覽的機種選單在前端 ScopeFilter.tsx，要一起改）
_LINE_MODELS: dict[str, tuple[str, ...]] = {PM1_DATASET: ("3915102661", "3915102662")}
# v2.23：鎖銅排 ↔ 鎖電感依現場順序對調（v2.24 起鎖保險絲／鎖軟銅排2 不再對調）
_PM1_ORDER_SWAPS = (("OT00420104", "OT00420118"),)


@dataclass
class SiteSettings:
    dataset: str | None
    check_from: dt.date
    off_weekdays: frozenset[int]
    # (生效日, 班別)，依生效日由舊到新；系統預設班別不在其中
    shift_versions: list[tuple[dt.date, tuple[Shift, ...]]] = field(default_factory=list)
    station_names: dict[str, str] = field(default_factory=dict)
    station_order: list[str] | None = None  # 存過的明確順序
    order_swaps: tuple[tuple[str, str], ...] = ()  # 只有沒存過設定的 PM1 用
    stored: bool = False
    updated_by: str | None = None
    updated_at: dt.datetime | None = None

    def shifts_on(self, day: dt.date) -> tuple[Shift, ...]:
        """某個廠區日期開班時適用的班別。"""
        current = DEFAULT_SHIFTS
        for effective_from, shifts in self.shift_versions:
            if effective_from <= day:
                current = shifts
            else:
                break
        return current

    def export_name(self, name: str) -> str:
        for _, shifts in [(None, DEFAULT_SHIFTS), *self.shift_versions]:
            for shift in shifts:
                if shift.name == name:
                    return shift.export_name
        return name


def line_models(dataset: str | None) -> list[str]:
    return list(_LINE_MODELS.get(base_key(dataset).upper(), ()))


ALL_MODELS = "全部"  # 拍照點檢的機種選單：這條線的機種同時生產


def picked_models(dataset: str | None, model: str | None) -> list[str]:
    """拍照頁選的機種；選「全部」＝這條線所有機種。"""
    if model == ALL_MODELS:
        return line_models(dataset)
    return [model] if model else []


def join_models(models: list[str]) -> str | None:
    """點檢紀錄的機種欄位；一次點檢多個機種時用「、」隔開。"""
    return "、".join(models) or None


def split_models(text: str | None) -> set[str]:
    return {m for m in (text or "").split("、") if m}


def station_code(settings: SiteSettings, name: str | None) -> str | None:
    """現場名稱 -> 設備代碼；同名的站有兩個以上就不猜。"""
    codes = [c for c, n in settings.station_names.items() if n == (name or "").strip()]
    return codes[0] if len(codes) == 1 else None


def default_settings(dataset: str | None = None) -> SiteSettings:
    pm1 = base_key(dataset).upper() == PM1_DATASET
    return SiteSettings(
        dataset=dataset,
        check_from=CHECK_MISSED_FROM,
        off_weekdays=frozenset(CHECK_OFF_WEEKDAYS),
        station_names=dict(_PM1_STATION_NAMES) if pm1 else {},
        order_swaps=_PM1_ORDER_SWAPS if pm1 else (),
    )


def parse_shifts(raw: list) -> tuple[Shift, ...]:
    """存檔／API 的班別清單 -> Shift；格式不合丟 ValueError（訊息直接給使用者看）。"""
    if not isinstance(raw, list) or not raw:
        raise ValueError("至少要有一個班別")
    if len(raw) > MAX_SHIFTS:
        raise ValueError(f"班別最多 {MAX_SHIFTS} 個")
    shifts: list[Shift] = []
    for i, item in enumerate(raw, 1):
        name = str((item or {}).get("name") or "").strip()
        if not name:
            raise ValueError(f"第 {i} 個班別沒有名稱")
        match = re.fullmatch(r"(\d{1,2}):(\d{2})", str(item.get("start") or "").strip())
        if not match or int(match.group(1)) > 23 or int(match.group(2)) > 59:
            raise ValueError(f"班別「{name}」的開始時間要寫成 HH:MM（例：08:00）")
        try:
            hours = float(item.get("hours"))
        except (TypeError, ValueError):
            raise ValueError(f"班別「{name}」的時數要填數字") from None
        if not 0.5 <= hours <= 24:
            raise ValueError(f"班別「{name}」的時數要在 0.5～24 小時之間")
        export = str(item.get("exportName") or "").strip() or name
        shifts.append(Shift(name, int(match.group(1)) * 60 + int(match.group(2)), hours, export))
    if len({s.name for s in shifts}) != len(shifts):
        raise ValueError("班別名稱不可重複")
    shifts.sort(key=lambda s: s.start_minute)
    # 一天 24 小時內不可重疊（最後一班可跨午夜，但不能蓋到隔天第一班）
    for a, b in zip(shifts, [*shifts[1:], None]):
        end = a.start_minute + a.hours * 60
        next_start = b.start_minute if b is not None else shifts[0].start_minute + 24 * 60
        if end > next_start:
            following = b.name if b is not None else f"隔天的{shifts[0].name}"
            raise ValueError(f"班別「{a.name}」與「{following}」時間重疊")
    return tuple(shifts)


def get_settings(session: Session, dataset: str | None) -> SiteSettings:
    settings = default_settings(dataset)
    if not dataset:
        return settings
    row = session.get(DatasetSetting, dataset)
    if row is not None:
        settings.stored = True
        if row.check_from:
            settings.check_from = row.check_from
        if row.off_weekdays is not None:
            settings.off_weekdays = frozenset(int(d) for d in row.off_weekdays)
        settings.station_names = dict(row.station_names or {})
        settings.station_order = list(row.station_order) if row.station_order else None
        settings.order_swaps = ()
        settings.updated_by, settings.updated_at = row.updated_by, row.updated_at
    for version in session.scalars(
        select(DatasetShiftVersion)
        .where(DatasetShiftVersion.dataset == dataset)
        .order_by(DatasetShiftVersion.effective_from)
    ):
        settings.shift_versions.append((version.effective_from, parse_shifts(version.shifts)))
    return settings


def order_stations(stations: list[dict], settings: SiteSettings) -> list[dict]:
    """stations 已是 KPOV 庫列序；
    套用存過的順序（沒列到的站排在後面，維持原順序）或 PM1 預設對調。
    """
    out = list(stations)
    if settings.station_order:
        rank = {code: i for i, code in enumerate(settings.station_order)}
        return sorted(out, key=lambda s: rank.get(s["equipmentCode"], len(rank)))
    for a, b in settings.order_swaps:
        i = next((n for n, s in enumerate(out) if s["equipmentCode"] == a), None)
        j = next((n for n, s in enumerate(out) if s["equipmentCode"] == b), None)
        if i is not None and j is not None:
            out[i], out[j] = out[j], out[i]
    return out
