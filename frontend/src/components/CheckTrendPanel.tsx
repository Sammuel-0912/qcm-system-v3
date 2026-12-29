import { useEffect, useState } from 'react'
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { api, type CheckTrend } from '../api/client'
import { formatLocalDateTime } from '../utils/datetime'
import { LoadError } from './LoadError'

const RANGES = [7, 14, 30] as const
const WARN = '#d97706' // 異常：與看板的「異常」標籤同色系
const MISSED = '#7c3aed' // 漏點檢
// 異常扇形：各點檢項目用不同的暖色，依異常次數由多到少
const WARN_SLICES = ['#b91c1c', '#ea580c', '#f59e0b', '#e11d48', '#c2410c', '#facc15']
// 漏點檢扇形：冷色，和異常的暖色區分
const MISSED_SLICES = ['#6d28d9', '#0ea5e9', '#a21caf', '#38bdf8', '#4f46e5', '#d946ef']

const CARD = 'min-w-0 rounded-lg border border-slate-200 bg-white p-4'

type Row = { date: string; warn: number; missed: number }
type Slice = { name: string; station: string | null; value: number; color: string }

/** 由多到少的項目換成扇形；超過色票數量時，最後一塊合併成「其他」 */
function toSlices(items: { name: string | null; station: string | null; value: number }[], colors: string[]): Slice[] {
  const shown = items.length <= colors.length ? items : items.slice(0, colors.length - 1)
  const rest = items.slice(shown.length)
  const slices = shown.map((i, n) => ({ ...i, name: i.name ?? '—', color: colors[n] }))
  if (rest.length)
    slices.push({ name: `其他 ${rest.length} 項`, station: null, value: rest.reduce((sum, i) => sum + i.value, 0), color: colors[colors.length - 1] })
  return slices
}

