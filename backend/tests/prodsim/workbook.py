"""產生各廠的假數據庫 Excel：內容全部是編的，可以放進版控。"""

from __future__ import annotations

import datetime as dt
import io
import random

from openpyxl import Workbook

from app.importer.mapping import DETECTION_DICTIONARY

METHODS = [name for name, _ in DETECTION_DICTIONARY]
PLANTS = [f"WJ{n}" for n in range(1, 9)]


def dataset_of(plant: str) -> str:
    return f"{plant}-SIM-L1"


def equipment_code(plant: str, station: int) -> str:
    # 各廠刻意用相同的設備代碼：現場就是這樣，最容易測出資料混在一起
    return f"OT{station:08d}"


def build(plant: str, *, stations=12, kpovs=120, repairs=300, alarms=2000, seed=0) -> bytes:
    rnd = random.Random(f"{plant}-{seed}")
    now = dt.datetime.now().replace(microsecond=0)
    wb = Workbook()
    ws = wb.active
    ws.title = "設備對應參考"
    ws.append(["站別", "屬性", "設備名稱", "設備ID"])
    for s in range(stations):
        ws.append([f"自動{s}", "CTP", f"{plant}站{s}", equipment_code(plant, s)])

    ws = wb.create_sheet("KPOV-by 站")
    ws.append(["屬性1", "站別", "KPOV", "KPOV 编号", "設備ID", "小y偵測度", "大Y偵測度"])
    items = []
    for k in range(kpovs):
        s = k % stations
        items.append((s, f"K{k:05d}"))
        ws.append(
            ["CTP", f"{plant}站{s}", f"不良項{k}", f"K{k:05d}", equipment_code(plant, s),
             rnd.randint(1, 10), rnd.randint(1, 10)]
        )

    ws = wb.create_sheet("修護報表")
    ws.append(["序號", "測試時間", "站別", "設備ID", "KPOV 编号", "不良描述", "小y偵測方式", "大y偵測方式"])
    for r in range(repairs):
        s, no = rnd.choice(items)
        when = now - dt.timedelta(minutes=rnd.randint(60, 300 * 1440))
        ws.append([f"{plant}SN{r:06d}", when, f"{plant}站{s}", equipment_code(plant, s), no,
                   "模擬不良", rnd.choice(METHODS), rnd.choice(METHODS)])

    ws = wb.create_sheet("高風險項點檢")
    ws.append([])
    ws.append(["屬性1", "站別", "KPOV", "KPOV 编号", "設備ID", "KPIV(x) 點檢內容", "點檢頻率"])
    for k in range(24):
        s, no = items[k]
        ws.append(["CTP", f"{plant}站{s}", f"不良項{k}", no, equipment_code(plant, s),
                   f"點檢內容{k}", "巡檢: 2h/次"])

    ws = wb.create_sheet("鎖附設備告警")
    ws.append(["日期", "設備代碼", "當次停頓時間", "停頓代碼", "報警內容"])
    for _ in range(alarms):
        when = now - dt.timedelta(minutes=rnd.randint(60, 60 * 1440))
        ws.append([when.strftime("%Y-%m"), equipment_code(plant, rnd.randrange(stations)), when, "E01", "模擬告警"])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
