"""AI 風險助理（試用，spec §35）。

啟用條件、工具迴圈、白名單、步數與每日上限、去識別、L1 核對、權限。

全部使用假模型，不連網。
"""

from __future__ import annotations

import time

import pytest

from app.services.agent import gemini as G
from app.services.agent import runner
from app.services.agent import tools as T
from app.services.agent.verify import verify_answer
from tests.test_rbac import ADMIN, V1019, XLSX, app_ctx  # noqa: F401  (app_ctx 為 fixture)

needs_1019 = pytest.mark.skipif(not V1019.exists(), reason="需要數據庫-1019")
DATASET = "WJ1-DCS-PM1"


def _import_1019(client):
    with V1019.open("rb") as fh:
        res = client.post(
            "/api/v1/import", files={"file": (f"{DATASET}-數據庫-1019.xlsx", fh, XLSX)}
        )
    assert res.status_code == 200, res.text


@pytest.fixture()
def agent_on(monkeypatch):
    monkeypatch.setenv("QCM_AGENT_GEMINI_API_KEY", "test-key-not-real")
    monkeypatch.setenv("QCM_AGENT_FAKE", "1")
    monkeypatch.setenv("QCM_AGENT_MAX_STEPS", "4")
    monkeypatch.delenv("QCM_AGENT_DAILY_LIMIT", raising=False)
    # 測試裡同步執行，不開背景執行緒
    monkeypatch.setattr(runner, "start", lambda run_id: runner.execute(run_id))


def _wait(client, run_id: int) -> dict:
    for _ in range(50):
        body = client.get(f"/api/v1/agent/runs/{run_id}").json()
        if body["status"] != "running":
            return body
        time.sleep(0.1)
    raise AssertionError("執行沒有結束")


# --------------------------------------------------------------------------- L1 核對（純函式）


def test_verify_numbers_dates_and_ordinals():
    results = [{"score": 49, "reasons": ["近 30 天維修 3 筆"], "okRate": 0.9512}]
    answer = (
        "2026-11-03 起（12 月 5 日、2026-W49）\n"
        "1. 第 2 項共 49 分，近 30 天維修 3 筆，良率 95.1%，另有 9876 件"
    )
    v = verify_answer(answer, results)
    by_text = {i["text"]: i["verified"] for i in v["items"]}
    assert by_text == {"49": True, "30": True, "3": True, "95.1%": True, "9876": False}
    assert v["checked"] == 5 and v["verified"] == 4 and v["unverified"] == 1
    assert v["rate"] == 0.8
    # 略過：12 月 5 日（2 個）、行首編號、序數；完整日期與 ISO 週本來就不會被當成數字
    assert v["skipped"] == 4
    # 夾在代號裡的數字不比對
    assert verify_answer("PM1 與 WJ1 的 K012", [])["checked"] == 0
    assert verify_answer("沒有數字", [])["rate"] is None


def test_tool_args_validation():
    tool = T.TOOLS["get_level_events"]
    assert T.validate_args(tool, {"kind": "improved"}) == {"kind": "improved"}
    with pytest.raises(T.ToolRejected):
        T.validate_args(tool, {"kind": "delete"})
    with pytest.raises(T.ToolRejected):
        T.validate_args(tool, {"dataset": "WJ2-X"})  # 不能指定別條線
    assert T.validate_args(T.TOOLS["get_repairs"], {"limit": 5.0}) == {"limit": 5}
    with pytest.raises(T.ToolRejected):
        T.validate_args(T.TOOLS["get_repairs"], {"limit": 999})


# --------------------------------------------------------------------------- API


def test_disabled_without_key(app_ctx, monkeypatch):
    monkeypatch.delenv("QCM_AGENT_GEMINI_API_KEY", raising=False)
    su = app_ctx(ADMIN)
    assert su.get("/api/v1/agent/status").json() == {"enabled": False}
    assert su.post("/api/v1/agent/runs", json={"kind": "weekly_explain"}).status_code == 404
    assert su.get("/api/v1/agent/runs").status_code == 404
    assert app_ctx().get("/api/v1/agent/status").status_code == 401


