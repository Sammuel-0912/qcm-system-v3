import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, type RiskPair, type RiskPairSide } from '../api/client'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { LevelChip } from '../components/LevelChip'

function Side({ side, label, onPick, busy }: { side: RiskPairSide; label: string; onPick: () => void; busy: boolean }) {
  const f = side.factors
  const facts: [string, string][] = [
    ['偵測度', `小y ${f.smallY ?? '—'}／大Y ${f.bigY ?? '—'}`],
    ['維修', `${f.repairs} 筆`],
    ['客訴', `${f.complaints} 筆`],
    ['點檢異常／漏檢', `${f.checkWarn} 次／${f.checkMissed} 次`],
    ['改善逾期', f.overdueDays ? `${f.overdueDays} 天` : '無'],
    ['PCN／ECN 未重新評估', f.changes ? `${f.changes} 筆` : '無'],
  ]
  return (
    <div className="flex flex-col rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-2">
        <span className="rounded bg-slate-700 px-2 py-0.5 text-xs font-medium text-white">{label}</span>
        <LevelChip level={f.level} />
      </div>
      <div className="mt-2 text-base font-semibold text-slate-800">{side.kpovName}</div>
      <div className="font-mono text-xs text-slate-500">
        {side.kpovNo}・{side.station}
        {side.equipmentCode ? `・${side.equipmentCode}` : ''}
      </div>
      {side.forced.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {side.forced.map((t) => (
            <span key={t} className="rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-700">
              {t}
            </span>
          ))}
        </div>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd className="text-right tabular-nums text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
      <button
        className="mt-4 rounded-md bg-[#0086DB] px-4 py-2 text-sm font-medium text-white hover:bg-[#0074bf] disabled:opacity-50"
        disabled={busy}
        onClick={onPick}
      >
        {label} 先處理
      </button>
    </div>
  )
}

/**
 * 主管成對比較（v2.28，spec §33 REQ-RISK-09）：兩個 Level 2／3 KPOV 並排，選哪個該先處理。
 * 不顯示目前分數，避免被現行權重帶著走；結果給「風險權重設定」的網格搜尋校準權重。
 */
export default function RiskComparePage() {
  const [pair, setPair] = useState<RiskPair | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<string | null>(null)

  const next = useCallback(async () => {
    setBusy(true)
    setError(null)
    setLoadError(null)
    try {
      setPair(await api.riskPair())
    } catch (err) {
      setPair(null) // 上一組已經判過或跳過，不能再按
      setLoadError(err instanceof Error ? err.message : '載入失敗')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void next()
  }, [next])

  async function pick(choice: 'a' | 'b') {
    if (!pair?.a || !pair.b) return
    setBusy(true)
    setError(null)
    try {
      await api.judgeRiskPair(pair.a.key, pair.b.key, choice)
      const chosen = choice === 'a' ? pair.a : pair.b
      setLast(`已記錄：${chosen.kpovName}（${chosen.station}）先處理`)
      await next()
    } catch (err) {
      setError(err instanceof Error ? err.message : '記錄失敗')
      setBusy(false)
    }
  }

  async function undo() {
    setBusy(true)
    setError(null)
    try {
      await api.undoRiskJudgement()
      setLast('已收回上一筆')
      await next()
    } catch (err) {
      setError(err instanceof Error ? err.message : '收回失敗')
      setBusy(false)
    }
  }

  const progress = pair?.progress
  return (
    <AppShell title="主管成對比較">
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold text-slate-800">兩個 KPOV，哪個該先處理？</h2>
          {progress && (
            <span className="text-sm text-slate-500">
              你已比較 {progress.mine} 筆・全部主管 {progress.total} 筆（網格搜尋建議至少 {progress.minForSearch} 筆）
            </span>
          )}
          <Link to="/admin/risk" className="text-sm text-[#0086DB] hover:underline">
            回權重設定
          </Link>
        </div>
        <p className="text-sm text-slate-500">
          依現場經驗判斷即可，不需要算分數。分不出來就按「跳過」。每組只會出現一次；系統優先出目前分數相近、最需要判斷的組合。
        </p>
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {last && <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{last}</div>}
        {loadError && <LoadError message={loadError} onRetry={() => void next()} />}
        {!pair && !error && !loadError && <p className="py-10 text-center text-sm text-slate-400">載入中…</p>}

        {pair && (!pair.a || !pair.b) && (
          <p className="rounded-lg border border-slate-200 bg-white py-10 text-center text-sm text-slate-500">
            這條線能比較的組合都比完了。
          </p>
        )}
        {pair?.a && pair.b && (
          <div className="grid gap-4 md:grid-cols-2">
            <Side side={pair.a} label="A" onPick={() => void pick('a')} busy={busy} />
            <Side side={pair.b} label="B" onPick={() => void pick('b')} busy={busy} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {pair?.a && (
            <button
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              disabled={busy}
              onClick={() => void next()}
            >
              跳過
            </button>
          )}
          <button
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            disabled={busy || !progress?.mine}
            onClick={() => void undo()}
          >
            收回上一筆
          </button>
        </div>
      </main>
    </AppShell>
  )
}
