import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

/** WJ1～WJ8 固定顏色（已檢查色弱可分辨），選了別的廠也不換色 */
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']

/** YYYY-MM → 4月；YYYY-MM-DD → 4/5 */
export function shortLabel(bucket: string) {
  const [, month, day] = bucket.split('-').map(Number)
  return day ? `${month}/${day}` : `${month}月`
}
export function fullLabel(bucket: string) {
  const [year, month, day] = bucket.split('-').map(Number)
  return `${year} 年 ${month} 月${day ? ` ${day} 日` : ''}`
}

type Props = {
  buckets: string[]
  series: { plant: string; trend: number[] }[]
  selected: string | null
  onToggle: (plant: string) => void
  /** 圖例的數字：件數用加總，狀態（例：惡化中的項數）用最後一點 */
  legend?: 'sum' | 'last'
}

/** 八個廠區隨時間的件數（v2.52，spec §57）：點圖例或折線選廠區，其他線變淡 */
export function PlantTrend({ buckets, series, selected, onToggle, legend = 'sum' }: Props) {
  const lines = series.map((s, i) => ({ ...s, color: COLORS[i], total: legend === 'last' ? (s.trend[s.trend.length - 1] ?? 0) : s.trend.reduce((a, b) => a + b, 0) }))
  const data = buckets.map((bucket, i) => ({ bucket, ...Object.fromEntries(lines.map((l) => [l.plant, l.trend[i]])) }))
  // 後畫的在上面：數字大的壓過 0 的線，選到的廠最上面
  const ordered = [...lines].sort((a, b) => Number(a.plant === selected) - Number(b.plant === selected) || a.total - b.total)

  return (
    <>
      <div className="h-64" data-trend>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 14, bottom: 0, left: -18 }}>
            <CartesianGrid vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="bucket" tickFormatter={shortLabel} tick={{ fontSize: 12, fill: '#475569' }} tickLine={false} stroke="#64748b" minTickGap={10} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} tickLine={false} axisLine={false} />
            <Tooltip
              isAnimationActive={false}
              content={({ active, label }) => {
                const i = buckets.indexOf(String(label))
                if (!active || i < 0) return null
                return (
                  <div className="rounded-md bg-slate-900 px-3 py-2 text-[13px] text-white">
                    <p className="mb-1 font-semibold">{fullLabel(buckets[i])}</p>
                    <ul className="grid grid-cols-2 gap-x-4">
                      {lines.map((l) => (
                        <li key={l.plant} className="flex items-center gap-1.5 tabular-nums">
                          <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                          {l.plant} <b className="ml-auto">{l.trend[i]}</b>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              }}
            />
            {ordered.map((l) => {
              const dim = !!selected && selected !== l.plant
              return (
                <Line
                  key={l.plant}
                  dataKey={l.plant}
                  stroke={l.color}
                  strokeWidth={selected === l.plant ? 3.5 : 2}
                  strokeOpacity={dim ? 0.2 : 1}
                  dot={buckets.length <= 12 && !dim ? { r: 3, fill: l.color, strokeWidth: 0 } : false}
                  activeDot={dim ? false : { r: 5 }}
                  isAnimationActive={false}
                  onClick={() => onToggle(l.plant)}
                  className="cursor-pointer"
                />
              )
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div role="group" aria-label="廠區" className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {lines.map((l) => {
          const on = selected === l.plant
          return (
            <button
              key={l.plant}
              type="button"
              data-line={l.plant}
              aria-pressed={on}
              onClick={() => onToggle(l.plant)}
              className={`flex h-9 items-center gap-2 rounded-md border px-2.5 text-sm ${
                on ? 'border-[#0076C8] bg-[#E0F1FC] ring-1 ring-[#0076C8]' : 'border-slate-300 bg-white hover:bg-slate-50'
              } ${selected && !on ? 'opacity-60' : ''}`}
            >
              <span aria-hidden className="h-1 w-4 rounded-full" style={{ background: l.color }} />
              {l.plant}
              <b className="ml-auto tabular-nums">{l.total}</b>
            </button>
          )
        })}
      </div>
    </>
  )
}
