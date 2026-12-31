"""QCM_PURGE_LINES：啟動時一次性清除 WJ1～WJ8 的產線資料，帳號與全域設定保留。"""

from __future__ import annotations

import datetime as dt

import pytest
from sqlalchemy import func, select

from app.services.storage import get_storage, url_for
from tests.test_rbac import app_ctx  # noqa: F401  (fixture)

NOW = dt.datetime(2026, 12, 1, tzinfo=dt.timezone.utc)
PURGED = ("WJ1-DCS-PM1", "WJ8-DCS-PM1")
KEPT = "WJ10-DCS-PM1"


def _seed_line(s, dataset: str) -> list[str]:
    """替一條線在每個產線資料表放一筆，回傳它引用的照片 key。"""
    from app import models as m

    batch = m.ImportBatch(filename="x.xlsx", status="success", is_active=True, dataset=dataset)
    s.add(batch)
    s.flush()
    b = batch.id
    repair = m.FactRepair(batch_id=b)
    s.add(repair)
    s.flush()
    keys = [f"{d}/{dataset}.jpg" for d in ("checks", "level3", "measures", "stop-list")]
    for key in keys:
        get_storage().put(key, b"img")
    s.add_all(
        [
            m.FactLevelEvent(
                batch_id=b,
                kpov_no="K1",
                equipment_code="E1",
                event_type="DEGRADE",
                effective_at=NOW,
                small_y_method_after="a",
                small_y_score_after=1,
                big_y_method_after="a",
                big_y_score_after=1,
                level_after=1,
                transition="UNCHANGED",
                repair_id=repair.id,
            ),
            m.FactComplaint(batch_id=b),
            m.FactChangeRecord(batch_id=b, kind="PCN"),
            m.FactCheckItem(batch_id=b, check_content="c"),
            m.FactKpivParam(batch_id=b, param_name="p"),
            m.FactAlarm(batch_id=b, equipment_code="E1"),
            m.FactKpov(batch_id=b, station="s", kpov_name="k"),
            m.DimDetectionMethod(batch_id=b, method_name="m", score=1),
            m.DimEquipment(batch_id=b, equipment_code="E1"),
            m.DimErrorCode(batch_id=b, error_code="X"),
            m.CheckPhotoInspection(
                equipment_code="E1", check_content="c", photo_url=url_for(keys[0]), dataset=dataset
            ),
            m.Level3Photo(
                dataset=dataset,
                equipment_code="E1",
                kpov_no="K1",
                photo_url=url_for(keys[1]),
                uploaded_by="u",
            ),
            m.MeasurePhoto(
                dataset=dataset,
                kind="repair",
                record_key="r",
                slot="short",
                photo_url=url_for(keys[2]),
                uploaded_by="u",
            ),
            m.StopListItem(
                dataset=dataset,
                station="s",
                kpov_name="k",
                level=1,
                reason="r",
                photo_url=url_for(keys[3]),
                updated_at=NOW,
            ),
            m.CheckCountImport(
                dataset=dataset, equipment_code="E1", status="ok", inspected_at=NOW
            ),
            m.EightDEdit(dataset=dataset, kind="repair", record_key="r", updated_at=NOW),
            m.EightDEditLog(
                dataset=dataset, kind="repair", record_key="r", action="save", created_at=NOW
            ),
            m.DatasetSetting(dataset=dataset),
            m.DatasetCheckItem(dataset=dataset, kind="param", key_hash="h", check_content="c"),
            m.DatasetShiftVersion(dataset=dataset, effective_from=NOW.date(), shifts=[]),
            m.RiskSnapshot(dataset=dataset, week="2026-W48", taken_at=NOW, weights={}, items=[]),
            m.RiskJudgement(
                dataset=dataset,
                judged_by="u",
                a_key="a",
                b_key="b",
                a_factors={},
                b_factors={},
                choice="a",
            ),
            m.AgentRun(dataset=dataset, user_id=1, username="u", kind="question", model="x"),
        ]
    )
    s.commit()
    return keys


@pytest.fixture()
def seeded(app_ctx, monkeypatch):  # noqa: F811
    from app import models as m
    from app.db import SessionLocal

    monkeypatch.delenv("QCM_PURGE_LINES", raising=False)
    app_ctx()  # 啟動一次建立管理者
    with SessionLocal() as s:
        # 不帶入初始停線清單，表裡只放測試自己的資料
        s.query(m.StopListItem).delete()
        s.commit()
        keys = {d: _seed_line(s, d) for d in (*PURGED, KEPT)}
        s.add(m.RiskSetting(id=1, weights={"a": 1}))
        version = m.KpovMasterVersion(label="v", filename="f", row_count=1)
        s.add(version)
        s.flush()
        s.add(m.KpovMasterItem(version_id=version.id, kpov_no="K", kpov_name="n", search_text="n"))
        s.commit()
    get_storage().put("checks/orphan.jpg", b"img")
    return keys