function TrendCard({ title, rows, field, label, total, color, textClass, note }: {
  title: string
  rows: Row[]
  field: 'warn' | 'missed'
  label: string
  total: number | undefined
  color: string
  textClass: string
  note: string
}) {
  return (
    <div className={CARD}>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        {total !== undefined && (
          <span className="text-xs text-slate-500">
            {label} <b className={`tabular-nums ${textClass}`}>{total}</b>
          </span>
        )}
      </div>
      <div className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Line type="monotone" dataKey={field} name={label} stroke={color} strokeWidth={2} dot={{ r: 2 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-xs text-slate-400">{note}</p>
    </div>
  )
}

function DistributionCard({ title, slices, label, total, textClass, empty, note }: {
  title: string
  slices: Slice[]
  label: string
  total: number
  textClass: string
  /** 沒有可畫的項目時顯示的文字 */
  empty: string
  note: string
}) {
  return (
    <div className={CARD}>
      <h3 className="mb-2 text-sm font-semibold text-slate-800">{title}</h3>
      {total === 0 ? (
        <p className="py-16 text-center text-sm text-slate-400">{empty}</p>
      ) : (
        <div className="flex flex-col items-center gap-3 2xl:flex-row 2xl:items-center">
          <div className="relative h-44 w-44 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={slices} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="90%" startAngle={90} endAngle={-270} stroke="#fff">
                  {slices.map((s) => (
                    <Cell key={s.color} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: number) => [`${v} 次`, '']} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className={`text-2xl font-bold tabular-nums ${textClass}`}>{total}</span>
              <span className="text-xs text-slate-500">{label}</span>
            </div>
          </div>
          <ul className="grid w-full min-w-0 flex-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2 2xl:grid-cols-1">
            {slices.map((s) => (
              <li key={s.color} className="flex items-start gap-2">
                <span className="mt-1 h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
                <span className="min-w-0 flex-1 leading-snug" title={s.station ? `${s.station}・${s.name}` : s.name}>
                  <span className="line-clamp-2">{s.name}</span>
                  {s.station && <span className="block text-xs text-slate-400">{s.station}</span>}
                </span>
                <span className="shrink-0 tabular-nums text-slate-600">{s.value} 次</span>
              </li>
            ))}
            <li className="pt-1 text-xs text-slate-400 sm:col-span-2 2xl:col-span-1">{note}</li>
          </ul>
        </div>
      )}
    </div>
  )
}

const percent = (part: number, whole: number) => (whole ? (part / whole) * 100 : 0).toFixed(1)

/**
 * 高風險點檢看板上方（spec §18、§55）四張圖：上排＝異常的每日趨勢與項目分布，下排＝漏點檢的每日趨勢與項目分布。
 * 四張圖共用期間（近 7／14／30 天），整條線、不吃下方紀錄的篩選；匯入的歷史點檢數量（spec §19）也算在內。
 * v2.15：都從起算日（預設 10/21，QCM_CHECK_MISSED_FROM）算；「不含星期日」勾選（預設勾）同時控制下方站別卡片。
 */
export function CheckTrendPanel({
  reloadKey,
  excludeOffDays,
  onExcludeOffDaysChange,
}: {
  reloadKey: number
  /** 不算星期日（休息日）；與下方站別卡片共用 */
  excludeOffDays: boolean
  onExcludeOffDaysChange: (value: boolean) => void
}) {
  const [days, setDays] = useState<number>(14)
  const [data, setData] = useState<CheckTrend | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    api
      .checkTrend(days, excludeOffDays)
      .then((d) => alive && setData(d))
      .catch((err) => {
        if (!alive) return
        setData(null)
        setError(err instanceof Error ? err.message : '載入失敗')
      })
    return () => {
      alive = false
    }
  }, [days, excludeOffDays, reloadKey, retry])

  const rows: Row[] = (data?.series ?? []).map((r) => ({ date: r.date.slice(5).replace('-', '/'), warn: r.warn, missed: r.missed }))
  const totals = data?.totals
  const total = totals?.total ?? 0
  const warn = totals?.warn ?? 0
  const missed = totals?.missed ?? 0
  const due = totals?.due ?? 0
  const imported = totals?.imported ?? 0
  const warnSlices = toSlices(
    (data?.items ?? []).filter((i) => i.warn > 0).map((i) => ({ name: i.checkContent, station: i.station, value: i.warn })),
    WARN_SLICES,
  )
  const missedSlices = toSlices(
    (data?.missedItems ?? []).map((i) => ({ name: i.checkContent, station: i.station, value: i.missed })),
    MISSED_SLICES,
  )
  const offDays = data?.excludeOffDays ? '，不含星期日' : ''

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xs font-medium uppercase tracking-wide text-slate-400">高風險點檢趨勢與分布</h2>
        <label className="ml-auto flex items-center gap-1.5 text-sm text-slate-600" title="星期日休息：異常次數、漏點檢與站別卡片都不算星期日">
          <input type="checkbox" checked={excludeOffDays} onChange={(e) => onExcludeOffDaysChange(e.target.checked)} />
          不含星期日
        </label>
        <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-sm" role="group" aria-label="期間">
          {RANGES.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`px-3 py-1 ${days === d ? 'bg-[#0086DB] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              近 {d} 天
            </button>
          ))}
        </div>
      </div>
      {error && <LoadError message={error} onRetry={() => setRetry((k) => k + 1)} />}

      {/* 失敗時不畫卡片，否則會顯示成 0 次、0 異常 */}
      <div className={error ? 'hidden' : 'grid gap-3 lg:grid-cols-2'}>
        <TrendCard
          title="高風險點檢異常趨勢"
          rows={rows}
          field="warn"
          label="異常次數"
          total={totals?.warn}
          color={WARN}
          textClass="text-amber-700"
          note={`依班別的開班日統計（夜班跨午夜算開班當天），自 ${data?.countFrom ?? '—'} 起算${offDays}。${imported > 0 ? `含匯入的歷史點檢 ${imported} 筆。` : ''}`}
        />
        <DistributionCard
          title="高風險異常項目分布"
          slices={warnSlices}
          label="異常次數"
          total={warn}
          textClass="text-amber-700"
          empty={!data ? '載入中…' : total === 0 ? '期間內沒有點檢' : `期間內 ${total} 次點檢都正常，沒有異常`}
          note={`共 ${total} 次點檢${imported > 0 ? `（含匯入 ${imported} 次）` : ''}，異常 ${warn} 次・異常率 ${percent(warn, total)}%`}
        />
        <TrendCard
          title="高風險漏點檢趨勢"
          rows={rows}
          field="missed"
          label="漏點檢數"
          total={totals?.missed}
          color={MISSED}
          textClass="text-violet-700"
          note={`漏點檢＝已結束的點檢時段沒有點檢${data?.trackingFrom ? `，自 ${formatLocalDateTime(data.trackingFrom).slice(0, 10)} 起算${offDays}；整班沒有任何點檢的班別不算` : '；尚無拍照點檢時不計'}。`}
        />
        <DistributionCard
          title="高風險漏點檢項目分布"
          slices={missedSlices}
          label="漏點檢數"
          total={missed}
          textClass="text-violet-700"
          empty={!data ? '載入中…' : due === 0 ? '期間內沒有應點檢的時段' : `期間內 ${due} 次應點檢都有點檢，沒有漏點檢`}
          note={`應點檢 ${due} 次，漏點檢 ${missed} 次・漏檢率 ${percent(missed, due)}%`}
        />
      </div>
    </section>
  )
}
