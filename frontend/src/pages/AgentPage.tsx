import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'

import {
  api,
  type AgentRun,
  type AgentRunStatus,
  type AgentRunSummary,
  type AgentStatus,
  type AgentStep,
  type AgentVerification,
} from '../api/client'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { formatLocalDateTime } from '../utils/datetime'

const EXAMPLES = [
  '這條線近 30 天 Level 惡化的有哪些？分別在哪個站？',
  '客訴裡還沒結案、而且已經逾期的有幾件？',
  '點檢異常最多的是哪幾個點檢項目？',
]

const STATUS_LABEL: Record<AgentRunStatus, { text: string; tone: string }> = {
  running: { text: '執行中', tone: 'bg-sky-100 text-sky-800' },
  done: { text: '完成', tone: 'bg-emerald-100 text-emerald-800' },
  failed: { text: '失敗', tone: 'bg-red-100 text-red-800' },
  stopped_limit: { text: '達上限停止', tone: 'bg-amber-100 text-amber-800' },
}

const STEP_LABEL: Record<AgentStep['status'], { text: string; tone: string }> = {
  ok: { text: '已執行', tone: 'text-emerald-700' },
  rejected: { text: '已拒絕（白名單外）', tone: 'text-red-700' },
  error: { text: '執行錯誤', tone: 'text-red-700' },
}