@needs_1019
def test_weekly_run_tools_and_verification(app_ctx, agent_on):
    su = app_ctx(ADMIN)
    _import_1019(su)
    status = su.get("/api/v1/agent/status").json()
    assert status["enabled"] and status["model"] == "fake"
    assert status["remainingToday"] == 50
    assert {t["name"] for t in status["tools"]} == set(T.TOOLS)

    run_id = su.post("/api/v1/agent/runs", json={"kind": "weekly_explain"}).json()["id"]
    run = _wait(su, run_id)
    assert run["status"] == "done", run
    assert [s["tool"] for s in run["steps"]] == ["get_risk_priority", "get_risk_snapshot_diff"]
    assert all(s["status"] == "ok" for s in run["steps"])
    assert "result" not in run["steps"][0]  # 完整回傳值不送前端
    # 回答的數字都來自工具 → 全部核對
    assert run["answer"].startswith("本週清單共")
    assert run["verification"]["checked"] > 0
    assert run["verification"]["unverified"] == 0 and run["verification"]["rate"] == 1.0
    assert run["inputTokens"] > 0 and run["outputTokens"] > 0
    # 與清單頁同一份計算
    page = su.get("/api/v1/risk/priority").json()
    assert f"本週必處理 {page['counts']['must']} 個" in run["answer"]

    listed = su.get("/api/v1/agent/runs").json()
    assert listed[0]["id"] == run_id and listed[0]["verifiedRate"] == 1.0
    assert su.get("/api/v1/agent/status").json()["remainingToday"] == 49


@needs_1019
def test_unverified_number_whitelist_and_step_limit(app_ctx, agent_on):
    su = app_ctx(ADMIN)
    _import_1019(su)

    def ask(q: str) -> dict:
        res = su.post("/api/v1/agent/runs", json={"kind": "question", "question": q})
        assert res.status_code == 202, res.text
        return _wait(su, res.json()["id"])

    run = ask("測試未核對")
    assert run["status"] == "done"
    bad = [i for i in run["verification"]["items"] if not i["verified"]]
    assert [i["text"] for i in bad] == ["9876"]

    # L2：白名單外的工具被拒絕、記錄，不執行，迴圈照常進行
    run = ask("測試白名單")
    assert run["status"] == "done"
    first = run["steps"][0]
    assert first["tool"] == "delete_all_records" and first["status"] == "rejected"
    assert "不允許的工具" in first["summary"]

    # 步數上限
    run = ask("測試上限")
    assert run["status"] == "stopped_limit"
    assert len(run["steps"]) == 4 and run["answer"] is None
    assert "上限" in run["error"]

    assert su.post("/api/v1/agent/runs", json={"kind": "question"}).status_code == 422


@needs_1019
def test_daily_limit_concurrency_and_rbac(app_ctx, agent_on, monkeypatch):
    su = app_ctx(ADMIN)
    _import_1019(su)
    su.post(
        "/api/v1/users",
        json={
            "username": "op1",
            "displayName": "作業員",
            "password": "op1-pass-123",
            "role": "user",
            "plant": "WJ1",
        },
    ).raise_for_status()
    op = app_ctx({"username": "op1", "password": "op1-pass-123"})

    # 同一使用者並行 → 409（背景執行先不跑，讓第一筆停在 running）
    monkeypatch.setattr(runner, "start", lambda run_id: None)
    first = su.post("/api/v1/agent/runs", json={"kind": "weekly_explain"})
    assert first.status_code == 202
    assert su.post("/api/v1/agent/runs", json={"kind": "weekly_explain"}).status_code == 409
    runner.execute(first.json()["id"])

    # v2.39：只有最高權限管理者能用，其他角色一律 403（看不到、也不能執行）
    for method, url in (
        ("post", "/api/v1/agent/runs"),
        ("get", "/api/v1/agent/runs"),
        ("get", f"/api/v1/agent/runs/{first.json()['id']}"),
        ("get", "/api/v1/agent/status"),
    ):
        res = getattr(op, method)(url, **({"json": {"kind": "weekly_explain"}} if method == "post" else {}))
        assert res.status_code == 403, (method, url, res.status_code)
    second = su.post("/api/v1/agent/runs", json={"kind": "weekly_explain"}).json()["id"]
    runner.execute(second)
    assert len(su.get("/api/v1/agent/runs").json()) == 2

    # 每日上限（全站）
    monkeypatch.setenv("QCM_AGENT_DAILY_LIMIT", "2")
    assert su.get("/api/v1/agent/status").json()["remainingToday"] == 0
    res = su.post("/api/v1/agent/runs", json={"kind": "weekly_explain"})
    assert res.status_code == 429 and "上限" in res.json()["detail"]


