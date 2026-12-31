"""資料模型 — 對應 spec.md §5。

ENUM 以 String + CheckConstraint 實作，確保 SQLite 與 PostgreSQL 行為一致。
"""

from __future__ import annotations

import datetime as dt

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

# PCN（v2.19）：PCN 紀錄的「切入後」偵測度也計入等級，生效時間 = 切入時間
EVENT_TYPES = ("DEGRADE", "IMPROVE", "PCN")
TRANSITIONS = ("ESCALATED", "IMPROVED", "UNCHANGED")
BATCH_STATUSES = ("pending", "success", "failed")


def _pk() -> Mapped[int]:
    return mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True
    )


class ImportBatch(Base):
    __tablename__ = "import_batch"
    __table_args__ = (CheckConstraint(f"status IN {BATCH_STATUSES}", name="ck_batch_status"),)

    id: Mapped[int] = _pk()
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    imported_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
    imported_by: Mapped[str | None] = mapped_column(Text)
    row_counts: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    error_log: Mapped[dict | None] = mapped_column(JSON)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # RBAC（spec §15）：資料集＝一條線的資料，由檔名 WJ<1-8>-<產品廠>-<線別>-數據庫-<MMDD> 解析。
    # 每個 dataset 各自只有一個生效批次；舊資料補為 WJ1-DCS-PM1。
    plant: Mapped[str | None] = mapped_column(String(8))
    factory: Mapped[str | None] = mapped_column(Text)
    line_code: Mapped[str | None] = mapped_column(Text)
    dataset: Mapped[str | None] = mapped_column(Text, index=True)
    data_date: Mapped[str | None] = mapped_column(String(8))


# manager（管理層）v2.39 加入；既有資料庫的檢查條件由 migrations._widen_user_roles 放寬
USER_ROLES = ("super_admin", "manager", "plant_admin", "user")


class User(Base):
    """系統帳號（spec §15 RBAC）。super_admin 不屬於任何廠（plant 為空）。"""

    __tablename__ = "app_user"
    __table_args__ = (CheckConstraint(f"role IN {USER_ROLES}", name="ck_user_role"),)

    id: Mapped[int] = _pk()
    username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    plant: Mapped[str | None] = mapped_column(String(8))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # 停用、重設密碼時遞增，舊的 JWT 立即失效
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
    last_login_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class DimDetectionMethod(Base):
    """偵測方式 ↔ 偵測度分數字典（spec.md §2.5）。"""

    __tablename__ = "dim_detection_method"
    __table_args__ = (CheckConstraint("score BETWEEN 1 AND 10", name="ck_detection_score"),)

    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), primary_key=True
    )
    method_name: Mapped[str] = mapped_column(Text, primary_key=True)
    score: Mapped[int] = mapped_column(SmallInteger, nullable=False)


class DimEquipment(Base):
    __tablename__ = "dim_equipment"

    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), primary_key=True
    )
    equipment_code: Mapped[str] = mapped_column(Text, primary_key=True)
    equipment_key: Mapped[str | None] = mapped_column(Text)
    production_area: Mapped[str | None] = mapped_column(Text)
    line: Mapped[str | None] = mapped_column(Text)
    model_code: Mapped[str | None] = mapped_column(Text)
    model_desc: Mapped[str | None] = mapped_column(Text)
    equipment_desc: Mapped[str | None] = mapped_column(Text)


class DimErrorCode(Base):
    __tablename__ = "dim_error_code"

    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), primary_key=True
    )
    error_code: Mapped[str] = mapped_column(Text, primary_key=True)
    alert_category: Mapped[str | None] = mapped_column(Text)
    error_content: Mapped[str | None] = mapped_column(Text)
    breakdown_zh: Mapped[str | None] = mapped_column(Text)
    breakdown_en: Mapped[str | None] = mapped_column(Text)
    module_name: Mapped[str | None] = mapped_column(Text)
    io_signal: Mapped[str | None] = mapped_column(Text)
    component_code: Mapped[str | None] = mapped_column(Text)


class FactKpov(Base):
    """KPOV 基準（spec.md §5.2）。level_baseline 永不因事件變動。"""

    __tablename__ = "fact_kpov"
    __table_args__ = (
        # OP 站沒有設備代碼，且 KPOV 編號會跨站重複（K00001 同時出現在 OP 鎖後蓋與 CTP 各站），
        # 站別本身也不唯一（「鎖銅排」同時是 CTP 站與 OP 站），
        # 因此唯一鍵必須是 屬性1 + 站別 + KPOV 編號。
        UniqueConstraint("batch_id", "attribute1", "station", "kpov_no", name="uq_kpov_identity"),
        Index("ix_kpov_station_level", "batch_id", "attribute1", "station", "level_baseline"),
        Index("ix_kpov_equipment", "batch_id", "equipment_code"),
    )

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    spu_seq: Mapped[str | None] = mapped_column(Text)
    spu_edms: Mapped[str | None] = mapped_column(Text)
    process_category: Mapped[str | None] = mapped_column(Text)
    process_nature: Mapped[str | None] = mapped_column(Text)
    attribute: Mapped[str | None] = mapped_column(Text)
    attribute1: Mapped[str | None] = mapped_column(Text)
    process_unit_zh: Mapped[str | None] = mapped_column(Text)
    process_unit_en: Mapped[str | None] = mapped_column(Text)
    station: Mapped[str] = mapped_column(Text, nullable=False)
    # 新版 KPOV 庫的第一個「站別」欄：站位（輔線 / 自動1 / 人工1 …）
    station_group: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(Text)
    kpov_name: Mapped[str] = mapped_column(Text, nullable=False)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    alarm_code: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str | None] = mapped_column(Text)  # OP 站無設備
    small_y_score: Mapped[int | None] = mapped_column(SmallInteger)
    big_y_score: Mapped[int | None] = mapped_column(SmallInteger)
    cc_sc_reason: Mapped[str | None] = mapped_column(Text)
    level_source: Mapped[str | None] = mapped_column(Text)
    level_baseline: Mapped[int | None] = mapped_column(SmallInteger)
    level_mismatch: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class FactAlarm(Base):
    __tablename__ = "fact_alarm"
    __table_args__ = (
        Index("ix_alarm_equipment_time", "batch_id", "equipment_code", "stop_start_at"),
    )

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    period: Mapped[str | None] = mapped_column(Text)
    region: Mapped[str | None] = mapped_column(Text)
    site: Mapped[str | None] = mapped_column(Text)
    production_area: Mapped[str | None] = mapped_column(Text)
    line: Mapped[str | None] = mapped_column(Text)
    model_code: Mapped[str | None] = mapped_column(Text)
    model_desc: Mapped[str | None] = mapped_column(Text)
    model_desc_en: Mapped[str | None] = mapped_column(Text)
    product_category: Mapped[str | None] = mapped_column(Text)
    process_unit: Mapped[str | None] = mapped_column(Text)
    shared_equipment: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str] = mapped_column(Text, nullable=False)
    equipment_desc: Mapped[str | None] = mapped_column(Text)
    prev_start_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    stop_start_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    stop_end_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    tbs_min: Mapped[float | None] = mapped_column(Numeric(12, 2))
    downtime_min: Mapped[float | None] = mapped_column(Numeric(12, 2))
    stop_code: Mapped[str | None] = mapped_column(Text)
    stop_duration_min: Mapped[float | None] = mapped_column(Numeric(12, 2))
    breakdown_desc: Mapped[str | None] = mapped_column(Text)
    alarm_subcategory: Mapped[str | None] = mapped_column(Text)
    alarm_content: Mapped[str | None] = mapped_column(Text)
    # 鎖附 / 塗覆 / legacy（舊版單一告警表）
    source: Mapped[str | None] = mapped_column(Text)
    kpov_name: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    serial_no: Mapped[str | None] = mapped_column(Text)