def _snapshot() -> dict:
    """每張表的內容筆數；帳號另取完整內容（含密碼雜湊）。"""
    from app import models as m
    from app.db import Base, SessionLocal

    with SessionLocal() as s:
        counts = {
            t.name: s.scalar(select(func.count()).select_from(t))
            for t in Base.metadata.sorted_tables
        }
        counts["users"] = [tuple(r) for r in s.execute(select(m.User.__table__))]
    return counts


def _exists(key: str) -> bool:
    return get_storage().get(key) is not None


def _assert_purged(after: dict) -> None:
    from app.services.purge import BATCH_TABLES, DATASET_TABLES

    for model in (*BATCH_TABLES, *DATASET_TABLES):  # 只剩 WJ10 那一條線的一筆
        assert after[model.__tablename__] == 1, model.__tablename__


def test_every_table_is_classified():
    """新增資料表時要決定清除時刪或留。"""
    from app.db import Base
    from app.services.purge import BATCH_TABLES, DATASET_TABLES

    kept = {
        "app_user",
        "risk_setting",
        "kpov_master_version",
        "kpov_master_item",
        "equip_lib_version",
        "equip_kpiv_item",
        "equip_qc_item",
        "emergency_measure",
        "ar_device",
        "ar_inspection",
        "purge_log",
    }
    purged = {t.__tablename__ for t in (*BATCH_TABLES, *DATASET_TABLES)}
    assert not kept & purged
    assert kept | purged == set(Base.metadata.tables)


def test_unset_or_empty_does_nothing(seeded, app_ctx, monkeypatch):  # noqa: F811
    before = _snapshot()
    app_ctx()
    monkeypatch.setenv("QCM_PURGE_LINES", "  ")
    app_ctx()
    assert _snapshot() == before
    assert all(_exists(k) for keys in seeded.values() for k in keys)


def test_purge_once_keeps_users_config_and_new_data(seeded, app_ctx, monkeypatch, caplog):  # noqa: F811
    from app.db import SessionLocal

    before = _snapshot()
    monkeypatch.setenv("QCM_PURGE_LINES", "t-1")
    app_ctx()
    after = _snapshot()
    _assert_purged(after)
    assert after["users"] == before["users"] and after["users"]
    for name in ("risk_setting", "kpov_master_version", "kpov_master_item"):
        assert after[name] == before[name] == 1
    assert after["purge_log"] == 1
    assert not any(_exists(k) for d in PURGED for k in seeded[d])
    assert all(_exists(k) for k in seeded[KEPT]) and _exists("checks/orphan.jpg")
    assert "照片已刪 8 張，失敗 0 張，殘留 0 張" in caplog.text

    with SessionLocal() as s:
        new_keys = _seed_line(s, PURGED[0])
    again = _snapshot()
    app_ctx()  # 同一個代號：不再清
    assert _snapshot() == again
    assert all(_exists(k) for k in new_keys)

    monkeypatch.setenv("QCM_PURGE_LINES", "t-2")  # 換代號才會再清一次
    app_ctx()
    _assert_purged(_snapshot())


def test_stop_list_not_reseeded(app_ctx, monkeypatch):  # noqa: F811
    monkeypatch.delenv("QCM_PURGE_LINES", raising=False)
    app_ctx()
    assert _snapshot()["stop_list_item"] == 10  # 沒清過：照常帶入初始清單
    monkeypatch.setenv("QCM_PURGE_LINES", "t-1")
    app_ctx()
    assert _snapshot()["stop_list_item"] == 0
    monkeypatch.delenv("QCM_PURGE_LINES")
    app_ctx()  # 拿掉變數後重啟也不會帶回來
    assert _snapshot()["stop_list_item"] == 0


def test_failure_rolls_back_and_is_not_recorded(seeded, app_ctx, monkeypatch):  # noqa: F811
    from app.db import SessionLocal
    from app.services import purge

    before = _snapshot()
    monkeypatch.setenv("QCM_PURGE_LINES", "t-1")
    real = purge._delete_rows

    def boom(session):
        real(session)  # 全部刪完、還沒 commit 時出錯
        raise RuntimeError("boom")

    monkeypatch.setattr(purge, "_delete_rows", boom)
    with SessionLocal() as s, pytest.raises(RuntimeError):
        purge.purge_lines(s)
    assert _snapshot() == before
    assert all(_exists(k) for keys in seeded.values() for k in keys)

    monkeypatch.setattr(purge, "_delete_rows", real)
    app_ctx()  # 下次啟動重做
    _assert_purged(_snapshot())


def test_storage_error_does_not_stop_startup(seeded, app_ctx, monkeypatch, caplog):  # noqa: F811
    from app.services import purge

    calls = []

    def fail(*_args):
        calls.append(1)
        raise OSError("storage down")

    monkeypatch.setattr(type(get_storage()), "delete", fail)
    monkeypatch.setenv("QCM_PURGE_LINES", "t-1")
    assert app_ctx().get("/health").status_code == 200
    _assert_purged(_snapshot())
    assert "殘留 8 張" in caplog.text
    assert len(calls) == purge.MAX_STORAGE_FAILURES
