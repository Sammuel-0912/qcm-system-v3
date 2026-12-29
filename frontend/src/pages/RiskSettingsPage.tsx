import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import {
  api,
  type GridSearchResult,
  type RiskPreview,
  type RiskSettings,
  type RiskTier,
  type RiskWeights,
} from '../api/client'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { formatLocalDateTime } from '../utils/datetime'

const TIER_LABELS: Record<RiskTier, string> = { must: '本週必處理', priority: '本週優先', watch: '觀察' }
const card = 'rounded-lg border border-slate-200 bg-white p-5'
const primary =
  'rounded-md bg-[#0086DB] px-4 py-2 text-sm font-medium text-white hover:bg-[#0074bf] disabled:cursor-not-allowed disabled:opacity-50'
const secondary = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback
}

/** 各計分群組的上限合計（每項都拿到上限）；強制上榜、分級不計分，沒有合計。 */
const GROUP_MAX: Record<string, (w: RiskWeights) => number> = {
  severity: (w) => w.level3 + w.depthCap,
  events: (w) => w.repairCap + w.complaintCap,
  execution: (w) => w.checkCap + w.overdueHigh + w.pcnPoints,
}

function maxScore(w: RiskWeights): number {
  return Object.values(GROUP_MAX).reduce((sum, f) => sum + f(w), 0)
}

/** 權重表各區塊的配色，與「本週優先處理清單怎麼排」說明頁一致：嚴重度紫、實際發生藍、管理執行綠、強制上榜紅。 */
const GROUP_STYLE: Record<string, { panel: string; title: string; badge: string }> = {
  severity: {
    panel: 'border-violet-200 border-l-violet-500 bg-violet-50/60',
    title: 'text-violet-800',
    badge: 'bg-violet-100 text-violet-800',
  },
  events: { panel: 'border-sky-200 border-l-sky-500 bg-sky-50/60', title: 'text-sky-800', badge: 'bg-sky-100 text-sky-800' },
  execution: {
    panel: 'border-emerald-200 border-l-emerald-500 bg-emerald-50/60',
    title: 'text-emerald-800',
    badge: 'bg-emerald-100 text-emerald-800',
  },
  forced: { panel: 'border-red-200 border-l-red-500 bg-red-50/60', title: 'text-red-700', badge: 'bg-red-100 text-red-700' },
  tiers: { panel: 'border-slate-200 border-l-slate-500 bg-slate-50', title: 'text-slate-800', badge: 'bg-slate-200 text-slate-700' },
}
const GROUP_NOTE: Record<string, string> = { forced: '符合就直接列入必處理，不看分數', tiers: '依分數分級' }