class FactRepair(Base):
    __tablename__ = "fact_repair"

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    month: Mapped[str | None] = mapped_column(Text)
    serial_no: Mapped[str | None] = mapped_column(Text)
    product_model: Mapped[str | None] = mapped_column(Text)
    work_order: Mapped[str | None] = mapped_column(Text)
    line: Mapped[str | None] = mapped_column(Text)
    team: Mapped[str | None] = mapped_column(Text)
    tested_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    defect_desc: Mapped[str | None] = mapped_column(Text)
    product_defect_desc: Mapped[str | None] = mapped_column(Text)
    repair_part_location: Mapped[str | None] = mapped_column(Text)
    responsibility: Mapped[str | None] = mapped_column(Text)
    defect_cause: Mapped[str | None] = mapped_column(Text)
    sub_category: Mapped[str | None] = mapped_column(Text)
    technician: Mapped[str | None] = mapped_column(Text)
    repaired_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    countermeasure: Mapped[str | None] = mapped_column(Text)
    responsible_dept: Mapped[str | None] = mapped_column(Text)
    remark: Mapped[str | None] = mapped_column(Text)
    # v2.48：不良代碼、產品不良代碼（系統新增時填；修護報表日後加同名欄位時自動匯入）
    defect_code: Mapped[str | None] = mapped_column(Text)
    product_defect_code: Mapped[str | None] = mapped_column(Text)
    station: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    # 「變化後」
    small_y_method_after: Mapped[str | None] = mapped_column(Text)
    big_y_method_after: Mapped[str | None] = mapped_column(Text)
    improvement: Mapped[str | None] = mapped_column(Text)
    # 長期措施：預留，修護報表日後加「長期措施」欄時自動匯入
    long_term_measure: Mapped[str | None] = mapped_column(Text)
    # 「提升後」
    small_y_method_improved: Mapped[str | None] = mapped_column(Text)
    big_y_method_improved: Mapped[str | None] = mapped_column(Text)
    # 來源 Excel 若新增「改善生效日」欄位則填入（spec.md REQ-LIFE-04 / D-03）
    improvement_effective_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # 1019 版起：緊急措施（措施表「緊急措施」欄）
    emergency_measure: Mapped[str | None] = mapped_column(Text)
    emergency_measure_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # 1019 版起：8D 區塊（與客訴報表同結構，欄位加 d8_ 前綴；見 mapping.EIGHT_D_COLUMNS）
    d8_process_unit: Mapped[str | None] = mapped_column(Text)
    d8_big_y_item_before: Mapped[str | None] = mapped_column(Text)
    d8_big_y_method_before: Mapped[str | None] = mapped_column(Text)
    d8_big_y_score_before: Mapped[int | None] = mapped_column(SmallInteger)
    d8_product_kpov: Mapped[str | None] = mapped_column(Text)
    d8_small_y_method_before: Mapped[str | None] = mapped_column(Text)
    d8_small_y_score_before: Mapped[int | None] = mapped_column(SmallInteger)
    d8_level_before: Mapped[int | None] = mapped_column(SmallInteger)
    d8_kpiv_factor_before: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_foolproof_before: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_foolproof_desc_before: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_monitor_before: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_monitor_desc_before: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_level_before: Mapped[str | None] = mapped_column(Text)
    d8_cause_occur: Mapped[str | None] = mapped_column(Text)
    d8_cause_escape: Mapped[str | None] = mapped_column(Text)
    # 原因分析的風險欄位（v2.49，只在系統上填）
    d8_risk_check: Mapped[str | None] = mapped_column(Text)
    d8_risk_verdict: Mapped[str | None] = mapped_column(Text)
    d8_risk_range: Mapped[str | None] = mapped_column(Text)
    d8_product_qty: Mapped[int | None] = mapped_column(Integer)
    d8_risk_assessment: Mapped[str | None] = mapped_column(Text)
    d8_risk_action: Mapped[str | None] = mapped_column(Text)
    d8_risk_done_text: Mapped[str | None] = mapped_column(Text)
    d8_mgmt_verdict: Mapped[str | None] = mapped_column(Text)
    d8_mgmt_measure: Mapped[str | None] = mapped_column(Text)
    d8_tech_ccsc_interception: Mapped[str | None] = mapped_column(Text)
    d8_tech_kpov_design_elimination: Mapped[str | None] = mapped_column(Text)
    d8_tech_kpov_interception: Mapped[str | None] = mapped_column(Text)
    d8_tech_kpiv_foolproof: Mapped[str | None] = mapped_column(Text)
    d8_tech_kpiv_smart: Mapped[str | None] = mapped_column(Text)
    d8_countermeasure: Mapped[str | None] = mapped_column(Text)
    d8_owner: Mapped[str | None] = mapped_column(Text)
    d8_planned_text: Mapped[str | None] = mapped_column(Text)
    d8_done_text: Mapped[str | None] = mapped_column(Text)
    d8_effectiveness: Mapped[str | None] = mapped_column(Text)
    d8_product_kpov_after: Mapped[str | None] = mapped_column(Text)
    d8_small_y_method_after: Mapped[str | None] = mapped_column(Text)
    d8_small_y_score_after: Mapped[int | None] = mapped_column(SmallInteger)
    d8_big_y_item_after: Mapped[str | None] = mapped_column(Text)
    d8_big_y_method_after: Mapped[str | None] = mapped_column(Text)
    d8_big_y_score_after: Mapped[int | None] = mapped_column(SmallInteger)
    d8_level_after: Mapped[int | None] = mapped_column(SmallInteger)
    d8_kpiv_factor_after: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_foolproof_after: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_foolproof_desc_after: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_monitor_after: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_monitor_desc_after: Mapped[str | None] = mapped_column(Text)
    d8_kpiv_level_after: Mapped[str | None] = mapped_column(Text)
    d8_verdict: Mapped[str | None] = mapped_column(Text)
    d8_planned_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    d8_done_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # v2.37：匯入當下 Excel 的 8D 原值（無前綴欄位名）；系統修改（EightDEdit）蓋在 d8_* 上，還原時用這份
    eight_d_source: Mapped[dict | None] = mapped_column(JSON)
    # v2.38：系統新增的紀錄（spec §43）；origin 為 None 視為 Excel 匯入
    origin: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str | None] = mapped_column(Text)
    created_by_name: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # Excel 也出現同一筆、使用者還沒決定時，存 Excel 那一列；prefer=system 表示之後都以系統為主
    excel_pending: Mapped[dict | None] = mapped_column(JSON)
    prefer: Mapped[str | None] = mapped_column(Text)

    events: Mapped[list["FactLevelEvent"]] = relationship(back_populates="repair")