function StatusBadge({ status }: { status: AgentRunStatus }) {
  const s = STATUS_LABEL[status]
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${s.tone}`}>{s.text}</span>
}

function percent(rate: number | null) {
  return rate === null ? '—' : `${Math.round(rate * 1000) / 10}%`
}

/** 回答本文：數字依 L1 結果標示。不只用顏色，已核對加 ✓，找不到來源加文字。 */
function AnswerText({ answer, verification }: { answer: string; verification: AgentVerification | null }) {
  const items = verification?.items ?? []
  const parts: ReactNode[] = []
  let pos = 0
  // 模型常輸出 Markdown 粗體；本頁以純文字顯示，去掉 ** 記號
  const plain = (s: string) => s.replace(/\*\*/g, '')
  items.forEach((it, i) => {
    parts.push(<Fragment key={`t${i}`}>{plain(answer.slice(pos, it.start))}</Fragment>)
    parts.push(
      it.verified ? (
        <mark key={`n${i}`} className="rounded bg-emerald-50 px-0.5 text-emerald-900" title="已核對：工具回傳資料中有這個數字">
          {it.text}
          <span className="ml-0.5 text-xs text-emerald-700" aria-label="已核對">
            ✓
          </span>
        </mark>
      ) : (
        <mark
          key={`n${i}`}
          className="rounded bg-amber-100 px-0.5 text-amber-900 ring-1 ring-amber-300"
          title="找不到來源：工具回傳資料中沒有這個數字"
        >
          {it.text}
          <span className="ml-1 text-xs font-medium text-amber-800">⚠ 找不到來源</span>
        </mark>
      ),
    )
    pos = it.end
  })
  parts.push(<Fragment key="tail">{plain(answer.slice(pos))}</Fragment>)
  return <div className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{parts}</div>
}

function VerifySummary({ v }: { v: AgentVerification | null }) {
  if (!v || v.checked === 0) {
    return <span className="text-sm text-slate-500">回答中沒有需要核對的數字</span>
  }
  const allOk = v.unverified === 0
  return (
    <span
      className={`rounded-md px-2.5 py-1 text-sm font-medium ${
        allOk ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900 ring-1 ring-amber-300'
      }`}
    >
      數字核對（L1）：{v.verified}／{v.checked} 已核對（{percent(v.rate)}）
      {!allOk && `，${v.unverified} 個找不到來源`}
    </span>
  )
}

function StepsTable({ steps }: { steps: AgentStep[] }) {
  if (steps.length === 0) return <p className="text-sm text-slate-400">尚未呼叫任何工具</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-700 text-xs text-white">
          <tr>
            {['#', '輪', '工具', '參數', '結果', '耗時', '回傳摘要'].map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {steps.map((s) => (
            <tr key={s.n} className="border-b border-slate-100 align-top">
              <td className="px-3 py-2 tabular-nums text-slate-500">{s.n}</td>
              <td className="px-3 py-2 tabular-nums text-slate-500">{s.round}</td>
              <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-800">{s.tool}</td>
              <td className="px-3 py-2 font-mono text-xs text-slate-600">{JSON.stringify(s.args)}</td>
              <td className={`whitespace-nowrap px-3 py-2 text-xs font-medium ${STEP_LABEL[s.status].tone}`}>
                {STEP_LABEL[s.status].text}
              </td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-xs text-slate-500">{s.ms} ms</td>
              <td className="max-w-xl px-3 py-2">
                <code className="block max-h-24 overflow-auto break-all text-xs text-slate-500">{s.summary}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RunView({ run }: { run: AgentRun }) {
  const running = run.status === 'running'
  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge status={run.status} />
        <span className="text-sm font-medium text-slate-800">
          {run.kind === 'weekly_explain' ? '本週上榜原因說明' : run.question}
        </span>
        <span className="text-xs text-slate-500">
          {run.username}・{formatLocalDateTime(run.createdAt).slice(0, 16)}
        </span>
      </div>

      {running && (
        <div className="rounded-md bg-sky-50 px-4 py-3 text-sm text-sky-900" role="status">
          AI 查詢資料中…已呼叫 {run.steps.length} 次工具
          {run.steps.length > 0 && `（最近：${run.steps[run.steps.length - 1].tool}）`}
        </div>
      )}
      {run.error && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{run.error}</div>
      )}

      {run.answer !== null && (
        <>
          <VerifySummary v={run.verification} />
          <AnswerText answer={run.answer} verification={run.verification} />
        </>
      )}

      <details className="rounded-md border border-slate-200" open={running}>
        <summary className="cursor-pointer select-none px-4 py-2 text-sm font-medium text-slate-700">
          執行紀錄：{run.steps.length} 次工具呼叫・模型 {run.model}・輸入 {run.inputTokens.toLocaleString()} ／
          輸出 {run.outputTokens.toLocaleString()} tokens
        </summary>
        <div className="border-t border-slate-200 p-3">
          <StepsTable steps={run.steps} />
        </div>
      </details>
    </section>
  )
}

/**
 * AI 風險助理（試用，v2.30，spec §35）：一個只能讀資料的 Agent，回答本週清單與自由提問。
 * 回答中的數字由程式和工具回傳值逐一比對（L1）；每次執行的工具呼叫都留紀錄。
 */
export default function AgentPage() {
  const [status, setStatus] = useState<AgentStatus | null>(null)
  // null＝還沒拿到（不能顯示成「還沒有執行紀錄」）
  const [history, setHistory] = useState<AgentRunSummary[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [runError, setRunError] = useState<{ id: number; message: string } | null>(null)
  const [run, setRun] = useState<AgentRun | null>(null)
  const [question, setQuestion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => {
    api
      .agentStatus()
      .then(async (s) => {
        setStatus(s)
        setHistory(s.enabled ? await api.agentRuns() : [])
        setLoadError(null)
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : '載入失敗'))
  }, [])

  useEffect(refresh, [refresh])

  // 執行中每 1.5 秒輪詢一次
  const runId = run?.id
  const running = run?.status === 'running'
  useEffect(() => {
    if (!runId || !running) return
    const timer = window.setInterval(() => {
      api
        .agentRun(runId)
        .then((r) => {
          setRun(r)
          if (r.status !== 'running') refresh()
        })
        .catch(() => undefined)
    }, 1500)
    return () => window.clearInterval(timer)
  }, [runId, running, refresh])

  async function start(kind: 'weekly_explain' | 'question') {
    setError(null)
    setBusy(true)
    try {
      const { id } = await api.startAgentRun(kind, kind === 'question' ? question : undefined)
      refresh()
      await open(id) // 已經開始執行；讀取失敗只重讀，不再送一次
    } catch (err) {
      setError(err instanceof Error ? err.message : '無法開始執行')
    } finally {
      setBusy(false)
    }
  }

  async function open(id: number) {
    setError(null)
    setRunError(null)
    try {
      setRun(await api.agentRun(id))
    } catch (err) {
      setRun(null) // 不留上一筆的內容
      setRunError({ id, message: err instanceof Error ? err.message : '載入失敗' })
    }
  }

  const enabled = status?.enabled === true
  const disabled = busy || running || (enabled && status.remainingToday <= 0)

  return (
    <AppShell title="AI 風險助理（試用）">
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="note">
          <strong>試用功能：</strong>回答由 AI 產生，請以系統資料為準。AI 只能讀取這條線的資料，不能修改；
          送給模型的資料不含客戶名稱、負責人與產品序號。
        </div>

        {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {loadError && <LoadError message={loadError} onRetry={refresh} />}
        {runError && <LoadError message={runError.message} onRetry={() => void open(runError.id)} />}
        {!status && !error && !loadError && <p className="py-10 text-center text-sm text-slate-400">載入中…</p>}
        {status && !enabled && (
          <p className="rounded-md border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
            此環境未啟用 AI 風險助理。
          </p>
        )}

        {enabled && (
          <>
            <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => start('weekly_explain')}
                  disabled={disabled}
                  className="rounded-md bg-[#0086DB] px-4 py-2 text-sm font-medium text-white hover:bg-[#0072bb] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  產生本週上榜原因說明
                </button>
                <span className="text-xs text-slate-500">
                  模型 {status.model}{status.fake ? '（測試用假模型）' : ''}・每次最多 {status.maxSteps} 輪工具呼叫・今日剩餘{' '}
                  {status.remainingToday}／{status.dailyLimit} 次
                </span>
              </div>
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (question.trim()) start('question')
                }}
              >
                <label htmlFor="agent-question" className="sr-only">
                  自由提問
                </label>
                <input
                  id="agent-question"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  maxLength={500}
                  placeholder="問這條線的風險、客訴、維修或點檢…"
                  className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0086DB] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={disabled || !question.trim()}
                  className="rounded-md border border-[#0086DB] px-4 py-2 text-sm font-medium text-[#0086DB] hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  提問
                </button>
              </form>
              <div className="flex flex-wrap gap-2">
                <span className="text-xs text-slate-500">範例：</span>
                {EXAMPLES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700 hover:bg-slate-200"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>

            {run && <RunView run={run} />}

            <section className="rounded-lg border border-slate-200 bg-white">
              <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800">最近的執行</h2>
              {loadError ? (
                <p className="px-4 py-6 text-center text-sm text-slate-400">紀錄載入失敗</p>
              ) : history === null ? (
                <p className="px-4 py-6 text-center text-sm text-slate-400">載入中…</p>
              ) : history.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-slate-400">還沒有執行紀錄</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        onClick={() => open(h.id)}
                        className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-left text-sm hover:bg-slate-50 ${
                          run?.id === h.id ? 'bg-sky-50' : ''
                        }`}
                      >
                        <StatusBadge status={h.status} />
                        <span className="min-w-0 flex-1 truncate text-slate-800">
                          {h.kind === 'weekly_explain' ? '本週上榜原因說明' : h.question}
                        </span>
                        <span className="basis-full text-xs text-slate-500 sm:basis-auto">
                          核對 {percent(h.verifiedRate)}・{h.stepCount} 步・{h.username}・
                          {formatLocalDateTime(h.createdAt).slice(5, 16)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </AppShell>
  )
}
