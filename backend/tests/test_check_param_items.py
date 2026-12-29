"""高風險項點檢的設備參數列沒有 KPOV 編號，也要收為點檢項目（v2.61，spec §65）。"""

from __future__ import annotations

from openpyxl import load_workbook

from tests.test_rbac import ADMIN, _import, app_ctx  # noqa: F401  (app_ctx 為 fixture)
from tests.test_station_display import WJ2, _minimal_workbook

PHOTO = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
    b"\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01\r\n-\xb4"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


def test_items_without_kpov_no_are_imported_and_checkable(app_ctx, tmp_path):
    path = _minimal_workbook(tmp_path / f"{WJ2}-數據庫-1228.xlsx")
    wb = load_workbook(path)
    ws = wb["高風險項點檢"]
    ws.append(["CTP", "點膠", "塗覆速度", None, None, "塗覆速度在 60mm/s", "開線/班"])
    ws.append([None, None, None, None, None, "只有內容的備註列", None])
    wb.save(path)

    su = app_ctx(ADMIN)
    report = _import(su, path, path.name)
    assert report.status_code == 200, report.text
    assert any("第 5 列沒有 KPOV 編號" in w for w in report.json()["report"]["warnings"])

    headers = {"X-QCM-Dataset": WJ2}
    items = su.get("/api/v1/check-monitor", headers=headers).json()["items"]
    assert len(items) == 3
    item = next(i for i in items if i["checkContent"] == "塗覆速度在 60mm/s")
    assert (item["equipmentCode"], item["kpovNo"], item["kpovName"]) == (
        "OT20000002",
        None,
        "塗覆速度",
    )

    done = su.post(
        "/api/v1/check-inspections",
        headers=headers,
        data={"equipment_code": "OT20000002", "check_content": item["checkContent"]},
        files={"file": ("a.png", PHOTO, "image/png")},
    )
    assert done.status_code == 201, done.text
    items = su.get("/api/v1/check-monitor", headers=headers).json()["items"]
    assert next(i for i in items if i["id"] == item["id"])["lastResult"] == "ok"
