"""風險優先分數 API（v2.28，spec §33）。

- 清單：所有登入者都看得到（目前選的資料集）；第一次打開時存下本週快照。
- 權重：全廠共用一套。管理者（最高權限管理者、廠管理者）可以調整、做成對比較、跑網格搜尋。
"""

from __future__ import annotations

import datetime as dt
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...db import get_session
from ...models import RiskJudgement, RiskSetting, RiskSnapshot, User
from ...services import risk as R
from ...services.auth import ROLE_PLANT_ADMIN, ROLE_SUPER
from ...services.check_monitor import utc
from ..deps import Scope, current_scope, current_user, require_admin

router = APIRouter(prefix="/api/v1/risk", dependencies=[Depends(current_user)])


def _iso(value: dt.datetime | None) -> str | None:
    return utc(value).isoformat() if value else None


def _is_admin(user: User) -> bool:
    return user.role in (ROLE_SUPER, ROLE_PLANT_ADMIN)


def _item_out(r: dict) -> dict:
    return {k: v for k, v in r.items() if k != "all"}


def _priority(session: Session, scope: Scope, w: dict, now: dt.datetime) -> dict:
    items = R.collect_items(session, scope.batch.id, scope.dataset, w, now)
    return R.build_priority(items, w)


@router.get("/priority")
def get_priority(scope: Scope = Depends(current_scope), session: Session = Depends(get_session)):
    """本週優先處理清單（REQ-RISK-04／05）；本週第一次打開時存快照（REQ-RISK-07）。"""
    now = dt.datetime.now(dt.timezone.utc)
    w, _ = R.get_weights(session)
    result = _priority(session, scope, w, now)
    snapshot = R.ensure_snapshot(session, scope.dataset, scope.batch.id, w, result, now)
    return {
        "dataset": scope.dataset,
        "generatedAt": now.isoformat(),
        "weights": w,
        "maxScore": R.max_score(w),
        "tierLabels": R.TIER_LABELS,
        "counts": result["counts"],
        "items": [_item_out(r) for r in result["items"]],
        "snapshot": {"week": snapshot.week, "takenAt": _iso(snapshot.taken_at)},
    }


def _settings_out(session: Session, scope: Scope) -> dict:
    w, row = R.get_weights(session)
    judgements = session.scalars(select(RiskJudgement)).all()
    snapshots = session.scalars(
        select(RiskSnapshot)
        .where(RiskSnapshot.dataset == scope.dataset)
        .order_by(RiskSnapshot.week.desc())
    ).all()
    return {
        "groups": R.GROUPS,
        "params": R.PARAMS,
        "weights": w,
        "defaults": R.DEFAULT_WEIGHTS,
        "maxScore": R.max_score(w),
        "editable": _is_admin(scope.user),
        "updatedBy": row.updated_by if row else None,
        "updatedAt": _iso(row.updated_at) if row else None,
        "judgements": {
            "total": len(judgements),
            "mine": sum(1 for j in judgements if j.judged_by == scope.user.username),
            "minForSearch": R.MIN_JUDGEMENTS,
        },
        "snapshots": [
            {"week": s.week, "takenAt": _iso(s.taken_at), "count": len(s.items or [])}
            for s in snapshots[:12]
        ],
    }


@router.get("/settings")
def get_risk_settings(
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
    _: User = Depends(require_admin),
):
    return _settings_out(session, scope)


class WeightsIn(BaseModel):
    weights: dict[str, int] = Field(default_factory=dict)


def _validated(body: WeightsIn) -> dict:
    try:
        return R.validate_weights(body.weights)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.post("/preview")
def preview_weights(
    body: WeightsIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
    _: User = Depends(require_admin),
):
    """以新權重重算這條線的清單，並列出與現行權重相比分級有變的 KPOV（REQ-RISK-06）。"""
    proposed = _validated(body)
    now = dt.datetime.now(dt.timezone.utc)
    current, _ = R.get_weights(session)
    # 觀察天數可能不同，兩邊各自收集因子
    batch_id = scope.batch.id
    before = R.build_priority(
        R.collect_items(session, batch_id, scope.dataset, current, now), current
    )
    after = R.build_priority(
        R.collect_items(session, batch_id, scope.dataset, proposed, now), proposed
    )
    return {
        "dataset": scope.dataset,
        "maxScore": R.max_score(proposed),
        "before": before["counts"],
        "after": after["counts"],
        "diff": R.diff_tiers(before, after),
    }