class FactLevelEvent(Base):
    """等級異動帳本（spec.md §5.3）。只增不改。"""

    __tablename__ = "fact_level_event"
    __table_args__ = (
        UniqueConstraint(
            "batch_id",
            "repair_serial",
            "kpov_no",
            "equipment_code",
            "event_type",
            name="uq_level_event_idempotent",
        ),
        Index("ix_level_event_target", "batch_id", "kpov_no", "equipment_code", "effective_at"),
        CheckConstraint(f"event_type IN {EVENT_TYPES}", name="ck_event_type"),
        CheckConstraint(f"transition IN {TRANSITIONS}", name="ck_transition"),
    )

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )

    kpov_no: Mapped[str] = mapped_column(Text, nullable=False)
    equipment_code: Mapped[str] = mapped_column(Text, nullable=False)

    event_type: Mapped[str] = mapped_column(String(16), nullable=False)
    effective_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    small_y_method_before: Mapped[str | None] = mapped_column(Text)
    small_y_score_before: Mapped[int | None] = mapped_column(SmallInteger)
    big_y_method_before: Mapped[str | None] = mapped_column(Text)
    big_y_score_before: Mapped[int | None] = mapped_column(SmallInteger)
    level_before: Mapped[int | None] = mapped_column(SmallInteger)

    small_y_method_after: Mapped[str] = mapped_column(Text, nullable=False)
    small_y_score_after: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    big_y_method_after: Mapped[str] = mapped_column(Text, nullable=False)
    big_y_score_after: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    level_after: Mapped[int] = mapped_column(SmallInteger, nullable=False)

    transition: Mapped[str] = mapped_column(String(16), nullable=False)

    repair_id: Mapped[int | None] = mapped_column(ForeignKey("fact_repair.id"))
    repair_serial: Mapped[str | None] = mapped_column(Text)
    defect_desc: Mapped[str | None] = mapped_column(Text)
    improvement: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)

    repair: Mapped[FactRepair | None] = relationship(back_populates="events")