function pct(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`
}

function tierText(t: RiskTier | null): string {
  return t ? TIER_LABELS[t] : '不列入'
}

/**
 * 風險權重設定（v2.28，spec §33 REQ-RISK-06／08）：全廠共用一套權重。
 * 調整後先預覽清單變化再儲存；網格搜尋以主管的成對比較建議權重，只帶入表單、不自動儲存。
 */
export default function RiskSettingsPage() {
  const [data, setData] = useState<RiskSettings | null>(null)
  const [form, setForm] = useState<RiskWeights>({})
  const [preview, setPreview] = useState<RiskPreview | null>(null)
  const [grid, setGrid] = useState<GridSearchResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function load(next: RiskSettings) {
    setData(next)
    setForm({ ...next.weights })
  }

  useEffect(() => {
    api
      .riskSettings()
      .then((next) => {
        load(next)
        setLoadError(null)
      })
      .catch((err) => setLoadError(errorText(err, '載入失敗')))
  }, [retry])

  async function run<T>(action: () => Promise<T>, done: (r: T) => void) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      done(await action())
    } catch (err) {
      setError(errorText(err, '操作失敗'))
    } finally {
      setBusy(false)
    }
  }

  function set(key: string, value: string) {
    setForm((f) => ({ ...f, [key]: Number(value) }))
    setPreview(null)
  }

  const editable = Boolean(data?.editable)
  const dirty = data ? Object.keys(form).some((k) => form[k] !== data.weights[k]) : false
  const total = data ? maxScore(form) : 0

  return (
    <AppShell title="風險權重設定">
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold text-slate-800">風險優先分數權重（全廠共用）</h2>
          {data?.updatedAt && (
            <span className="text-xs text-slate-400">
              最後修改：{data.updatedBy}・{formatLocalDateTime(data.updatedAt)}
            </span>
          )}
          <Link to="/risk" className="text-sm text-[#0086DB] hover:underline">
            看清單
          </Link>
          <Link to="/admin/risk-compare" className="text-sm text-[#0086DB] hover:underline">
            主管成對比較
          </Link>
        </div>
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>
        )}
        {loadError && <LoadError message={loadError} onRetry={() => setRetry((k) => k + 1)} />}
        {!data && !loadError && <p className="py-10 text-center text-sm text-slate-400">載入中…</p>}

        {data && (
          <>
            <section className={card}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-800">權重</h3>
                <span className={`text-sm ${total === 100 ? 'text-slate-500' : 'font-medium text-amber-700'}`}>
                  滿分（每項都拿到上限）：{total}
                  {total !== 100 && '，建議維持 100，分級門檻才好對照'}
                </span>
              </div>
              <div className="mt-4 space-y-4">
                {Object.entries(data.groups).map(([group, label]) => {
                  const style = GROUP_STYLE[group] ?? GROUP_STYLE.tiers
                  const groupMax = GROUP_MAX[group]
                  return (
                    <div key={group} className={`rounded-lg border border-l-4 p-4 ${style.panel}`}>
                      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h4 className={`text-base font-bold ${style.title}`}>{label}</h4>
                        {groupMax ? (
                          <span className={`rounded px-2 py-0.5 text-xs font-medium tabular-nums ${style.badge}`}>
                            上限合計 {groupMax(form)} 分
                          </span>
                        ) : (
                          GROUP_NOTE[group] && (
                            <span className={`rounded px-2 py-0.5 text-xs ${style.badge}`}>{GROUP_NOTE[group]}</span>
                          )
                        )}
                      </div>
                      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                        {data.params
                          .filter((p) => p.group === group)
                          .map((p) => (
                            <label key={p.key} className="flex items-center justify-between gap-3 text-sm">
                              <span className="text-slate-700">
                                {p.label}
                                {p.hint && <span className="block text-xs text-slate-500">{p.hint}</span>}
                              </span>
                              <span className="flex items-center gap-1 whitespace-nowrap">
                                <input
                                  type="number"
                                  min={p.min}
                                  max={p.max}
                                  value={form[p.key] ?? ''}
                                  disabled={!editable || busy}
                                  onChange={(e) => set(p.key, e.target.value)}
                                  className={`w-20 rounded-md border px-2 py-1 text-right text-sm tabular-nums ${
                                    form[p.key] !== data.weights[p.key] ? 'border-[#0086DB] bg-sky-50' : 'border-slate-300 bg-white'
                                  }`}
                                />
                                <span className="w-6 text-xs text-slate-500">{p.unit}</span>
                              </span>
                            </label>
                          ))}
                      </div>
                    </div>
                  )
                })}
              </div>
              {editable && (
                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    className={secondary}
                    disabled={busy}
                    onClick={() => run(() => api.previewRiskWeights(form), setPreview)}
                  >
                    預覽清單變化
                  </button>
                  <button
                    className={primary}
                    disabled={busy || !dirty}
                    onClick={() =>
                      run(
                        () => api.saveRiskWeights(form),
                        (r) => {
                          load(r)
                          setPreview(null)
                          setNotice('已儲存，清單改用新權重')
                        },
                      )
                    }
                  >
                    儲存
                  </button>
                  <button className={secondary} disabled={busy || !dirty} onClick={() => (setForm({ ...data.weights }), setPreview(null))}>
                    取消修改
                  </button>
                  <button className={secondary} disabled={busy} onClick={() => (setForm({ ...data.defaults }), setPreview(null))}>
                    還原預設
                  </button>
                </div>
              )}
            </section>

            {preview && (
              <section className={card}>
                <h3 className="text-base font-semibold text-slate-800">預覽：{preview.dataset} 的清單會怎麼變</h3>
                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
                  {(['must', 'priority', 'watch'] as RiskTier[]).map((t) => (
                    <div key={t} className="rounded-md bg-slate-50 px-3 py-2">
                      {TIER_LABELS[t]}：{preview.before[t]} → <span className="font-semibold">{preview.after[t]}</span>
                    </div>
                  ))}
                </div>
                {preview.diff.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">清單沒有變化。</p>
                ) : (
                  <table className="mt-3 w-full text-left text-sm">
                    <thead className="text-xs text-slate-500">
                      <tr>
                        <th className="py-1 font-medium">KPOV</th>
                        <th className="py-1 font-medium">站別</th>
                        <th className="py-1 font-medium">分級</th>
                        <th className="py-1 font-medium">分數</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.diff.map((d) => (
                        <tr key={d.key} className="border-t border-slate-100">
                          <td className="py-1.5">
                            {d.kpovName} <span className="font-mono text-xs text-slate-400">{d.kpovNo}</span>
                          </td>
                          <td className="py-1.5">{d.station}</td>
                          <td className={`py-1.5 ${d.fromTier !== d.toTier ? 'font-medium text-[#0086DB]' : 'text-slate-500'}`}>
                            {d.fromTier === d.toTier ? tierText(d.toTier) : `${tierText(d.fromTier)} → ${tierText(d.toTier)}`}
                          </td>
                          <td className="py-1.5 tabular-nums">
                            {d.fromScore ?? '—'} → {d.toScore}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            )}

            <section className={card}>
              <h3 className="text-base font-semibold text-slate-800">用主管判斷校準權重（網格搜尋）</h3>
              <p className="mt-1 text-sm text-slate-500">
                以目前表單的權重為中心，每項試 −、0、＋ 一個步距，找出最符合主管成對比較的組合；一樣好的組合取變動最少的。
                目前共有 {data.judgements.total} 筆比較（你做了 {data.judgements.mine} 筆），至少 {data.judgements.minForSearch}{' '}
                筆才有參考價值。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className={primary} disabled={busy} onClick={() => run(() => api.riskGridSearch(form), setGrid)}>
                  執行網格搜尋
                </button>
                <Link to="/admin/risk-compare" className={secondary}>
                  去做成對比較
                </Link>
              </div>
              {grid && (
                <div className="mt-4 space-y-3 text-sm">
                  {!grid.enough && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
                      只有 {grid.judgements} 筆比較，少於 {grid.minJudgements} 筆：結果僅供參考。
                    </div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="rounded-md bg-slate-50 px-3 py-2">
                      現行權重符合率：<span className="font-semibold">{pct(grid.current.rate)}</span>
                    </div>
                    <div className="rounded-md bg-slate-50 px-3 py-2">
                      建議權重符合率：<span className="font-semibold">{pct(grid.best.rate)}</span>
                    </div>
                    <div className="rounded-md bg-slate-50 px-3 py-2">
                      一樣好的組合：{grid.tied} / {grid.evaluated}
                    </div>
                  </div>
                  {grid.changes.length === 0 ? (
                    grid.best.rate === 1 ? (
                      <p className="text-slate-500">不需要調整：目前的權重已經完全符合主管的判斷。</p>
                    ) : (
                      <p className="text-slate-500">
                        搜尋範圍內（每項 ± 一個步距）找不到更符合的組合。主管的判斷與現行權重差距較大時，可以先手動調整權重、再搜尋一次。
                      </p>
                    )
                  ) : (
                    <>
                      <ul className="list-inside list-disc text-slate-700">
                        {grid.changes.map((c) => (
                          <li key={c.key}>
                            {c.label}：{c.from} → <span className="font-semibold">{c.to}</span>
                          </li>
                        ))}
                      </ul>
                      {editable && (
                        <button
                          className={secondary}
                          onClick={() => {
                            setForm({ ...grid.suggested })
                            setPreview(null)
                            setNotice('已把建議權重帶入表單，請預覽清單變化後再儲存')
                          }}
                        >
                          帶入建議權重
                        </button>
                      )}
                    </>
                  )}
                  {grid.tied > 1 && (
                    <div>
                      <div className="mb-1 text-xs text-slate-500">一樣好的組合裡，各項的範圍（範圍越寬，表示資料越不足以決定這一項）：</div>
                      <div className="flex flex-wrap gap-2">
                        {grid.ranges.map((r) => (
                          <span key={r.key} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                            {r.label}：{r.min === r.max ? r.min : `${r.min}～${r.max}`}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className={card}>
              <h3 className="text-base font-semibold text-slate-800">每週清單快照</h3>
              <p className="mt-1 text-sm text-slate-500">
                每條線每週第一次打開清單時自動存一份（當時的權重與每個 KPOV 的計分明細），之後用來回測權重。
              </p>
              {data.snapshots.length === 0 ? (
                <p className="mt-2 text-sm text-slate-400">這條線還沒有快照。</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {data.snapshots.map((s) => (
                    <li key={s.week}>
                      {s.week}：{s.count} 個 KPOV
                      {s.takenAt && <span className="text-xs text-slate-400">（{formatLocalDateTime(s.takenAt).slice(0, 16)}）</span>}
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
