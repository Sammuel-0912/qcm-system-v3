import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import type { StationKpovLevels, StationRef } from '../api/client'
import { LEVEL_COLORS } from '../constants'

type Props = {
  scopeLabel: string
  /** null＝載入中 */
  data: StationKpovLevels | null
  /** 載入失敗（訊息與重試由外層顯示） */
  failed?: boolean
}

const VIEWS = [
  ['baseline', '基準'],
  ['current', '現況'],
] as const
type View = (typeof VIEWS)[number][0]

// 與象限圖同色；柱子再加深色描邊，淺色底上才看得清楚
const LEVELS = [0, 1, 2, 3]
const STROKES: Record<number, string> = { 0: '#34A86A', 1: '#4A9FD8', 2: '#C9B930', 3: '#D27FD2' }
const TICK_CHARS = 4
const STATION_WIDTH = 56

// 站名用後端給的現場名稱（與站別風險地圖一致），去掉「（人工三）」這類括號補註
function tickName(s: StationRef): string {
  return s.displayName.replace(/（[^）]*）$/, '').trim() || s.station
}

/** X 軸站名分行：先在「/」斷開，每行最多 4 字，避免相鄰站名黏在一起；「/」跟著前一行 */
function tickLines(name: string): string[] {
  return name.split('/').flatMap((part, i, all) => {
    const p = part.trim()
    const lines = Array.from({ length: Math.ceil(p.length / TICK_CHARS) }, (_, n) =>
      p.slice(n * TICK_CHARS, (n + 1) * TICK_CHARS),
    )
    if (i < all.length - 1 && lines.length) lines[lines.length - 1] += '/'
    return lines
  })
}

/**
 * 站別 Level 分佈（v2.59，spec §64）：每站一根柱子，由下而上疊 Level 0～3 的 KPOV 個數。
 * 現況與象限圖、站別風險地圖同一套算法；站序由後端排好，照順序畫。
 */
export function StationLevelChart({ scopeLabel, data, failed }: Props) {
  const [view, setView] = useState<View>('current')
  const stations = data?.stations ?? []
  const countsOf = (s: (typeof stations)[number]) => (view === 'baseline' ? s.counts : s.current)
  // X 軸用設備代碼：不同設備可能同站名，用站名當鍵 Tooltip 會指到同一站
  const names = new Map(stations.map((s) => [s.equipmentCode, tickName(s)]))
  const rows = stations.map((s) => ({
    code: s.equipmentCode,
    ...Object.fromEntries(LEVELS.map((l) => [`L${l}`, countsOf(s)[String(l)] ?? 0])),
  }))
  const total = stations.reduce((sum, s) => sum + LEVELS.reduce((n, l) => n + (countsOf(s)[String(l)] ?? 0), 0), 0)
  const unrated = view === 'baseline' ? data?.unrated : data?.unratedCurrent

  const tick = ({ x, y, payload }: { x: number; y: number; payload: { value: string } }) => (
    <text x={x} y={y} textAnchor="middle" fontSize={11} fill="#334155">
      {tickLines(names.get(payload.value) ?? '').map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 10 : 14}>
          {line}
        </tspan>
      ))}
    </text>
  )

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base font-semibold text-slate-900">站別 Level 分佈</h2>
        <span className="text-sm text-slate-500">
          {scopeLabel}
          {data && `・共 ${total.toLocaleString()} 項 KPOV`}
        </span>
        <div className="ml-auto inline-flex rounded-md border border-slate-300 bg-white p-0.5" role="group" aria-label="站別 Level 分佈檢視">
          {VIEWS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={`rounded px-3 py-1 text-sm font-medium transition ${
                view === value ? 'bg-[#0086DB] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {failed ? null : !data ? (
        <p className="py-8 text-center text-sm text-slate-400">載入中…</p>
      ) : total === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400">尚無 KPOV 資料</p>
      ) : (
        // 站多、畫面窄時在框內左右捲動
        <div className="overflow-x-auto">
          <div style={{ minWidth: rows.length * STATION_WIDTH }} className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 12, right: 8, bottom: 8, left: -16 }} barCategoryGap="12%">
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="code" interval={0} tick={tick} height={58} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  itemStyle={{ color: '#1e293b' }}
                  labelFormatter={(code) => names.get(String(code)) ?? code}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12 }}
                  formatter={(value: string) => <span className="text-slate-700">{value}</span>}
                />
                {LEVELS.map((l) => (
                  <Bar
                    key={l}
                    dataKey={`L${l}`}
                    name={`Level ${l}`}
                    stackId="level"
                    fill={LEVEL_COLORS[l]}
                    stroke={STROKES[l]}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      {!!unrated && <p className="mt-1 text-center text-xs text-slate-500">另有 {unrated} 項 KPOV 算不出 Level，未畫入圖中</p>}
    </div>
  )
}