class FactComplaint(Base):
    """客訴報表（8D）。只供顯示與追蹤，不產生等級異動事件。

    以（設備代碼, KPOV 編號）對到 KPOV 庫；來源未填時以（製程單元, 產品KPOV）呈現並標示未對應。
    """

    __tablename__ = "fact_complaint"
    __table_args__ = (Index("ix_complaint_target", "batch_id", "kpov_no", "equipment_code"),)

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    seq: Mapped[int | None] = mapped_column(Integer)
    # v2.17：序號欄改填產品序號（13 碼英數，例 IOV25C75081W0）時存這裡；填數字流水號時仍存 seq
    serial_no: Mapped[str | None] = mapped_column(Text)
    report_no: Mapped[str | None] = mapped_column(Text)  # 8D 編號
    site: Mapped[str | None] = mapped_column(Text)
    plant: Mapped[str | None] = mapped_column(Text)
    complained_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    customer: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(Text)
    item: Mapped[str | None] = mapped_column(Text)  # 客訴項目
    process_unit: Mapped[str | None] = mapped_column(Text)
    # 改善前盤查
    big_y_item_before: Mapped[str | None] = mapped_column(Text)
    big_y_method_before: Mapped[str | None] = mapped_column(Text)
    big_y_score_before: Mapped[int | None] = mapped_column(SmallInteger)
    product_kpov: Mapped[str | None] = mapped_column(Text)
    small_y_method_before: Mapped[str | None] = mapped_column(Text)
    small_y_score_before: Mapped[int | None] = mapped_column(SmallInteger)
    level_before: Mapped[int | None] = mapped_column(SmallInteger)
    cause_occur: Mapped[str | None] = mapped_column(Text)
    cause_escape: Mapped[str | None] = mapped_column(Text)
    # 原因分析的風險欄位（v2.49，只在系統上填）
    risk_check: Mapped[str | None] = mapped_column(Text)
    risk_verdict: Mapped[str | None] = mapped_column(Text)
    risk_range: Mapped[str | None] = mapped_column(Text)
    product_qty: Mapped[int | None] = mapped_column(Integer)
    risk_assessment: Mapped[str | None] = mapped_column(Text)
    risk_action: Mapped[str | None] = mapped_column(Text)
    risk_done_text: Mapped[str | None] = mapped_column(Text)
    # 改善對策
    countermeasure: Mapped[str | None] = mapped_column(Text)
    owner: Mapped[str | None] = mapped_column(Text)
    planned_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    done_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    planned_text: Mapped[str | None] = mapped_column(
        Text
    )  # 原文（可能多項，例：1.2026/11/3 2.2026/7/30）
    done_text: Mapped[str | None] = mapped_column(Text)
    effectiveness: Mapped[str | None] = mapped_column(Text)
    # 改善後盤查
    small_y_method_after: Mapped[str | None] = mapped_column(Text)
    small_y_score_after: Mapped[int | None] = mapped_column(SmallInteger)
    big_y_method_after: Mapped[str | None] = mapped_column(Text)
    big_y_score_after: Mapped[int | None] = mapped_column(SmallInteger)
    level_after: Mapped[int | None] = mapped_column(SmallInteger)
    verdict: Mapped[str | None] = mapped_column(Text)
    # 改善對策的措施層別（客訴報表 Z–AE 欄；有填內容即視為採用該措施）
    mgmt_measure: Mapped[str | None] = mapped_column(Text)
    tech_ccsc_interception: Mapped[str | None] = mapped_column(Text)
    tech_kpov_design_elimination: Mapped[str | None] = mapped_column(Text)
    tech_kpov_interception: Mapped[str | None] = mapped_column(Text)
    tech_kpiv_foolproof: Mapped[str | None] = mapped_column(Text)
    tech_kpiv_smart: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    # 1019 版起：8D 區塊補齊的欄位、緊急措施與改善措施／改善時間（長期措施）
    kpiv_factor_before: Mapped[str | None] = mapped_column(Text)
    kpiv_foolproof_before: Mapped[str | None] = mapped_column(Text)
    kpiv_foolproof_desc_before: Mapped[str | None] = mapped_column(Text)
    kpiv_monitor_before: Mapped[str | None] = mapped_column(Text)
    kpiv_monitor_desc_before: Mapped[str | None] = mapped_column(Text)
    kpiv_level_before: Mapped[str | None] = mapped_column(Text)
    mgmt_verdict: Mapped[str | None] = mapped_column(Text)
    product_kpov_after: Mapped[str | None] = mapped_column(Text)
    big_y_item_after: Mapped[str | None] = mapped_column(Text)
    kpiv_factor_after: Mapped[str | None] = mapped_column(Text)
    kpiv_foolproof_after: Mapped[str | None] = mapped_column(Text)
    kpiv_foolproof_desc_after: Mapped[str | None] = mapped_column(Text)
    kpiv_monitor_after: Mapped[str | None] = mapped_column(Text)
    kpiv_monitor_desc_after: Mapped[str | None] = mapped_column(Text)
    kpiv_level_after: Mapped[str | None] = mapped_column(Text)
    emergency_measure: Mapped[str | None] = mapped_column(Text)
    emergency_measure_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    improvement: Mapped[str | None] = mapped_column(Text)
    improvement_effective_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # v2.37：匯入當下 Excel 的 8D 原值；系統修改（EightDEdit）蓋在 8D 欄位上，還原時用這份
    eight_d_source: Mapped[dict | None] = mapped_column(JSON)
    # v2.38：系統新增的紀錄（spec §43）；origin 為 None 視為 Excel 匯入
    origin: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str | None] = mapped_column(Text)
    created_by_name: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # Excel 也出現同一筆、使用者還沒決定時，存 Excel 那一列；prefer=system 表示之後都以系統為主
    excel_pending: Mapped[dict | None] = mapped_column(JSON)
    prefer: Mapped[str | None] = mapped_column(Text)


CHANGE_KINDS = ("PCN", "ECN")


class FactChangeRecord(Base):
    """PCN / ECN 變更紀錄。只供 KPOV 時間軸顯示，不參與等級計算。

    偵測欄位刻意存成文字：PCN 填的是分數（7），ECN 可能填偵測方式名稱。
    ECN 的影響站別、設備ID 常為 NA，代表全廠適用。
    """

    __tablename__ = "fact_change_record"
    __table_args__ = (
        CheckConstraint(f"kind IN {CHANGE_KINDS}", name="ck_change_kind"),
        Index("ix_change_target", "batch_id", "kpov_no", "equipment_code"),
    )

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    effective_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    ecn_no: Mapped[str | None] = mapped_column(Text)
    content: Mapped[str | None] = mapped_column(Text)
    station: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str | None] = mapped_column(Text)
    kpov_name: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    small_y_before: Mapped[str | None] = mapped_column(Text)
    big_y_before: Mapped[str | None] = mapped_column(Text)
    level_before: Mapped[str | None] = mapped_column(Text)
    small_y_after: Mapped[str | None] = mapped_column(Text)
    big_y_after: Mapped[str | None] = mapped_column(Text)
    level_after: Mapped[str | None] = mapped_column(Text)


class FactCheckItem(Base):
    """高風險項（Level 3）點檢項目，來源為「高風險項點檢」工作表。

    點檢結果不存這裡：AR 點檢紀錄是連續累積的營運資料，以
    (設備代碼, KPOV 編號, 點檢內容) 自然鍵對到這裡的項目，跨批次不斷裂。
    """

    __tablename__ = "fact_check_item"
    __table_args__ = (Index("ix_check_item_equipment", "batch_id", "equipment_code"),)

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    station: Mapped[str | None] = mapped_column(Text)
    attribute1: Mapped[str | None] = mapped_column(Text)
    kpov_name: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str | None] = mapped_column(Text)
    small_y_score: Mapped[int | None] = mapped_column(SmallInteger)
    big_y_score: Mapped[int | None] = mapped_column(SmallInteger)
    level_source: Mapped[str | None] = mapped_column(Text)
    check_content: Mapped[str] = mapped_column(Text, nullable=False)
    # 1019 版起：KPIV(x) 管控等級，例「A: 防呆防錯+智能」「B: 防呆防錯+人工」
    kpiv_control_level: Mapped[str | None] = mapped_column(Text)
    frequency: Mapped[str | None] = mapped_column(Text)
    interval_hours: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=2)


