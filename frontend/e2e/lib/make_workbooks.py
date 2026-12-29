"""產生 WJ1～WJ8 的假數據庫 Excel（內容全部是編的），給 run.mjs 使用。

用法：python -X utf8 make_workbooks.py <backend 目錄> <輸出目錄>
會用 backend/tests/prodsim/workbook.py 的 build()，檔名為 WJn-SIM-L1-數據庫-1229.xlsx。
"""

import datetime as dt
import io
import os
import sys

backend, out = sys.argv[1], sys.argv[2]
sys.path.insert(0, backend)
os.makedirs(out, exist_ok=True)

import openpyxl  # noqa: E402
from tests.prodsim.workbook import PLANTS, build, dataset_of  # noqa: E402

def at_2000(content: bytes) -> bytes:
    """修護報表的測試時間全部改成當天（或前一天，避免落在未來）的 20:00，給測試 8 用。"""
    wb = openpyxl.load_workbook(io.BytesIO(content))
    now = dt.datetime.now()
    for row in wb["修護報表"].iter_rows(min_row=2):
        when = row[1].value.replace(hour=20, minute=0, second=0, microsecond=0)
        row[1].value = when if when < now else when - dt.timedelta(days=1)
    out_io = io.BytesIO()
    wb.save(out_io)
    return out_io.getvalue()


for plant in PLANTS:
    path = os.path.join(out, f"{dataset_of(plant)}-數據庫-1229.xlsx")
    content = build(plant)
    with open(path, "wb") as f:
        f.write(at_2000(content) if plant == "WJ7" else content)
    print(path)