@router.put("/settings")
def put_risk_settings(
    body: WeightsIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
    user: User = Depends(require_admin),
):
    w = _validated(body)
    row = session.get(RiskSetting, R.SETTING_ID) or RiskSetting(id=R.SETTING_ID)
    row.weights = w
    row.updated_by = user.username
    row.updated_at = dt.datetime.now(dt.timezone.utc)
    session.add(row)
    session.commit()
    return _settings_out(session, scope)


# --------------------------------------------------------------------------- 成對比較


def _pair_side(r: dict) -> dict:
    """給主管看的一邊：因子與原因文字，不給分數（避免被目前的分數帶著走）。"""
    return {
        "key": r["key"],
        "kpovNo": r["kpovNo"],
        "kpovName": r["kpovName"],
        "station": r["station"],
        "equipmentCode": r["equipmentCode"],
        "factors": r["factors"],
        "facts": r["reasons"],
        "forced": r["forced"],
    }


def _judged_pairs(session: Session, dataset: str, username: str) -> set[frozenset]:
    rows = session.scalars(
        select(RiskJudgement).where(
            RiskJudgement.dataset == dataset, RiskJudgement.judged_by == username
        )
    ).all()
    return {frozenset((j.a_key, j.b_key)) for j in rows}


@router.get("/pair")
def get_pair(
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
    user: User = Depends(require_admin),
):
    """下一組要比較的 KPOV（REQ-RISK-09）；都比完了回 a、b 為 null。"""
    w, _ = R.get_weights(session)
    result = _priority(session, scope, w, dt.datetime.now(dt.timezone.utc))
    judged = _judged_pairs(session, scope.dataset, user.username)
    pair = R.pick_pair(result["all"], judged)
    total = session.scalars(select(RiskJudgement)).all()
    progress = {
        "mine": sum(1 for j in total if j.judged_by == user.username),
        "total": len(total),
        "minForSearch": R.MIN_JUDGEMENTS,
    }
    if pair is None:
        return {"a": None, "b": None, "progress": progress}
    return {"a": _pair_side(pair[0]), "b": _pair_side(pair[1]), "progress": progress}


class JudgementIn(BaseModel):
    aKey: str = Field(min_length=1, max_length=200)
    bKey: str = Field(min_length=1, max_length=200)
    choice: Literal["a", "b"]


@router.post("/judgements", status_code=201)
def post_judgement(
    body: JudgementIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
    user: User = Depends(require_admin),
):
    """記下一次判斷。兩邊的因子由伺服器依目前資料重算後存下，不採用前端送來的內容。"""
    if body.aKey == body.bKey:
        raise HTTPException(status_code=422, detail="兩邊不能是同一個 KPOV")
    w, _ = R.get_weights(session)
    items = {
        r["key"]: r
        for r in R.collect_items(
            session, scope.batch.id, scope.dataset, w, dt.datetime.now(dt.timezone.utc)
        )
    }
    a, b = items.get(body.aKey), items.get(body.bKey)
    if a is None or b is None:
        raise HTTPException(
            status_code=404, detail="找不到這個 KPOV，資料可能已重新匯入，請重新整理"
        )
    row = RiskJudgement(
        dataset=scope.dataset,
        judged_by=user.username,
        judged_at=dt.datetime.now(dt.timezone.utc),
        a_key=body.aKey,
        b_key=body.bKey,
        a_factors=a["factors"],
        b_factors=b["factors"],
        choice=body.choice,
    )
    session.add(row)
    session.commit()
    return {"id": row.id}


@router.delete("/judgements/last")
def undo_last_judgement(
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
    user: User = Depends(require_admin),
):
    """收回自己在這條線的最後一次判斷（按錯時用）。"""
    row = session.scalars(
        select(RiskJudgement)
        .where(RiskJudgement.dataset == scope.dataset, RiskJudgement.judged_by == user.username)
        .order_by(RiskJudgement.id.desc())
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="沒有可以收回的判斷")
    session.delete(row)
    session.commit()
    return {"deleted": row.id}


# --------------------------------------------------------------------------- 網格搜尋


@router.post("/grid-search")
def run_grid_search(
    body: WeightsIn,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin),
):
    """以全部主管的成對比較（各線都算，權重全廠共用）建議權重（REQ-RISK-08）。

    body.weights 為搜尋中心（網頁表單目前的值）；不給時用現行權重。只回建議，不會自動套用。
    """
    w = _validated(body) if body.weights else R.get_weights(session)[0]
    pairs = []
    for j in session.scalars(select(RiskJudgement)).all():
        if j.choice == "a":
            pairs.append((j.a_factors, j.b_factors))
        else:
            pairs.append((j.b_factors, j.a_factors))
    return R.grid_search(pairs, w)