class FactKpivParam(Base):
    """設備參數（KPIV）管理分級盤查，來源為「KPIV 參數管理」工作表（v2.34，spec §39）。

    level 為 1～5 級，越高代表參數越沒有管理；
    和品控力 Level 0～3、KPIV 管控等級 A～E 是不同的東西。
    """

    __tablename__ = "fact_kpiv_param"
    __table_args__ = (
        Index("ix_kpiv_param_equipment", "batch_id", "equipment_code"),
        CheckConstraint("level BETWEEN 1 AND 5", name="ck_kpiv_param_level"),
    )

    id: Mapped[int] = _pk()
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("import_batch.id", ondelete="CASCADE"), nullable=False
    )
    spu: Mapped[str | None] = mapped_column(Text)
    station: Mapped[str | None] = mapped_column(Text)
    equipment_name: Mapped[str | None] = mapped_column(Text)
    # 盤查表沒填設備編號時以站名補上；對不到則為空
    equipment_code: Mapped[str | None] = mapped_column(Text)
    param_name: Mapped[str] = mapped_column(Text, nullable=False)
    level: Mapped[int | None] = mapped_column(SmallInteger)  # 空白或看不懂為 NULL（未判定）
    level_source: Mapped[str | None] = mapped_column(Text)
    remark: Mapped[str | None] = mapped_column(Text)


# ---------------------------------------------------------------------------
# AR 設備點檢（整合自 webXR-test，見 ar-integration-spec.md §6）
# ---------------------------------------------------------------------------

AR_STATUSES = ("ok", "warn")


class ArDevice(Base):
    """AR marker 對應的設備。

    刻意不掛 batch_id：品控力的維度表是批次式的（每次匯入 Excel 建新批次），
    AR 的設備與點檢紀錄則是連續累積的營運資料，不隨匯入批次更替。
    """

    __tablename__ = "ar_device"
    __table_args__ = (CheckConstraint("marker_id BETWEEN 0 AND 63", name="ck_ar_marker_range"),)

    # AR.js 3x3 barcode marker，有效值 0~63
    marker_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    work_instruction: Mapped[str | None] = mapped_column(Text)
    image_url: Mapped[str | None] = mapped_column(Text)  # 相對路徑，例 /api/ar/uploads/x.jpg

    # 橋接品控力設備主檔。刻意「不」建外鍵：dim_equipment 的主鍵是
    # (batch_id, equipment_code)，每次匯入都會產生新的一組；建外鍵會把 AR 設備
    # 綁死在某個匯入批次上，下次匯入就斷裂。查詢時 join 當前 active 批次即可。
    equipment_code: Mapped[str | None] = mapped_column(Text)

    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )

    inspections: Mapped[list["ArInspection"]] = relationship(
        back_populates="device", cascade="all, delete-orphan"
    )


class ArInspection(Base):
    """一次點檢紀錄。"""

    __tablename__ = "ar_inspection"
    __table_args__ = (
        CheckConstraint(f"status IN {AR_STATUSES}", name="ck_ar_status"),
        Index("ix_ar_inspection_device_time", "marker_id", "inspected_at"),
    )

    id: Mapped[int] = _pk()
    marker_id: Mapped[int] = mapped_column(
        ForeignKey("ar_device.marker_id", ondelete="CASCADE"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(8), nullable=False)
    inspected_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
    # 逐項點檢（高風險項點檢）：以自然鍵對到 fact_check_item；三者皆空 = 整台設備點檢
    equipment_code: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    check_content: Mapped[str | None] = mapped_column(Text)

    device: Mapped[ArDevice] = relationship(back_populates="inspections")


class CheckPhotoInspection(Base):
    """拍照點檢：上傳照片即視為完成一次高風險項點檢（免掃 AR marker）。

    不併入 ar_inspection：該表的 marker_id 是 NOT NULL 外鍵，拍照點檢沒有 marker。
    與 ar_inspection 的逐項紀錄一樣，以 (設備代碼, KPOV 編號, 點檢內容) 自然鍵對到
    fact_check_item，跨匯入批次不斷裂。
    """

    __tablename__ = "check_photo_inspection"
    __table_args__ = (
        CheckConstraint(f"status IN {AR_STATUSES}", name="ck_check_photo_status"),
        Index("ix_check_photo_item_time", "equipment_code", "inspected_at"),
    )

    id: Mapped[int] = _pk()
    equipment_code: Mapped[str] = mapped_column(Text, nullable=False)
    # 呼叫端傳來的設備名稱（v2.47，選填）：只留存，不用來比對點檢項目
    equipment_name: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    check_content: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(8), nullable=False, default="ok")
    note: Mapped[str | None] = mapped_column(Text)
    photo_url: Mapped[str] = mapped_column(Text, nullable=False)
    # 拍照前選的機種，選「全部」時記多個、用「、」隔開；沒有機種的線與舊紀錄為空
    product_model: Mapped[str | None] = mapped_column(Text)
    # 所屬資料集（一條線）；不同廠可能有相同的設備代碼
    dataset: Mapped[str | None] = mapped_column(Text)
    inspected_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
    # 緊急措施（v2.15）：點檢後由工程師在點檢看板補填，可修改；記錄最後修改人與時間
    emergency_measure: Mapped[str | None] = mapped_column(Text)
    emergency_measure_by: Mapped[str | None] = mapped_column(Text)
    emergency_measure_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class CheckCountImport(Base):
    """匯入的歷史點檢結果（spec §19）：只用來累加點檢看板站別卡片的正常／異常次數，
    不出現在點檢紀錄。

    重新部署後拍照點檢紀錄會歸零，由最高權限管理者把舊系統匯出的點檢紀錄 Excel 匯入補回數量。
    以（資料集, 設備代碼, 點檢內容, 點檢時間）去重：同一份檔案重複匯入、
    或與系統內的拍照點檢重疊都不會重算。
    """

    __tablename__ = "check_count_import"
    __table_args__ = (
        CheckConstraint(f"status IN {AR_STATUSES}", name="ck_check_count_import_status"),
        UniqueConstraint(
            "dataset",
            "equipment_code",
            "check_content",
            "inspected_at",
            name="uq_check_count_import_row",
        ),
    )

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    equipment_code: Mapped[str] = mapped_column(Text, nullable=False)
    station: Mapped[str | None] = mapped_column(Text)
    check_content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(8), nullable=False)
    inspected_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    source: Mapped[str | None] = mapped_column(Text)  # 匯入的檔名
    imported_by: Mapped[str | None] = mapped_column(Text)
    imported_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )


SOLUTION_TYPES = ("technical", "management")
TECH_TARGETS = ("KPOV", "KPIV")


