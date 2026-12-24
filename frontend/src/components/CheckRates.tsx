import type { ReactNode } from 'react'

import type { OverviewChecks } from '../api/client'

const R = 47
const RING = 2 * Math.PI * R

function Donut({ title, rate, color, empty, children }: { title: string; rate: number | null; color: string; empty: string; children: ReactNode }) {
  const text = rate === null ? '—' : `${(rate * 100).toFixed(1)}%`
  return (
    <div className="min-w-0 text-center">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="flex flex-col items-center gap-3">
        <svg viewBox="0 0 120 120" className="w-36 shrink-0" role="img" aria-label={`${title} ${text}`}>
          <circle cx="60" cy="60" r={R} fill="none" stroke="#e8edf3" strokeWidth="16" />
          {!!rate && (
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              stroke={color}
              strokeWidth="16"
              strokeDasharray={`${rate * RING} ${RING}`}
              transform="rotate(-90 60 60)"
            />
          )}
          <text x="60" y="68" textAnchor="middle" fontSize="24" fontWeight="700" fill="#0f172a">
            {text}
          </text>
        </svg>
        <p className="text-sm text-slate-700">{rate === null ? empty : children}</p>
      </div>
    </div>
  )
}

const PLOT_HEIGHT = 190

/** 柏拉圖：長條＝異常次數（由高到低），折線＝累計佔全部異常的百分比；左軸頂端＝全部異常次數，與右軸 100% 對齊。 */
function Pareto({ items, total }: { items: OverviewChecks['items']; total: number }) {
  let sum = 0
  const cumulative = items.map((item) => (sum += item.warn) / total)
  const center = (i: number) => ((i + 0.5) / items.length) * 100
  const ticks = [1, 0.8, 0.6, 0.4, 0.2, 0]
  // 全部異常次數很少時，左軸只標整數
  const counts = total >= 5 ? ticks.map((t) => [t, Math.round(t * total)]) : Array.from({ length: total + 1 }, (_, i) => [i / total, i])
  return (
    <div
      role="group"
      aria-label={`異常項目柏拉圖：${items.map((it, i) => `${it.checkContent} ${it.warn} 次，累計 ${Math.round(cumulative[i] * 100)}%`).join('；')}`}
      className="grid grid-cols-[2rem_minmax(0,1fr)_2.5rem] gap-x-1.5 text-xs text-slate-600"
    >
      <span className="col-span-2 mb-6 whitespace-nowrap">異常次數</span>
      <span className="mb-6 whitespace-nowrap text-right">累計 %</span>
      <div className="relative tabular-nums" style={{ height: PLOT_HEIGHT }}>
        {counts.map(([at, label]) => (
          <span key={at} className="absolute right-0 translate-y-1/2" style={{ bottom: `${at * 100}%` }}>
            {label.toLocaleString()}
          </span>
        ))}
      </div>
      <div className="relative border-b-2 border-slate-700" style={{ height: PLOT_HEIGHT }}>
        {ticks.slice(0, -1).map((t) => (
          <div key={t} className="absolute inset-x-0 border-t border-slate-200" style={{ bottom: `${t * 100}%` }} />
        ))}
        {items.map((item, i) => (
          <div
            key={item.checkContent}
            data-pareto-bar
            title={`${item.checkContent}：${item.warn} 次，累計 ${(cumulative[i] * 100).toFixed(1)}%`}
            className="absolute bottom-0 max-w-20 -translate-x-1/2 rounded-t bg-red-600"
            style={{ left: `${center(i)}%`, width: `${60 / items.length}%`, height: `${(item.warn / total) * 100}%` }}
          />
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <polyline
            points={cumulative.map((c, i) => `${center(i)},${100 - c * 100}`).join(' ')}
            fill="none"
            stroke="#0A4F86"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {cumulative.map((c, i) => (
          <div key={i} className="pointer-events-none absolute" style={{ left: `${center(i)}%`, bottom: `${c * 100}%` }}>
            <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full border-2 border-[#0A4F86] bg-white" />
            <b className="absolute bottom-1.5 -translate-x-1/2 tabular-nums text-[#0A4F86]">{Math.round(c * 100)}%</b>
          </div>
        ))}
      </div>
      <div className="relative tabular-nums" style={{ height: PLOT_HEIGHT }}>
        {ticks.map((t) => (
          <span key={t} className="absolute left-0 translate-y-1/2" style={{ bottom: `${t * 100}%` }}>
            {Math.round(t * 100)}%
          </span>
        ))}
      </div>
      <ul className="col-start-2 mt-2 flex">
        {items.map((item) => (
          <li key={item.checkContent} className="min-w-0 flex-1 px-1 text-center" title={item.checkContent}>
            <b className="block text-sm tabular-nums text-slate-900">{item.warn.toLocaleString()} 次</b>
            <span className="line-clamp-4 break-words text-slate-700">{item.checkContent}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Level 3 點檢（v2.40，spec §45）：異常率、漏檢率環圈圖與異常項目前 5 名柏拉圖（v2.44），數字與點檢看板同一套。 */
export function CheckRates({ data, caption }: { data: OverviewChecks; caption: string }) {
  const n = (v: number) => v.toLocaleString()
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4" aria-label="Level 3 點檢">
      <h2 className="text-base font-semibold text-slate-900">Level 3 點檢</h2>
      <p className="text-xs text-slate-500">{caption}</p>
      <div className="mt-3 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr] lg:divide-x lg:divide-slate-200 lg:[&>*+*]:pl-5">
        <Donut title="異常率" rate={data.warnRate} color="#dc2626" empty="尚無點檢資料">
          異常 <b className="text-lg">{n(data.warn)}</b> 次
          <br />
          已點檢 {n(data.inspected)} 次
        </Donut>
        <Donut title="漏檢率" rate={data.missedRate} color="#d97706" empty="尚無應點檢的時段">
          漏檢 <b className="text-lg">{n(data.missed)}</b> 次
          <br />
          應點檢 {n(data.due)} 次
        </Donut>
        <div className="min-w-0 md:col-span-2 lg:col-span-1">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">異常項目柏拉圖（前 5 名）</h3>
          {data.items.length ? (
            <Pareto items={data.items} total={data.warn} />
          ) : (
            <p className="py-6 text-sm text-slate-500">{data.inspected ? '期間內沒有點檢異常' : '尚無點檢資料'}</p>
          )}
        </div>
      </div>
    </section>
  )
}
