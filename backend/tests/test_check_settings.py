"""點檢項目設定：兩種項目各自維護、一起點檢；重新匯入以系統為準。"""

from __future__ import annotations

import datetime as dt
from types import SimpleNamespace

import pytest
from openpyxl import load_workbook

from app.models import FactCheckItem
from app.services import check_settings as cs
from app.services.check_monitor import due_this_shift, key_aliases, made_this_shift
from app.services.check_trend import check_trend
from app.services.site_settings import default_settings, line_models, station_code
from tests.test_check_param_items import PHOTO
from tests.test_rbac import ADMIN, _import, app_ctx  # noqa: F401
from tests.test_station_display import WJ2, _minimal_workbook

URL = "/api/v1/check-item-settings"
H = {"X-QCM-Dataset": WJ2}
UTC = dt.timezone.utc


@pytest.fixture
def line(app_ctx, tmp_path, monkeypatch):  # noqa: F811
    """WJ2 測試線：2 項 Level 3＋1 項設備參數，可選兩個機種。"""
    import app.services.site_settings as ss

    monkeypatch.setitem(ss._LINE_MODELS, WJ2, ("M1", "M2"))
    path = _minimal_workbook(tmp_path / f"{WJ2}-數據庫-1228.xlsx")
    wb = load_workbook(path)
    wb["高風險項點檢"].append(["CTP", "點膠", "塗覆速度", None, None, "塗覆速度在 60mm/s", "開線/班"])
    wb.save(path)
    su = app_ctx(ADMIN)
    assert _import(su, path, path.name).status_code == 200
    return SimpleNamespace(su=su, path=path, ctx=app_ctx)


def _get(line):
    return line.su.get(URL, headers=H).json()


def _body(item, **changes):
    return {
        "kind": item["kind"],
        "equipmentCode": item["equipmentCode"],
        "kpovNo": item["kpovNo"],
        "paramName": item["kpovName"] or "",
        "checkContent": item["checkContent"],
        "grade": item["grade"] or "",
        "frequency": item["frequency"],
        "shifts": item["shifts"],
        "models": item["models"],
        **changes,
    }


def _param(data):
    return next(i for i in data["items"] if i["kind"] == "param")


def _monitor(line):
    return line.su.get("/api/v1/check-monitor", headers=H).json()["items"]


def _shoot(line, item, **data):
    form = {"equipment_code": item["equipmentCode"], "check_content": item["checkContent"], **data}
    if item["kpovNo"]:
        form["kpov_no"] = item["kpovNo"]
    return line.su.post(
        "/api/v1/check-inspections",
        headers=H,
        data=form,
        files={"file": ("a.png", PHOTO, "image/png")},
    )


def test_import_fills_both_kinds(line):
    data = _get(line)
    assert sorted(i["kind"] for i in data["items"]) == ["level3", "level3", "param"]
    assert data["editable"] and data["models"] == ["M1", "M2"]
    assert data["shifts"] == ["日班", "夜班"]
    assert len(data["grades"]["param"]) == 2


def test_rename_keeps_records_and_reimport_does_not_bring_old_text_back(line):
    item = _param(_get(line))
    assert _shoot(line, item).status_code == 201
    new = "塗覆速度在 55～60mm/s"
    r = line.su.put(f"{URL}/{item['id']}", headers=H, json=_body(item, checkContent=new))
    assert r.status_code == 200, r.text
    row = next(i for i in _monitor(line) if i["id"] == item["id"])
    assert (row["checkContent"], row["lastResult"]) == (new, "ok")
    records = line.su.get("/api/v1/check-inspections", headers=H).json()
    assert records["items"][0]["checkContent"] == item["checkContent"]  # 紀錄保留當時的文字

    # Excel 還是舊文字，另外多了一項新的
    wb = load_workbook(line.path)
    wb["高風險項點檢"].append(["CTP", "點膠", "出膠路徑", None, None, "出膠路徑 730mm", "每日一次"])
    wb.save(line.path)
    report = _import(line.su, line.path, line.path.name)
    assert report.status_code == 200, report.text
    assert any("沿用 3 項，Excel 補進 1 項" in w for w in report.json()["report"]["warnings"])
    contents = [i["checkContent"] for i in _get(line)["items"]]
    assert new in contents and item["checkContent"] not in contents and "出膠路徑 730mm" in contents