class Level3Photo(Base):
    """Level 3 管理頁的不良圖片（spec §38），每個項目一張。

    不掛 batch_id：這是使用者上傳的資料，重新匯入 Excel 不可洗掉。
    以（線別, 設備代碼, KPOV 編號）自然鍵對到 fact_kpov。
    """

    __tablename__ = "level3_photo"
    __table_args__ = (
        UniqueConstraint("dataset", "equipment_code", "kpov_no", name="uq_level3_photo_item"),
    )

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False)
    equipment_code: Mapped[str] = mapped_column(Text, nullable=False)
    kpov_no: Mapped[str] = mapped_column(Text, nullable=False)
    photo_url: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    uploaded_by: Mapped[str] = mapped_column(Text, nullable=False)
    uploaded_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )


class EmergencyMeasure(Base):
    """高風險異動的緊急措施分類（使用者在等級異動總覽填寫）。

    不掛 batch_id：這是使用者輸入的資料，重新匯入 Excel 不可洗掉。
    以（維修序號, KPOV 編號, 設備代碼）自然鍵對到修護報表的那一筆維修。
    技術解／管理解二選一；技術解再分 KPOV（設計消除、設備攔截）或 KPIV（防呆防錯、智能監控）。
    """

    __tablename__ = "emergency_measure"
    __table_args__ = (
        UniqueConstraint(
            "repair_serial", "kpov_no", "equipment_code", name="uq_emergency_measure_target"
        ),
        CheckConstraint(f"solution_type IN {SOLUTION_TYPES}", name="ck_emergency_solution_type"),
        CheckConstraint(
            f"tech_target IS NULL OR tech_target IN {TECH_TARGETS}",
            name="ck_emergency_tech_target",
        ),
    )

    id: Mapped[int] = _pk()
    repair_serial: Mapped[str] = mapped_column(Text, nullable=False)
    kpov_no: Mapped[str] = mapped_column(Text, nullable=False)
    equipment_code: Mapped[str] = mapped_column(Text, nullable=False)
    solution_type: Mapped[str] = mapped_column(String(16), nullable=False)
    tech_target: Mapped[str | None] = mapped_column(String(8))
    design_elimination: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    equipment_interception: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    foolproof: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    smart_monitoring: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    management_note: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: dt.datetime.now(dt.timezone.utc),
        onupdate=lambda: dt.datetime.now(dt.timezone.utc),
    )


class DatasetSetting(Base):
    """產線設定（v2.25 第二階段，spec §30）：每個資料集（一條線）各自的點檢看板設定與站別顯示。

    不掛 batch_id：使用者在網頁維護的設定，重新匯入 Excel 不可洗掉。沒有這筆時用系統預設
    （config 的環境變數；PM1 另有現場確認的站名與站序，見 services/site_settings.py）。
    班別另存 dataset_shift_version（帶生效日）。
    """

    __tablename__ = "dataset_setting"

    dataset: Mapped[str] = mapped_column(Text, primary_key=True)
    check_from: Mapped[dt.date | None] = mapped_column(Date)  # 點檢看板起算日
    off_weekdays: Mapped[list | None] = mapped_column(JSON)  # 不生產的星期（0＝週一 … 6＝週日）
    station_names: Mapped[dict | None] = mapped_column(
        JSON
    )  # 設備代碼 -> 現場名稱（與 KPOV 庫站名不同才存）
    station_order: Mapped[list | None] = mapped_column(JSON)  # 設備代碼的顯示順序
    updated_by: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class DatasetCheckItem(Base):
    """高風險項目點檢的項目設定：每條線各自一份，在「高風險項參數設定」頁維護。

    不掛 batch_id：第一次匯入時由 Excel 帶入，之後以系統為準，重新匯入只補系統沒有的項目
    （services/check_settings.py）。
    kind：level3＝Level 3 高風險項目（有 KPOV 編號）；param＝設備參數 4、5 級（沒有 KPOV 編號）。
    點檢紀錄以（設備, KPOV, 點檢內容）對應；內容改過時舊的對應鍵留在 old_keys，舊紀錄不會斷。
    """

    __tablename__ = "dataset_check_item"
    __table_args__ = (
        CheckConstraint("kind IN ('level3', 'param')", name="ck_dataset_check_item_kind"),
        UniqueConstraint("dataset", "key_hash", name="uq_dataset_check_item"),
    )

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    station: Mapped[str | None] = mapped_column(Text)
    attribute1: Mapped[str | None] = mapped_column(Text)
    equipment_code: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    kpov_name: Mapped[str | None] = mapped_column(Text)  # param 為參數名稱（例：塗覆速度）
    level_source: Mapped[str | None] = mapped_column(Text)
    check_content: Mapped[str] = mapped_column(Text, nullable=False)
    kpiv_control_level: Mapped[str | None] = mapped_column(Text)
    frequency: Mapped[str | None] = mapped_column(Text)
    interval_hours: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=2)
    shifts: Mapped[list | None] = mapped_column(JSON)  # 適用班別名稱；空＝全部班別
    models: Mapped[list | None] = mapped_column(JSON)  # 適用機種；空＝全部機種
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # 不用點檢的期間 [[起, 訖], ...]（UTC ISO；起 null＝新增之前，訖 null＝停用到現在）
    off_periods: Mapped[list | None] = mapped_column(JSON)
    # 改過的頻率／班別／機種 [{"until": ISO, ...}]：已結束的班沿用當時的設定，不回頭重算漏點檢
    old_rules: Mapped[list | None] = mapped_column(JSON)
    old_keys: Mapped[list | None] = mapped_column(JSON)  # 以前的 [設備, KPOV, 點檢內容]
    origin: Mapped[str] = mapped_column(String(8), nullable=False, default="excel")
    updated_by: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class DatasetShiftVersion(Base):
    """班別設定的一個版本：effective_from（廠區日期）起生效，到下一個版本為止。

    改班別時新增一版而不是覆蓋，生效日前的點檢時段與漏點檢統計沿用舊班別（使用者選 B）。
    沒有任何版本時用 config.CHECK_SHIFTS。
    """

    __tablename__ = "dataset_shift_version"
    __table_args__ = (UniqueConstraint("dataset", "effective_from", name="uq_shift_version"),)

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    effective_from: Mapped[dt.date] = mapped_column(Date, nullable=False)
    # [{"name": "日班", "start": "08:00", "hours": 10, "exportName": "白班"}, ...]
    shifts: Mapped[list] = mapped_column(JSON, nullable=False)
    created_by: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )


