"""AI 風險助理的執行迴圈（REQ-AGT-05／06，spec §35）。

API 建立 AgentRun 後交給背景執行緒跑，前端輪詢結果
（模型來回幾輪可能要一兩分鐘，不讓請求一直掛著）。

迴圈：模型要求工具 → 白名單與參數檢查（L2）→ 執行唯讀工具 → 結果接回對話 → 重複，
直到模型給出文字回答，或工具呼叫輪數達 QCM_AGENT_MAX_STEPS（狀態 stopped_limit）。
有回答時做 L1 數字核對。每一步都寫進 AgentRun.steps。
"""

from __future__ import annotations

import datetime as dt
import logging
import threading
import time

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...config import agent_settings
from ...db import SessionLocal
from ...models import AgentRun, ImportBatch, User
from ..check_monitor import utc
from ..due import SITE_TZ
from .gemini import SYSTEM_PROMPT, WEEKLY_PROMPT, make_client, summarize
from .tools import ToolRejected, run_tool
from .verify import verify_answer

log = logging.getLogger(__name__)

# 伺服器重啟等原因卡在 running 的執行，超過這個時間就視為失敗（不再擋住同一使用者）
STALE_AFTER = dt.timedelta(minutes=10)


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def day_start(now: dt.datetime | None = None) -> dt.datetime:
    """廠區當地今天 00:00（換成 UTC）：每日上限以廠區的一天計。"""
    local = (now or _now()).astimezone(SITE_TZ)
    return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(dt.timezone.utc)


def used_today(session: Session, now: dt.datetime | None = None) -> int:
    return session.scalar(
        select(func.count(AgentRun.id)).where(AgentRun.created_at >= day_start(now))
    )


def expire_stale(session: Session) -> None:
    cutoff = _now() - STALE_AFTER
    changed = False
    for run in session.scalars(select(AgentRun).where(AgentRun.status == "running")):
        if utc(run.created_at) < cutoff:
            run.status = "failed"
            run.error = "執行逾時（可能是伺服器重新啟動），請重新執行"
            run.finished_at = _now()
            changed = True
    if changed:
        session.commit()


class _Scope:
    """工具需要的範圍（與 api.deps.Scope 同樣的欄位），在背景執行緒裡由資料庫重建。"""

    def __init__(self, user: User, dataset: str, batch: ImportBatch):
        self.user, self.dataset, self.batch = user, dataset, batch


def _active_batch(session: Session, dataset: str) -> ImportBatch | None:
    from ..query import active_datasets

    return next((b for b in active_datasets(session) if b.dataset == dataset), None)


def execute(run_id: int, client=None) -> None:
    """跑完一次執行並寫回結果。client 可由測試注入；預設依設定建立 Gemini 或假模型。"""
    session = SessionLocal()
    try:
        run = session.get(AgentRun, run_id)
        if run is None:
            return
        try:
            _loop(session, run, client)
        except Exception as exc:  # 模型或網路錯誤：記下來，不讓執行緒默默死掉
            log.exception("agent run %s failed", run_id)
            session.rollback()
            run = session.get(AgentRun, run_id)
            run.status = "failed"
            run.error = f"{type(exc).__name__}: {str(exc)[:500]}"
            run.finished_at = _now()
            session.commit()
    finally:
        session.close()


def _loop(session: Session, run: AgentRun, client) -> None:
    settings = agent_settings()
    user = session.get(User, run.user_id)
    batch = _active_batch(session, run.dataset)
    if user is None or batch is None:
        raise RuntimeError("找不到使用者或這條線的資料")
    scope = _Scope(user, run.dataset, batch)
    client = client or make_client(settings)

    prompt = WEEKLY_PROMPT if run.kind == "weekly_explain" else (run.question or "")
    client.start(SYSTEM_PROMPT, f"目前的產線：{run.dataset}\n\n{prompt}")

    steps: list[dict] = []
    results: list = []
    tool_rounds = 0
    tokens = [0, 0]  # 本地累計：工具出錯時 session 會 rollback，不能只存在 run 上
    while True:
        turn = client.step()
        tokens[0] += turn.input_tokens
        tokens[1] += turn.output_tokens
        run.input_tokens, run.output_tokens = tokens
        if not turn.calls:
            run.answer = turn.text or ""
            run.status = "done"
            break
        if tool_rounds >= settings["max_steps"]:
            run.status = "stopped_limit"
            run.error = f"工具呼叫達 {settings['max_steps']} 輪上限，已停止"
            break
        tool_rounds += 1
        replies = []
        for name, args in turn.calls:
            started = time.perf_counter()
            step = {"n": len(steps) + 1, "round": tool_rounds, "tool": name, "args": args}
            try:
                clean, result = run_tool(session, scope, name, args)
                step.update(status="ok", args=clean, summary=summarize(result), result=result)
                results.append(result)
            except ToolRejected as exc:
                result = {"error": str(exc)}
                step.update(status="rejected", summary=str(exc))
            except Exception as exc:
                session.rollback()
                result = {"error": "工具執行失敗"}
                step.update(status="error", summary=f"{type(exc).__name__}: {str(exc)[:200]}")
            step["ms"] = round((time.perf_counter() - started) * 1000)
            steps.append(step)
            replies.append((name, result))
        run.steps = list(steps)  # 新的 list，JSON 欄位才會被視為有變更
        session.commit()  # 讓前端輪詢時看得到進度
        client.add_results(replies)

    run.steps = list(steps)
    if run.answer:
        run.verification = verify_answer(run.answer, results)
    run.finished_at = _now()
    session.commit()


def start(run_id: int) -> None:
    threading.Thread(target=execute, args=(run_id,), daemon=True, name=f"agent-{run_id}").start()