def test_disable_then_enable(line):
    item = _param(_get(line))
    assert _shoot(line, item).status_code == 201
    off = line.su.put(f"{URL}/{item['id']}/active", headers=H, json={"active": False})
    assert off.status_code == 200 and not _param(off.json())["active"]
    assert item["id"] not in [i["id"] for i in _monitor(line)]
    assert _shoot(line, item).status_code == 404
    assert line.su.get("/api/v1/check-inspections", headers=H).json()["total"] == 1
    # 重新匯入不會把停用的打開
    assert _import(line.su, line.path, line.path.name).status_code == 200
    assert not _param(_get(line))["active"]
    line.su.put(f"{URL}/{item['id']}/active", headers=H, json={"active": True})
    assert item["id"] in [i["id"] for i in _monitor(line)]


def test_create_validation_and_permission(line):
    data = _get(line)
    level3 = next(i for i in data["items"] if i["kind"] == "level3")
    grade = data["grades"]["level3"][0]
    ok = _body(level3, checkContent="新增的點檢", grade=grade, frequency="每 2 小時")
    r = line.su.post(URL, headers=H, json=ok)
    assert r.status_code == 201, r.text
    made = next(i for i in r.json()["items"] if i["checkContent"] == "新增的點檢")
    assert (made["origin"], made["kpovName"]) == ("system", level3["kpovName"])
    assert line.su.post(URL, headers=H, json=ok).status_code == 409
    for bad in (
        {"kpovNo": None},
        {"kpovNo": "K99999"},
        {"equipmentCode": "NOPE"},
        {"checkContent": "  "},
        {"grade": "4級"},
        {"frequency": "偶爾"},
        {"shifts": ["大夜班"]},
        {"models": ["M9"]},
    ):
        r = line.su.post(URL, headers=H, json={**ok, "checkContent": "另一項", **bad})
        assert r.status_code == 422, (bad, r.text)
    # 別人先改過
    stale = _body(made, checkContent="改", updatedAt="2020-01-01T00:00:00+00:00")
    assert line.su.put(f"{URL}/{made['id']}", headers=H, json=stale).status_code == 409


def test_only_plant_managers_can_edit(line):
    login = {"username": "op1", "password": "op1-test-pass"}
    made = line.su.post(
        "/api/v1/users", json={**login, "displayName": "作業員", "role": "user", "plant": "WJ2"}
    )
    assert made.status_code == 201, made.text
    op = line.ctx(login)
    data = op.get(URL, headers=H).json()
    assert data["editable"] is False
    item = _param(data)
    assert op.put(f"{URL}/{item['id']}", headers=H, json=_body(item)).status_code == 403
    assert op.post(URL, headers=H, json=_body(item)).status_code == 403
    off = op.put(f"{URL}/{item['id']}/active", headers=H, json={"active": False})
    assert off.status_code == 403


def test_model_filters_photo_page_and_monitor(line):
    item = _param(_get(line))
    r = line.su.put(f"{URL}/{item['id']}", headers=H, json=_body(item, models=["M1"]))
    assert _param(r.json())["models"] == ["M1"]
    both = line.su.put(f"{URL}/{item['id']}", headers=H, json=_body(item, models=["M1", "M2"]))
    assert _param(both.json())["models"] == []  # 全選＝不限定
    line.su.put(f"{URL}/{item['id']}", headers=H, json=_body(item, models=["M1"]))

    def photo(model):
        q = {"station": item["station"], "model": model}
        rows = line.su.get("/api/v1/check-items", headers=H, params=q).json()["items"]
        return next((i for i in rows if i["id"] == item["id"]), None)

    assert photo("M2") is None
    assert photo("M1")["dueThisShift"] is True
    row = next(i for i in _monitor(line) if i["id"] == item["id"])
    assert row["dueThisShift"] is False and "M1" in row["skipReason"]
    assert _shoot(line, item, product_model="M2").status_code == 422
    assert _shoot(line, item, product_model="M9").status_code == 422
    assert _shoot(line, item, product_model="M1").status_code == 201
    row = next(i for i in _monitor(line) if i["id"] == item["id"])
    assert row["dueThisShift"] is True and row["lastResult"] == "ok"
    records = line.su.get("/api/v1/check-inspections", headers=H).json()["items"]
    assert records[0]["productModel"] == "M1"


def test_all_models_at_once(line):
    """選「全部」：各機種的項目一次列出；不限機種的照片記全部機種，限定的只記自己的。"""
    items = _get(line)["items"]
    param = _param({"items": items})
    free, other = (i for i in items if i["kind"] == "level3")
    for item, models in ((param, ["M1"]), (other, ["M2"])):
        r = line.su.put(f"{URL}/{item['id']}", headers=H, json=_body(item, models=models))
        assert r.status_code == 200
    for item in (param, other):
        q = {"station": item["station"], "model": "全部"}
        rows = line.su.get("/api/v1/check-items", headers=H, params=q).json()["items"]
        assert next(i for i in rows if i["id"] == item["id"])["dueThisShift"] is True

    def due():
        return {i["id"]: i["dueThisShift"] for i in _monitor(line)}

    assert _shoot(line, param, product_model="全部").status_code == 201
    assert due()[param["id"]] and not due()[other["id"]]  # 只限 M1 的照片不代表有做 M2
    assert _shoot(line, free, product_model="全部").status_code == 201
    assert due()[other["id"]]
    records = line.su.get("/api/v1/check-inspections", headers=H).json()["items"]
    assert [r["productModel"] for r in records] == ["M1、M2", "M1"]