# ---------------------------------------------------------------------------
# 風險優先分數（v2.28，spec §33）
# ---------------------------------------------------------------------------

RISK_CHOICES = ("a", "b")


class RiskSetting(Base):
    """風險優先分數的權重：全廠共用一套（id 固定為 1）。
    沒有這筆時用 services/risk.DEFAULT_WEIGHTS。

    不掛 batch_id：主管在網頁維護的設定，重新匯入 Excel 不可洗掉。
    """

    __tablename__ = "risk_setting"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    weights: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_by: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class RiskSnapshot(Base):
    """每週清單快照（REQ-RISK-07）：每條線每週一份，存當時的權重與每個 Level 2／3 KPOV 的計分明細。

    第二階段以「之後 30 天實際出事」回測權重時，用這份快照還原當時的清單。
    """

    __tablename__ = "risk_snapshot"
    __table_args__ = (UniqueConstraint("dataset", "week", name="uq_risk_snapshot_week"),)

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    week: Mapped[str] = mapped_column(String(10), nullable=False)  # 廠區日期的 ISO 週，例 2026-W48
    taken_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    batch_id: Mapped[int | None] = mapped_column(Integer)
    weights: Mapped[dict] = mapped_column(JSON, nullable=False)
    items: Mapped[list] = mapped_column(JSON, nullable=False)


class RiskJudgement(Base):
    """主管成對比較（REQ-RISK-09）：A、B 兩個 KPOV 哪個該先處理。

    存下判斷當時兩邊的計分因子，之後資料變了，網格搜尋仍以當時看到的內容校準權重。
    """

    __tablename__ = "risk_judgement"
    __table_args__ = (CheckConstraint(f"choice IN {RISK_CHOICES}", name="ck_risk_choice"),)

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    judged_by: Mapped[str] = mapped_column(Text, nullable=False)
    judged_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
    a_key: Mapped[str] = mapped_column(Text, nullable=False)
    b_key: Mapped[str] = mapped_column(Text, nullable=False)
    a_factors: Mapped[dict] = mapped_column(JSON, nullable=False)
    b_factors: Mapped[dict] = mapped_column(JSON, nullable=False)
    choice: Mapped[str] = mapped_column(String(1), nullable=False)


class AgentRun(Base):
    """AI 風險助理（試用）的一次執行（REQ-AGT-06，spec §35）。

    steps 逐筆記下模型要求的工具呼叫：名稱、參數、是否被白名單拒絕、回傳摘要與耗時；
    verification 為回答中數字與工具回傳值的比對結果（L1）。
    """

    __tablename__ = "agent_run"

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    username: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # weekly_explain／question
    question: Mapped[str | None] = mapped_column(Text)
    # running／done／failed／stopped_limit
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="running")
    answer: Mapped[str | None] = mapped_column(Text)
    steps: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    verification: Mapped[dict | None] = mapped_column(JSON)
    model: Mapped[str] = mapped_column(Text, nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
    finished_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


# ---------------------------------------------------------------------------
# KPOV 字典（v2.31，spec §36）
# ---------------------------------------------------------------------------


class KpovMasterVersion(Base):
    """KPOV 總表的一次匯入。全公司共用一份，同時只有一個生效版本，舊版本保留。

    不掛 batch_id：各廠重新匯入數據庫 Excel 不影響字典。
    """

    __tablename__ = "kpov_master_version"

    id: Mapped[int] = _pk()
    label: Mapped[str] = mapped_column(Text, nullable=False)  # 從檔名取，例：20260806 F00
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False)
    diff_summary: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    imported_by: Mapped[str | None] = mapped_column(Text)
    imported_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )


class KpovMasterItem(Base):
    """KPOV 字典的一個編號（總表 A～L 欄）。

    總表沒有站別、設備ID、偵測度，算不出 Level；各線的 Level 仍以 fact_kpov 為準。
    """

    __tablename__ = "kpov_master_item"
    __table_args__ = (UniqueConstraint("version_id", "kpov_no", name="uq_kpov_master_no"),)

    id: Mapped[int] = _pk()
    version_id: Mapped[int] = mapped_column(
        ForeignKey("kpov_master_version.id", ondelete="CASCADE"), nullable=False
    )
    kpov_no: Mapped[str] = mapped_column(Text, nullable=False)
    kpov_name: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str | None] = mapped_column(Text)
    spu_seq: Mapped[str | None] = mapped_column(Text)
    spu_edms: Mapped[str | None] = mapped_column(Text)
    process_category: Mapped[str | None] = mapped_column(Text)
    process_nature: Mapped[str | None] = mapped_column(Text)
    attribute: Mapped[str | None] = mapped_column(Text)
    attribute1: Mapped[str | None] = mapped_column(Text)
    process_unit_zh: Mapped[str | None] = mapped_column(Text)
    process_unit_cn: Mapped[str | None] = mapped_column(Text)
    process_unit_en: Mapped[str | None] = mapped_column(Text)
    # 可搜尋欄位折疊簡繁後以換行相接（services/zh_fold.fold），換行讓關鍵字不會跨欄比對到
    search_text: Mapped[str] = mapped_column(Text, nullable=False)


# ---------------------------------------------------------------------------
# 設備參數等級庫（v2.36，spec §41）
# ---------------------------------------------------------------------------


class EquipLibVersion(Base):
    """設備參數等級庫的一次匯入：kind=kpiv（KPIV 參數管理分級盤查）或 qc（設備庫盤點）。

    各廠各 kind 同時只有一個生效版本；上傳新檔整份取代，舊版本保留作為紀錄。
    不掛 batch_id：重新匯入各線數據庫 Excel 不影響這裡。
    """

    __tablename__ = "equip_lib_version"
    __table_args__ = (CheckConstraint("kind IN ('kpiv', 'qc')", name="ck_equip_lib_kind"),)

    id: Mapped[int] = _pk()
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    plant: Mapped[str] = mapped_column(String(8), nullable=False)
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False)
    warnings: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    imported_by: Mapped[str | None] = mapped_column(Text)
    imported_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )


