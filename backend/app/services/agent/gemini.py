"""模型呼叫層：Google Gemini（google-genai SDK）與測試用的假模型（spec §35）。

工具迴圈由 runner.py 自己控制（不用 SDK 的自動 function calling），
這樣每一次工具呼叫都能先過白名單、記進執行紀錄，並套用步數上限。

ModelClient 介面：
- start(system, prompt)：開始一段對話
- step() -> Turn：送出目前的對話，回傳模型這一輪的文字或工具呼叫
- add_results([(name, result_dict), ...])：把工具結果接回對話
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

from .tools import TOOLS

SYSTEM_PROMPT = """你是品質管制系統 QCM 的風險助理，對象是品保工程師與產線主管。
規則：
1. 只能根據工具回傳的資料回答；資料不足就直接說「系統資料不足」，不要猜。
2. 回答中的每個數字都必須直接來自工具回傳值，不要自己加總、換算或估計。
3. 分數、分級、強制上榜一律引用系統算好的結果，不要自己重算或改判。
4. 只能查詢目前這條線；不提客戶名稱、人名或產品序號。
5. 用繁體中文，先給 2～3 句重點，再分點列出細節；每點附上 KPOV 編號與站別，方便回系統查證。
6. 你只能讀資料，不能執行任何修改；若使用者要求修改，請說明需由品保人員在系統中操作。"""

WEEKLY_PROMPT = (
    "請說明本週的優先處理清單：本週必處理有哪些 KPOV、各自為什麼上榜（引用系統的原因），"
    "以及和上週相比有哪些新上榜、離榜或分級變化。"
)


@dataclass
class Turn:
    text: str | None = None
    calls: list[tuple[str, dict]] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0


class GeminiClient:
    def __init__(self, api_key: str, model: str, timeout_ms: int = 60_000):
        from google import genai
        from google.genai import types

        self.types = types
        self.model = model
        self.client = genai.Client(
            api_key=api_key, http_options=types.HttpOptions(timeout=timeout_ms)
        )
        self.contents: list = []
        self.config = None

    def start(self, system: str, prompt: str) -> None:
        t = self.types
        decls = [
            t.FunctionDeclaration(
                name=tool.name,
                description=tool.description,
                parameters_json_schema=tool.json_schema(),
            )
            for tool in TOOLS.values()
        ]
        self.config = t.GenerateContentConfig(
            system_instruction=system,
            tools=[t.Tool(function_declarations=decls)],
            automatic_function_calling=t.AutomaticFunctionCallingConfig(disable=True),
            temperature=0.2,
        )
        self.contents = [t.Content(role="user", parts=[t.Part.from_text(text=prompt)])]

    def step(self) -> Turn:
        res = self.client.models.generate_content(
            model=self.model, contents=self.contents, config=self.config
        )
        usage = res.usage_metadata
        turn = Turn(
            input_tokens=(usage.prompt_token_count or 0) if usage else 0,
            output_tokens=((usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0))
            if usage
            else 0,
        )
        cand = res.candidates[0] if res.candidates else None
        if cand is None or cand.content is None:
            turn.text = ""
            return turn
        # 整個 content 原樣接回對話：Gemini 3 的 function call 帶 thought_signature，少了會被拒絕
        self.contents.append(cand.content)
        calls = res.function_calls or []
        if calls:
            turn.calls = [(c.name, dict(c.args or {})) for c in calls]
        else:
            turn.text = res.text or ""
        return turn

    def add_results(self, results: list[tuple[str, dict]]) -> None:
        t = self.types
        self.contents.append(
            t.Content(
                role="user",
                parts=[t.Part.from_function_response(name=n, response=r) for n, r in results],
            )
        )


class FakeClient:
    """測試／e2e 用的假模型（QCM_AGENT_FAKE=1）：固定腳本、不連網，但工具是真的執行。

    腳本：
    - 一般情況：呼叫 get_risk_priority → get_risk_snapshot_diff，再用工具回傳的數字組成回答
    - 問題含「未核對」：回答裡多一個工具沒有的數字（展示「找不到來源」）
    - 問題含「白名單」：先要求一個不存在的工具（展示 L2 拒絕）
    - 問題含「上限」：一直要求工具，直到步數上限
    """

    model = "fake"

    def __init__(self):
        self.prompt = ""
        self.results: list[tuple[str, dict]] = []
        self.n = 0

    def start(self, system: str, prompt: str) -> None:
        self.prompt = prompt

    def step(self) -> Turn:
        self.n += 1
        if "上限" in self.prompt:
            return Turn(calls=[("get_risk_priority", {"limit": 1})], input_tokens=10)
        script: list[tuple[str, dict]] = []
        if "白名單" in self.prompt:
            script.append(("delete_all_records", {}))
        script += [("get_risk_priority", {"limit": 5}), ("get_risk_snapshot_diff", {})]
        if self.n <= len(script):
            return Turn(calls=[script[self.n - 1]], input_tokens=100 * self.n, output_tokens=20)
        return Turn(text=self._answer(), input_tokens=300, output_tokens=150)

    def add_results(self, results: list[tuple[str, dict]]) -> None:
        self.results += results

    def _answer(self) -> str:
        pr = next((r for n, r in self.results if n == "get_risk_priority" and "counts" in r), {})
        counts = pr.get("counts", {})
        lines = [
            f"本週清單共 {pr.get('listedTotal', 0)} 個 KPOV 上榜，其中本週必處理 "
            f"{counts.get('must', 0)} 個、本週優先 {counts.get('priority', 0)} 個、"
            f"觀察 {counts.get('watch', 0)} 個。",
        ]
        for i, r in enumerate(pr.get("items", [])[:3], 1):
            why = "；".join(r["forced"] + r["reasons"])
            lines.append(f"{i}. {r['kpovNo']}（{r['station']}）{r['score']} 分：{why}")
        diff = next((r for n, r in self.results if n == "get_risk_snapshot_diff"), {})
        if not diff.get("available"):
            lines.append("快照不足兩週，暫時無法和上週比較。")
        if "未核對" in self.prompt:
            lines.append("預估下週會再增加 9876 件異常。")
        return "\n".join(lines)


def make_client(settings: dict):
    if settings["fake"]:
        return FakeClient()
    return GeminiClient(settings["api_key"], settings["model"])


def summarize(result: dict, limit: int = 600) -> str:
    """執行紀錄裡的回傳摘要（完整結果另存，畫面只顯示這段）。"""
    text = json.dumps(result, ensure_ascii=False, default=str)
    return text if len(text) <= limit else text[:limit] + "…"