# ── 計算規則 ──


def _item(**kw):
    base = dict(
        id=1, station="S", equipment_code="E", kpov_no="K", kpov_name="N", check_content="C",
        kpiv_control_level=None, frequency="每班一次", interval_hours=10,
        shifts=None, models=None, off_periods=None, old_rules=None, old_keys=None,
    )
    return SimpleNamespace(**{**base, **kw})


def _rec(at, content="C", model=None, status="ok"):
    return SimpleNamespace(
        equipment_code="E", kpov_no="K", check_content=content, status=status,
        inspected_at=at, product_model=model, photo_url="",
    )


DAY, NIGHT = (
    {"name": n, "first": n == "日班", "names": ["日班", "夜班"], "hours": 10} for n in ("日班", "夜班")
)


def test_shift_rules():
    assert due_this_shift(_item(), NIGHT)
    assert not due_this_shift(_item(shifts=["日班"]), NIGHT)
    daily = _item(frequency="每日一次", shifts=["夜班"])
    assert due_this_shift(daily, NIGHT) and not due_this_shift(daily, DAY)
    # 班別改名後對不到，當成全部班別
    assert due_this_shift(_item(shifts=["早班"]), NIGHT)
    assert made_this_shift(_item(), set()) and not made_this_shift(_item(models=["A"]), {"B"})


def _missed(items, records, now):
    settings = default_settings("X")
    settings.check_from, settings.off_weekdays = dt.date(2026, 1, 1), frozenset()
    return check_trend(items, records, 3, now=now, settings=settings)["totals"]["missed"]


# 廠區時間 12/28～12/30 各日班（08:00 起 10 小時）點過另一項，夜班沒開線
NOW = dt.datetime(2026, 12, 30, 11, tzinfo=UTC)
RUN = [dt.datetime(2026, 12, d, 2, tzinfo=UTC) for d in (28, 29, 30)]


def test_missed_by_model_period_and_old_rule():
    other = [_rec(at, "其他", model="A") for at in RUN]
    assert _missed([_item()], other, NOW) == 3
    assert _missed([_item(models=["A"])], other, NOW) == 3
    assert _missed([_item(models=["B"])], other, NOW) == 0  # 沒生產 B
    both = [_rec(at, "其他", model="A、B") for at in RUN]
    assert _missed([_item(models=["B"])], both, NOW) == 3
    assert _missed([_item(shifts=["夜班"])], other, NOW) == 0
    changed = dt.datetime(2026, 12, 29, 12, tzinfo=UTC).isoformat()  # 12/29 日班結束後
    assert _missed([_item(off_periods=[[None, changed]])], other, NOW) == 1  # 之後才新增
    assert _missed([_item(off_periods=[[changed, None]])], other, NOW) == 2  # 停用前的保留
    rule = {"until": changed, "frequency": "每班一次", "intervalHours": 10, "shifts": [], "models": []}
    assert _missed([_item(shifts=["夜班"], old_rules=[rule])], other, NOW) == 2


def test_old_text_counts_for_renamed_item():
    item = _item(check_content="新", old_keys=[["E", "K", "C"]])
    assert _missed([item], [_rec(at) for at in RUN], NOW) == 0
    # 又新增一項用回舊文字：舊文字的紀錄算新的那一項
    again = _item(id=2)
    assert key_aliases([item, again])[("E", "K", "C")] == ("E", "K", "C")


def test_pm1_station_and_models():
    settings = default_settings("WJ1-DCS-PM1")
    assert station_code(settings, "散熱膏塗布") == "OT00400010"
    assert station_code(settings, "沒有這站") is None
    assert line_models("WJ1-DCS-PM1") == ["3915102661", "3915102662"]
    assert line_models("WJ2-DCS-PM1") == []


def test_seed_missing_for_existing_database(line):
    """升級前就匯入的資料庫：啟動時帶入，重複啟動不會變多。"""
    from app import db
    from app.models import DatasetCheckItem

    with db.SessionLocal() as s:
        s.query(DatasetCheckItem).delete()
        s.commit()
        assert s.query(FactCheckItem).count() >= 3
        cs.seed_missing(s)
        cs.seed_missing(s)
        assert len(cs.dataset_items(s, WJ2)) == 3
