"""結構遷移測試 — create_all 不會修改既有表，遷移必須補上。"""

from __future__ import annotations

import pathlib
import sqlite3

import pytest

# v3 只以數據庫-1019 為準（不再相容 1008／1011／raw_data 的測試）
DATA = pathlib.Path(__file__).resolve().parent.parent.parent / "數據庫-1019.xlsx"
RAW = DATA

OLD_SCHEMA = """
CREATE TABLE import_batch (
  id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL, imported_at DATETIME NOT NULL,
  imported_by TEXT, row_counts JSON NOT NULL, status VARCHAR(16) NOT NULL, error_log JSON,
  is_active BOOLEAN NOT NULL);
CREATE TABLE fact_kpov (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id INTEGER NOT NULL,
  spu_seq TEXT, spu_edms TEXT, process_category TEXT, process_nature TEXT, attribute TEXT,
  attribute1 TEXT, process_unit_zh TEXT, process_unit_en TEXT, station TEXT NOT NULL,
  category TEXT, kpov_name TEXT NOT NULL, kpov_no TEXT, alarm_code TEXT,
  equipment_code TEXT NOT NULL, small_y_score SMALLINT, big_y_score SMALLINT,
  cc_sc_reason TEXT, level_source TEXT, level_baseline SMALLINT, level_mismatch BOOLEAN NOT NULL,
  CONSTRAINT uq_kpov_equipment UNIQUE (batch_id, kpov_no, equipment_code));
"""


@pytest.mark.skipif(not RAW.exists(), reason="數據庫-1019.xlsx 不存在")
def test_old_schema_is_migrated_and_op_rows_import(tmp_path):
    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.executescript(OLD_SCHEMA)
    con.commit()
    con.close()

    from sqlalchemy import create_engine, inspect

    from app.migrations import ensure_schema

    engine = create_engine(f"sqlite:///{db}", future=True)

    applied = ensure_schema(engine)
    assert applied, "舊 schema 必須被偵測並遷移"

    columns = {c["name"]: c for c in inspect(engine).get_columns("fact_kpov")}
    assert columns["equipment_code"]["nullable"] is True

    names = {c.get("name") for c in inspect(engine).get_unique_constraints("fact_kpov")}
    assert "uq_kpov_identity" in names
    assert "uq_kpov_equipment" not in names

    # 冪等：再跑一次不應有任何動作
    assert ensure_schema(engine) == []


def test_measure_photo_slots_are_widened(tmp_path):
    """v2.42 的 measure_photo 只收 short／long；升級後收 basic、action，舊照片和索引留著。"""
    db = tmp_path / "old.db"
    con = sqlite3.connect(db)
    con.executescript(
        """
        CREATE TABLE measure_photo (
          id INTEGER NOT NULL, dataset TEXT NOT NULL, kind VARCHAR(16) NOT NULL,
          record_key TEXT NOT NULL, slot VARCHAR(8) NOT NULL, photo_url TEXT NOT NULL,
          uploaded_by TEXT NOT NULL, uploaded_at DATETIME NOT NULL, PRIMARY KEY (id),
          CONSTRAINT ck_measure_photo_kind CHECK (kind IN ('repair','complaint')),
          CONSTRAINT ck_measure_photo_slot CHECK (slot IN ('short','long')));
        CREATE INDEX ix_measure_photo_record ON measure_photo (dataset, kind, record_key);
        INSERT INTO measure_photo VALUES
          (7, 'WJ1-DCS-PM1', 'repair', 'A|K|E', 'short', '/u', 'op', '2026-12-01 00:00:00');
        """
    )
    con.commit()
    con.close()

    from sqlalchemy import create_engine

    from app.migrations import _widen_photo_slots

    engine = create_engine(f"sqlite:///{db.as_posix()}")
    assert _widen_photo_slots(engine)
    assert _widen_photo_slots(engine) == []
    engine.dispose()
    insert = "INSERT INTO measure_photo VALUES (?, 'd', ?, 'k', ?, '/u', 'op', '2026-12-01')"
    con = sqlite3.connect(db)
    assert con.execute("SELECT id, slot FROM measure_photo").fetchall() == [(7, "short")]
    con.execute(insert, (8, "repair", "basic"))
    con.execute(insert, (9, "complaint", "action"))
    for bad in (("repair", "other"), ("other", "basic")):
        with pytest.raises(sqlite3.IntegrityError):
            con.execute(insert, (10, *bad))
    names = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
    assert "ix_measure_photo_record" in names
    con.close()