class EquipKpivItem(Base):
    """KPIV 參數管理分級盤查的一列（一個設備參數）。grade 為 1～5，看不懂為 None（未判定）。"""

    __tablename__ = "equip_kpiv_item"

    id: Mapped[int] = _pk()
    version_id: Mapped[int] = mapped_column(
        ForeignKey("equip_lib_version.id", ondelete="CASCADE"), nullable=False, index=True
    )
    row_no: Mapped[int] = mapped_column(Integer, nullable=False)
    product_factory: Mapped[str | None] = mapped_column(Text)
    line: Mapped[str | None] = mapped_column(Text)
    spu: Mapped[str | None] = mapped_column(Text)
    station: Mapped[str | None] = mapped_column(Text)
    device_name: Mapped[str | None] = mapped_column(Text)
    device_no: Mapped[str | None] = mapped_column(Text)
    param: Mapped[str | None] = mapped_column(Text)
    grade: Mapped[int | None] = mapped_column(Integer)
    grade_text: Mapped[str | None] = mapped_column(Text)
    remark: Mapped[str | None] = mapped_column(Text)


class EquipQcItem(Base):
    """設備庫盤點的一列（設備 × KPOV）。

    只存使用者填的原始值；品控力等級一律在查詢時以 compute_level(小y, 大Y) 重算，
    filled_level 只拿來比對，不當答案。
    """

    __tablename__ = "equip_qc_item"

    id: Mapped[int] = _pk()
    version_id: Mapped[int] = mapped_column(
        ForeignKey("equip_lib_version.id", ondelete="CASCADE"), nullable=False, index=True
    )
    row_no: Mapped[int] = mapped_column(Integer, nullable=False)
    line: Mapped[str | None] = mapped_column(Text)
    device_no: Mapped[str | None] = mapped_column(Text)
    model: Mapped[str | None] = mapped_column(Text)
    model_desc: Mapped[str | None] = mapped_column(Text)
    product_category: Mapped[str | None] = mapped_column(Text)
    process_unit: Mapped[str | None] = mapped_column(Text)
    process_unit_en: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(Text)
    kpov: Mapped[str | None] = mapped_column(Text)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    small_y: Mapped[int | None] = mapped_column(Integer)
    small_y_raw: Mapped[str | None] = mapped_column(Text)
    cc_sc_reason: Mapped[str | None] = mapped_column(Text)
    big_y: Mapped[int | None] = mapped_column(Integer)
    big_y_raw: Mapped[str | None] = mapped_column(Text)
    filled_level: Mapped[str | None] = mapped_column(Text)


EIGHT_D_KINDS = ("repair", "complaint")


class EightDEdit(Base):
    """v2.37：在系統上修改的 8D（spec §42）。

    以（資料集, 種類, record_key）認同一筆維修／客訴，換批次後仍找得到；fields 只存與 Excel
    不同的欄位（EIGHT_D_COLUMNS 的名稱）。每次匯入後重新套到新批次，所以以系統修改為準。
    """

    __tablename__ = "eight_d_edit"
    __table_args__ = (
        UniqueConstraint("dataset", "kind", "record_key", name="uq_eight_d_edit_record"),
        CheckConstraint("kind IN ('repair','complaint')", name="ck_eight_d_edit_kind"),
    )

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    record_key: Mapped[str] = mapped_column(Text, nullable=False)
    fields: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    updated_by: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)


MEASURE_PHOTO_SLOTS = ("short", "long", "basic", "action")


class MeasurePhoto(Base):
    """v2.42：維修／客訴的照片（spec §47、§53），每一種最多 6 張。

    short／long 為短期、長期對策；v2.48 加 basic（基本資料）與 action（改善對策）。

    和 EightDEdit 一樣以（資料集, 種類, record_key）認同一筆紀錄，重新匯入 Excel 不會洗掉。
    """

    __tablename__ = "measure_photo"
    __table_args__ = (
        Index("ix_measure_photo_record", "dataset", "kind", "record_key"),
        CheckConstraint("kind IN ('repair','complaint')", name="ck_measure_photo_kind"),
        CheckConstraint(f"slot IN {MEASURE_PHOTO_SLOTS}", name="ck_measure_photo_slot"),
    )

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    record_key: Mapped[str] = mapped_column(Text, nullable=False)
    slot: Mapped[str] = mapped_column(String(8), nullable=False)
    photo_url: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    uploaded_by: Mapped[str] = mapped_column(Text, nullable=False)
    uploaded_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )


class StopListItem(Base):
    """1pcs 停線清單的一項；掛在線別（不是批次），重新匯入 Excel 不會洗掉。"""

    __tablename__ = "stop_list_item"
    __table_args__ = (
        # 初始清單的第幾項；兩個程序同時啟動時只會帶入一次
        UniqueConstraint("dataset", "seed_no", name="uq_stop_list_item_seed"),
        CheckConstraint("level BETWEEN 0 AND 3", name="ck_stop_list_item_level"),
    )

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    seed_no: Mapped[int | None] = mapped_column(Integer)
    station: Mapped[str] = mapped_column(Text, nullable=False)
    process_unit: Mapped[str | None] = mapped_column(Text)
    kpov_name: Mapped[str] = mapped_column(Text, nullable=False)
    kpov_no: Mapped[str | None] = mapped_column(Text)
    level: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    photo_url: Mapped[str | None] = mapped_column(Text, index=True)
    updated_by: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # 刪除只做註記，初始清單才不會在重新啟動時又帶回來
    deleted_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class EightDEditLog(Base):
    """v2.37：8D 修改紀錄；每次儲存或還原一列，changes 為 [{field, old, new}]。"""

    __tablename__ = "eight_d_edit_log"
    __table_args__ = (Index("ix_eight_d_edit_log_record", "dataset", "kind", "record_key"),)

    id: Mapped[int] = _pk()
    dataset: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    record_key: Mapped[str] = mapped_column(Text, nullable=False)
    action: Mapped[str] = mapped_column(String(16), nullable=False)  # save | revert
    changes: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    user_name: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PurgeLog(Base):
    """一次性清除產線資料（QCM_PURGE_LINES）已完成的代號；有紀錄的代號不會再執行。"""

    __tablename__ = "purge_log"

    purge_id: Mapped[str] = mapped_column(Text, primary_key=True)
    done_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: dt.datetime.now(dt.timezone.utc)
    )