@needs_1019
def test_tools_exclude_personal_fields(app_ctx):
    """客訴、維修、等級異動送給模型的欄位不含客戶名稱、負責人、產品序號（REQ-AGT-03）。"""
    from app.api.deps import Scope
    from app.db import SessionLocal
    from app.models import FactComplaint, FactRepair, User
    from app.services.query import active_datasets

    su = app_ctx(ADMIN)
    _import_1019(su)
    session = SessionLocal()
    try:
        batch = next(b for b in active_datasets(session) if b.dataset == DATASET)
        user = session.query(User).filter_by(username="admin").one()
        scope = Scope(user, DATASET, batch)
        secrets: set[str] = set()
        for c in session.query(FactComplaint).filter_by(batch_id=batch.id):
            secrets |= {v for v in (c.customer, c.owner, c.serial_no) if v and len(v) >= 3}
        for r in session.query(FactRepair).filter_by(batch_id=batch.id):
            if r.serial_no and len(r.serial_no) >= 3:
                secrets.add(r.serial_no)
        assert secrets, "1019 應含客戶／負責人／序號，否則這個測試沒有意義"

        outputs = []
        for name, args in [
            ("get_complaints", {"limit": 30}),
            ("get_repairs", {"limit": 30}),
            ("get_level_events", {"kind": "escalated", "window": "year"}),
            ("get_level_events", {"kind": "improved", "window": "year"}),
            ("get_risk_priority", {"limit": 30}),
            ("get_check_stats", {}),
            ("get_risk_snapshot_diff", {}),
        ]:
            _, result = T.run_tool(session, scope, name, args)
            outputs.append(G.summarize(result, limit=10**9))
        assert any('"items": [{' in o for o in outputs[:2])  # 確實有資料
        text = "\n".join(outputs)
        leaked = sorted(s for s in secrets if s in text)
        assert not leaked, leaked
        for key in ('"customer"', '"owner"', '"serialNo"', '"repairSerial"'):
            assert key not in text
    finally:
        session.close()


def test_stale_running_run_expires(app_ctx, agent_on):
    import datetime as dt

    from app.db import SessionLocal
    from app.models import AgentRun

    app_ctx(ADMIN)
    session = SessionLocal()
    try:
        old = AgentRun(
            dataset=DATASET,
            user_id=1,
            username="admin",
            kind="weekly_explain",
            status="running",
            steps=[],
            model="fake",
            created_at=dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=30),
        )
        session.add(old)
        session.commit()
        runner.expire_stale(session)
        session.refresh(old)
        assert old.status == "failed" and "逾時" in old.error
    finally:
        session.close()


def test_gemini_client_uses_manual_function_calling(monkeypatch):
    """GeminiClient 以 SDK 真實的型別組請求、解析回應（不連網：替換 generate_content）。"""
    from google.genai import types

    client = G.GeminiClient("test-key-not-real", "gemini-test")
    sent = []
    replies = [
        types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model",
                        parts=[
                            types.Part(
                                function_call=types.FunctionCall(
                                    name="get_repairs", args={"limit": 3}
                                ),
                                thought_signature=b"sig",
                            )
                        ],
                    )
                )
            ],
            usage_metadata=types.GenerateContentResponseUsageMetadata(
                prompt_token_count=120, candidates_token_count=8, thoughts_token_count=4
            ),
        ),
        types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(role="model", parts=[types.Part(text="共 3 筆")])
                )
            ],
        ),
    ]

    def fake_generate(model, contents, config):
        sent.append((model, list(contents), config))
        return replies[len(sent) - 1]

    monkeypatch.setattr(client.client.models, "generate_content", fake_generate)
    client.start("system", "問題")
    turn = client.step()
    assert turn.calls == [("get_repairs", {"limit": 3})]
    assert (turn.input_tokens, turn.output_tokens) == (120, 12)
    client.add_results([("get_repairs", {"total": 3})])
    turn = client.step()
    assert turn.text == "共 3 筆" and not turn.calls

    model, contents, config = sent[1]
    assert model == "gemini-test"
    assert config.automatic_function_calling.disable is True
    names = {d.name for d in config.tools[0].function_declarations}
    assert names == set(T.TOOLS)
    # 第二次送出的對話：使用者問題 → 模型的工具呼叫（含 thought_signature）→ 工具結果
    assert [c.role for c in contents] == ["user", "model", "user"]
    assert contents[1].parts[0].thought_signature == b"sig"
    assert contents[2].parts[0].function_response.response == {"total": 3}
