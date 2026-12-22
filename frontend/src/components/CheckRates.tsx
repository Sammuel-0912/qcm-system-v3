import type { ReactNode } from 'react'

import type { OverviewChecks } from '../api/client'

const R = 47
const RING = 2 * Math.PI * R

function Donut({ title, rate, color, empty, children }: { title: string; rate: number | null; color: string; empty: string; children: ReactNode }) {
  const text = rate === null ? '—' : `${(rate * 100).toFixed(1)}%`
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="flex flex-wrap items-center gap-3">
        <svg viewBox="0 0 120 120" className="w-28 shrink-0" role="img" aria-label={`${title} ${text}`}>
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

/** Level 3 點檢（v2.40，spec §45）：異常率、漏檢率環圈圖與異常項目前 5 名，數字與點檢看板同一套。 */
export function CheckRates({ data, caption }: { data: OverviewChecks; caption: string }) {
  const n = (v: number) => v.toLocaleString()
  const max = data.items[0]?.warn ?? 1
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
          <h3 className="mb-2 text-sm font-semibold text-slate-900">異常項目（前 5 名）</h3>
          {data.items.length === 0 && (
            <p className="py-6 text-sm text-slate-500">{data.inspected ? '期間內沒有點檢異常' : '尚無點檢資料'}</p>
          )}
          <ul className="space-y-2.5">
            {data.items.map((item) => (
              <li key={item.checkContent} className="text-sm">
                <div className="flex items-end justify-between gap-3">
                  <span className="min-w-0 break-words text-slate-800">{item.checkContent}</span>
                  <b className="tabular-nums">{n(item.warn)}</b>
                </div>
                <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-red-600" style={{ width: `${(item.warn / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
