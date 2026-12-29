import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, type RiskItem, type RiskPriority, type RiskTier } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { LevelChip } from '../components/LevelChip'
import { formatLocalDateTime } from '../utils/datetime'

const TIERS: { tier: RiskTier; hint: string; tone: string; badge: string }[] = [
  { tier: 'must', hint: '強制上榜，或分數達必處理門檻', tone: 'border-red-200 bg-red-50', badge: 'bg-red-600 text-white' },
  { tier: 'priority', hint: '分數達本週優先門檻', tone: 'border-amber-200 bg-amber-50', badge: 'bg-amber-500 text-white' },
  { tier: 'watch', hint: '分數達觀察門檻', tone: 'border-slate-200 bg-slate-50', badge: 'bg-slate-500 text-white' },
]

const POINT_LABELS: [keyof RiskItem['points'], string][] = [
  ['level', 'Level'],
  ['depth', '偵測深度'],
  ['repair', '維修'],
  ['complaint', '客訴'],
  ['check', '點檢'],
  ['overdue', '改善逾期'],
  ['pcn', 'PCN／ECN'],
]

function ScoreBar({ item, max }: { item: RiskItem; max: number }) {
  const title = POINT_LABELS.filter(([k]) => item.points[k])
    .map(([k, label]) => `${label} ${item.points[k]}`)
    .join('＋')
  return (
    <div className="flex items-center gap-2" title={title}>
      <span className="w-8 text-right text-base font-semibold tabular-nums text-slate-800">{item.score}</span>
      <div className="h-2 w-24 overflow-hidden rounded bg-slate-200">
        <div className="h-full bg-[#0086DB]" style={{ width: `${Math.min(100, (item.score / Math.max(1, max)) * 100)}%` }} />
      </div>
    </div>
  )
}

function Row({ item, rank, max }: { item: RiskItem; rank: number; max: number }) {
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="px-3 py-2 text-center tabular-nums text-slate-500">{rank}</td>
      <td className="px-3 py-2">
        <div className="font-medium text-slate-800">{item.kpovName}</div>
        <div className="font-mono text-xs text-slate-500">
          {item.kpovNo ?? '—'}
          {item.equipmentCode ? `・${item.equipmentCode}` : ''}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-slate-700">{item.station}</td>
      <td className="px-3 py-2">
        <LevelChip level={item.factors.level} />
      </td>
      <td className="px-3 py-2">
        <ScoreBar item={item} max={max} />
      </td>
      <td className="px-3 py-2 text-sm text-slate-700">
        {item.forced.length > 0 && (
          <div className="mb-1 flex flex-wrap gap-1">
            {item.forced.map((f) => (
              <span key={f} className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">
                強制：{f}
              </span>
            ))}
          </div>
        )}
        <span>{item.reasons.join('＋')}</span>
        {item.overflow && (
          <div className="mt-1 text-xs text-amber-700">分數已達必處理門檻，但本週必處理名額已滿</div>
        )}
      </td>
    </tr>
  )
}

/**
 * 本週優先處理清單（v2.28，spec §33）：目前 Level 2／3 的 KPOV 依風險優先分數分級，每筆列出上榜原因。
 * 權重全廠共用一套，由管理者在「風險權重設定」調整。
 */
export default function RiskPriorityPage() {
  const { isAdmin } = useAuth()
  const [data, setData] = useState<RiskPriority | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api
      .riskPriority()
      .then((d) => {
        setData(d)
        setError(null)
      })
      .catch((err) => setError(err instanceof Error ? err.message : '載入失敗'))
  }, [])

  useEffect(load, [load])

  const w = data?.weights
  return (
    <AppShell title="本週優先處理清單">
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold text-slate-800">{data?.dataset ?? '…'}</h2>
          {data && (
            <span className="text-sm text-slate-500">
              {data.snapshot.week}・計算時間 {formatLocalDateTime(data.generatedAt).slice(0, 16)}
            </span>
          )}
          {isAdmin && (
            <Link to="/admin/risk" className="text-sm text-[#0086DB] hover:underline">
              調整權重
            </Link>
          )}
        </div>
        {error && <LoadError message={error} onRetry={load} />}
        {!data && !error && <p className="py-10 text-center text-sm text-slate-400">載入中…</p>}

        {data && w && (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              {TIERS.map(({ tier, hint, tone }) => (
                <div key={tier} className={`rounded-lg border p-4 ${tone}`}>
                  <div className="text-sm text-slate-600">{data.tierLabels[tier]}</div>
                  <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-800">{data.counts[tier]}</div>
                  <div className="mt-1 text-xs text-slate-500">{hint}</div>
                </div>
              ))}
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-sm text-slate-600">Level 2／3 KPOV</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-800">{data.counts.total}</div>
                <div className="mt-1 text-xs text-slate-500">低於 {w.tierWatch} 分不列入：{data.counts.below}</div>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              門檻：必處理 ≥ {w.tierMust} 分（最多 {w.mustLimit} 筆，強制上榜一律列出）、優先 ≥ {w.tierPriority} 分、觀察 ≥{' '}
              {w.tierWatch} 分。強制上榜：近 {w.escalationDays} 天 Level 惡化、Level 3 且近 {w.complaintDays} 天有客訴、改善逾期超過{' '}
              {w.forcedOverdueDays} 天。滑過分數可看各項分數。
            </p>

            {TIERS.map(({ tier, badge }) => {
              const rows = data.items.filter((r) => r.tier === tier)
              return (
                <section key={tier} className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${badge}`}>{data.tierLabels[tier]}</span>
                    <span className="text-sm text-slate-500">{rows.length} 筆</span>
                  </div>
                  {rows.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-slate-400">沒有項目</p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-700 text-xs text-white">
                        <tr>
                          {['#', 'KPOV', '站別', 'Level', '分數', '上榜原因'].map((h) => (
                            <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => (
                          <Row key={r.key} item={r} rank={i + 1} max={data.maxScore} />
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              )
            })}
          </>
        )}
      </main>
    </AppShell>
  )
}
