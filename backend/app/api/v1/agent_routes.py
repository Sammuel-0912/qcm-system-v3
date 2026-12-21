"""AI 風險助理（試用）API（v2.30，spec §35）。

只有設了 QCM_AGENT_GEMINI_API_KEY 的環境才啟用；未啟用時 status 回 enabled=false，其餘回 404。
執行由背景執行緒進行，前端以 GET /runs/{id} 輪詢。
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...config import agent_settings
from ...db import get_session
from ...models import AgentRun, User
from ...services import auth as A
from ...services.agent import runner
from ...services.agent.tools import TOOLS
from ...services.check_monitor import utc
from ..deps import Scope, current_scope, current_user, require_super

# v2.39 起 AI 風險助理只開放最高權限管理者（spec §44）
router = APIRouter(prefix="/api/v1/agent", dependencies=[Depends(require_super)])


def _settings_or_404() -> dict:
    s = agent_settings()
    if not s["enabled"]:
        raise HTTPException(status_code=404, detail="此環境未啟用 AI 風險助理")
    return s


def _model_name(s: dict) -> str:
    return "fake" if s["fake"] else s["model"]


def _is_admin(user: User) -> bool:
    return user.role in (A.ROLE_SUPER, A.ROLE_PLANT_ADMIN)


def _iso(value) -> str | None:
    return utc(value).isoformat() if value else None


def _run_out(run: AgentRun, *, detail: bool) -> dict:
    out = {
        "id": run.id,
        "dataset": run.dataset,
        "username": run.username,
        "kind": run.kind,
        "question": run.question,
        "status": run.status,
        "model": run.model,
        "createdAt": _iso(run.created_at),
        "finishedAt": _iso(run.finished_at),
        "stepCount": len(run.steps or []),
        "verifiedRate": (run.verification or {}).get("rate"),
    }
    if detail:
        out.update(
            {
                "answer": run.answer,
                "error": run.error,
                "verification": run.verification,
                # 完整的工具回傳值留在資料庫供稽核，畫面只送摘要
                "steps": [{k: v for k, v in s.items() if k != "result"} for s in run.steps or []],
                "inputTokens": run.input_tokens,
                "outputTokens": run.output_tokens,
            }
        )
    return out


@router.get("/status")
def get_status(session: Session = Depends(get_session)):
    s = agent_settings()
    if not s["enabled"]:
        return {"enabled": False}
    used = runner.used_today(session)
    return {
        "enabled": True,
        "model": _model_name(s),
        "fake": s["fake"],
        "maxSteps": s["max_steps"],
        "dailyLimit": s["daily_limit"],
        "remainingToday": max(0, s["daily_limit"] - used),
        "tools": [{"name": t.name, "description": t.description} for t in TOOLS.values()],
    }


class RunIn(BaseModel):
    kind: Literal["weekly_explain", "question"]
    question: str | None = Field(None, max_length=500)


@router.post("/runs", status_code=202)
def create_run(
    body: RunIn,
    scope: Scope = Depends(current_scope),
    session: Session = Depends(get_session),
):
    s = _settings_or_404()
    question = (body.question or "").strip() or None
    if body.kind == "question" and not question:
        raise HTTPException(status_code=422, detail="請輸入問題")
    runner.expire_stale(session)
    if runner.used_today(session) >= s["daily_limit"]:
        raise HTTPException(
            status_code=429, detail=f"今日已達 {s['daily_limit']} 次上限，明天再試"
        )
    running = session.scalars(
        select(AgentRun).where(AgentRun.user_id == scope.user.id, AgentRun.status == "running")
    ).first()
    if running is not None:
        raise HTTPException(status_code=409, detail="你有一個執行尚未完成，請等它結束")
    run = AgentRun(
        dataset=scope.dataset,
        user_id=scope.user.id,
        username=scope.user.username,
        kind=body.kind,
        question=question if body.kind == "question" else None,
        status="running",
        steps=[],
        model=_model_name(s),
    )
    session.add(run)
    session.commit()
    runner.start(run.id)
    return {"id": run.id}


@router.get("/runs")
def list_runs(scope: Scope = Depends(current_scope), session: Session = Depends(get_session)):
    """這條線最近 20 次。一般使用者只看自己的，管理者看全部。"""
    _settings_or_404()
    q = select(AgentRun).where(AgentRun.dataset == scope.dataset)
    if not _is_admin(scope.user):
        q = q.where(AgentRun.user_id == scope.user.id)
    rows = session.scalars(q.order_by(AgentRun.id.desc()).limit(20)).all()
    return [_run_out(r, detail=False) for r in rows]


@router.get("/runs/{run_id}")
def get_run(
    run_id: int,
    user: User = Depends(current_user),
    session: Session = Depends(get_session),
):
    """本人，或可看該廠資料的管理者才看得到；其他人一律 404（不透露是否存在）。"""
    _settings_or_404()
    run = session.get(AgentRun, run_id)
    allowed = run is not None and (
        run.user_id == user.id
        or (
            _is_admin(user)
            and A.can_view_plant(user.role, user.plant, A.dataset_plant(run.dataset))
        )
    )
    if not allowed:
        raise HTTPException(status_code=404, detail="找不到這次執行")
    return _run_out(run, detail=True)
