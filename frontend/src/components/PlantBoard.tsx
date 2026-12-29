import { useEffect, useRef, useState, type ReactNode } from 'react'

import { api, type BoardCounts, type ChangeWindow, type LevelTuple, type PlantBoardData, type PlantRow } from '../api/client'
import { LEVEL_COLORS, LEVEL_STROKES } from '../constants'
import { ACTIVE_REGION } from '../regions'
import { PlantTrend } from './PlantTrend'
import { LoadError } from './LoadError'
import { SiteMap } from './SiteMap'

const BLUE = '#0076C8'
const NAVY = '#0A4F86'
const RED = '#DC2626'
const GREEN = '#059669'
const ORANGE = '#C2410C'
const LEVELS = [3, 2, 1, 0] as const
const TOP_KPOVS = 5
// 點檢與漏點檢隨時間變化，每分鐘重抓
const REFRESH_MS = 60_000

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
const ratio = (a: number, b: number) => (b ? a / b : 0)
// 沒有分母時顯示 0%（使用者指定：沒有資料就 0）
const pct = (a: number, b: number, digits = 1) => (b ? `${(ratio(a, b) * 100).toFixed(digits)}%` : '0%')

type Metric = {
  id: string
  title: string
  color: string
  num: (c: BoardCounts) => number
  /** 有分母的是比率 */
  den?: (c: BoardCounts) => number
  unit: string
  numLabel: string
  denLabel?: string
}

/** 六張數字卡（v2.52，spec §57）；高風險＝Level 3 */
const METRICS: Metric[] = [
  { id: 'highRisk', title: '高風險項目數', color: LEVEL_STROKES[3], num: (c) => c.levels[3], unit: '項', numLabel: '高風險項目' },
  { id: 'highRiskShare', title: '高風險佔比', color: LEVEL_STROKES[3], num: (c) => c.levels[3], den: (c) => sum(c.levels), unit: '項', numLabel: '高風險項目', denLabel: '全部項目' },
  { id: 'worsened', title: '等級惡化數', color: ORANGE, num: (c) => c.worsened, unit: '項', numLabel: '等級惡化' },
  { id: 'warnRate', title: '高風險項目異常率', color: RED, num: (c) => c.checks.warn, den: (c) => c.checks.inspected, unit: '次', numLabel: '異常', denLabel: '已點檢' },
  { id: 'missedRate', title: '高風險項目漏點率', color: NAVY, num: (c) => c.checks.missed, den: (c) => c.checks.due, unit: '次', numLabel: '漏點檢', denLabel: '應點檢' },
  { id: 'closed', title: '異常改善結案率', color: GREEN, num: (c) => c.eightD.done, den: (c) => c.eightD.total, unit: '件', numLabel: '已結案', denLabel: '全部' },
]
const metricText = (m: Metric, c: BoardCounts) => (m.den ? pct(m.num(c), m.den(c)) : m.num(c).toLocaleString())
const metricDetail = (m: Metric, c: BoardCounts) =>
  `${m.numLabel} ${m.num(c).toLocaleString()} ${m.unit}` + (m.den ? `／${m.denLabel} ${m.den(c).toLocaleString()} ${m.unit}` : '')

/** 能整除成 4 格的刻度上限 */
function niceMax(value: number): number {
  for (let unit = 1; ; unit *= 10)
    for (const step of [4, 8, 12, 16, 20]) if (step * unit >= value) return step * unit
}

function total(rows: PlantRow[]): BoardCounts {
  const add = (pick: (p: PlantRow) => number) => sum(rows.map(pick))
  return {
    levels: [0, 1, 2, 3].map((l) => add((p) => p.levels[l])) as LevelTuple,
    worsened: add((p) => p.worsened),
    eightD: { done: add((p) => p.eightD.done), total: add((p) => p.eightD.total), overdue: add((p) => p.eightD.overdue) },
    checks: {
      inspected: add((p) => p.checks.inspected),
      warn: add((p) => p.checks.warn),
      due: add((p) => p.checks.due),
      missed: add((p) => p.checks.missed),
    },
  }
}

/** 同名 KPOV 跨廠合併；plants 為各廠筆數 */
function mergeKpovs(rows: PlantRow[], kind: RecordKind) {
  const found = new Map<string, { name: string; count: number; plants: string[] }>()
  for (const p of rows)
    for (const { name, count } of p[kind].kpovs) {
      const k = found.get(name) ?? { name, count: 0, plants: [] }
      k.count += count
      k.plants.push(`${p.plant}：${count} 筆`)
      found.set(name, k)
    }
  return [...found.values()].sort((a, b) => b.count - a.count)
}

type RecordKind = 'repairs' | 'complaintRecords'
const RANGE_NAME: Record<ChangeWindow, string> = { day: '近 7 天', week: '近 7 天', month: '近 30 天', year: '近 12 個月' }

type Props = {
  window: ChangeWindow
  reloadKey: number
  /** 進入該廠的總覽 */
  onEnter: (plant: string) => void
}

/**
 * 總覽的 Delta 層（v2.46，spec §51；v2.52 改版，§57）。數字卡固定是全公司：點卡片帶出 WJ1～WJ8 的該項指標，
 * 再點廠區展開數量與各線明細；選到的廠區同時套用到趨勢圖與 KPOV。
 */
export function PlantBoard({ window, reloadKey, onEnter }: Props) {
  const [data, setData] = useState<PlantBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [levelUnit, setLevelUnit] = useState<'share' | 'count'>('share')
  const [metricId, setMetricId] = useState(METRICS[0].id)
  const [kind, setKind] = useState<RecordKind>('repairs')

  useEffect(() => {
    let alive = true
    const load = (silent: boolean) =>
      api
        .plantBoard(window)
        .then((d) => {
          if (!alive) return
          setData(d)
          setError(null)
        })
        .catch((err) => alive && !silent && setError(err instanceof Error ? err.message : '載入失敗'))
    void load(false)
    const timer = setInterval(() => void load(true), REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [window, reloadKey, retry])

  if (error) return <LoadError message={error} onRetry={() => setRetry((k) => k + 1)} />
  if (!data) return <div className="py-20 text-center text-slate-500">載入中…</div>

  const rows = data.plants
  const current = rows.find((p) => p.plant === selected)
  const all = total(rows)
  const metric = METRICS.find((m) => m.id === metricId)!
  const toggle = (plant: string) => setSelected((s) => (s === plant ? null : plant))
  // 沒有資料的廠排在最後面
  const ranked = (compare: (a: PlantRow, b: PlantRow) => number) =>
    [...rows].sort((a, b) => Number(!a.lines) - Number(!b.lines) || compare(a, b))
  const pick = (p: PlantRow, tip: string) => ({
    id: p.plant,
    label: p.plant,
    tip: `${p.plant}\n${tip}`,
    dim: !!current && current !== p,
    onClick: () => toggle(p.plant),
  })

  const byShare = levelUnit === 'share'
  const levelMax = byShare ? 100 : niceMax(Math.max(1, ...rows.map((p) => sum(p.levels))))
  const complaintMax = niceMax(Math.max(1, ...rows.map((p) => p.complaints)))
  const warnRate = (p: PlantRow) => ratio(p.checks.warn, p.checks.inspected) * 100
  const missedRate = (p: PlantRow) => ratio(p.checks.missed, p.checks.due) * 100
  const checkMax = Math.min(100, niceMax(Math.max(1, ...rows.flatMap((p) => [warnRate(p), missedRate(p)]))))
  const kpovs = mergeKpovs(current ? [current] : rows, kind)

  return (
    <TipArea busy={data.window !== window}>
      <section aria-label="關鍵數字" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {METRICS.map((m) => {
          const on = m === metric
          return (
            <button
              key={m.id}
              type="button"
              data-kpi={m.id}
              aria-pressed={on}
              onClick={() => setMetricId(m.id)}
              className={`relative rounded-lg px-2 py-3.5 text-center text-white transition ${
                on ? 'bg-[#0A3D68] ring-2 ring-[#0A3D68] ring-offset-2' : 'bg-[#0076C8] hover:bg-[#0067AE]'
              }`}
            >
              <span className="block text-sm font-bold">{m.title}</span>
              <span className="block text-3xl font-bold leading-tight tabular-nums sm:text-4xl">{metricText(m, all)}</span>
              {on && <span aria-hidden className="absolute left-1/2 top-full -translate-x-1/2 border-x-8 border-t-8 border-x-transparent border-t-[#0A3D68]" />}
            </button>
          )
        })}
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="order-2 grid lg:order-1">
          <Card title="據點地圖">
            <SiteMap
              tip={[ACTIVE_REGION, ...METRICS.map((m) => `${m.title} ${metricText(m, all)}`)].join('\n')}
              onSelect={() => setSelected(null)}
            />
          </Card>
        </div>
        <div className="order-1 grid lg:order-2">
          <Card title={`各廠${metric.title}`}>
            <PlantMetric rows={rows} metric={metric} selected={selected} onToggle={toggle} onEnter={onEnter} />
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
        <Card
          title="品控力等級分布"
          extra={<Toggle value={levelUnit} options={[['share', '佔比'], ['count', '件數']]} onChange={setLevelUnit} />}
        >
          <Columns
            max={levelMax}
            unit={byShare ? '%' : ''}
            items={rows.map((p) => {
              const n = sum(p.levels)
              return {
                ...pick(p, LEVELS.map((l) => `Level ${l}：${p.levels[l]}（${pct(p.levels[l], n)}）`).join('\n')),
                stacks: [
                  [...LEVELS].map((l) => ({
                    size: byShare ? ratio(p.levels[l], n) : p.levels[l] / levelMax,
                    color: LEVEL_COLORS[l],
                    border: LEVEL_STROKES[l],
                  })),
                ],
              }
            })}
          />
          <Legend items={LEVELS.map((l) => [`Level ${l}`, LEVEL_COLORS[l]])} className="mt-2.5" />
        </Card>
        <Card title="客訴筆數">
          <Columns
            max={complaintMax}
            items={rows.map((p) => ({
              ...pick(p, `客訴 ${p.complaints} 筆`),
              note: p.complaints,
              stacks: [[{ size: p.complaints / complaintMax, color: NAVY }]],
            }))}
          />
        </Card>

        <Card title="異常改善結案率">
          <Bars
            items={ranked((a, b) => ratio(a.eightD.done, a.eightD.total) - ratio(b.eightD.done, b.eightD.total)).map((p) => ({
              ...pick(p, `已結案 ${p.eightD.done}／${p.eightD.total}\n逾期 ${p.eightD.overdue}`),
              parts: [{ size: ratio(p.eightD.done, p.eightD.total), color: GREEN }],
              value: <Value n={pct(p.eightD.done, p.eightD.total, 0)} unit={`逾期 ${p.eightD.overdue}`} />,
            }))}
          />
        </Card>
        <Card title="高風險項目點檢" legend={[['異常率', RED], ['漏點率', NAVY]]}>
          <Columns
            max={checkMax}
            unit="%"
            tall
            items={rows.map((p) => ({
              ...pick(
                p,
                `異常率 ${pct(p.checks.warn, p.checks.inspected)}（${p.checks.warn}／${p.checks.inspected}）\n漏點率 ${pct(p.checks.missed, p.checks.due)}（${p.checks.missed}／${p.checks.due}）`,
              ),
              stacks: [
                [{ size: warnRate(p) / checkMax, color: RED }],
                [{ size: missedRate(p) / checkMax, color: NAVY }],
              ],
            }))}
          />
        </Card>

        <Card
          title={`各廠趨勢（${RANGE_NAME[data.window]}）`}
          extra={<Toggle value={kind} options={[['repairs', '維修件數'], ['complaintRecords', '客訴筆數']]} onChange={setKind} />}
        >
          <PlantTrend
            buckets={data.buckets}
            series={rows.map((p) => ({ plant: p.plant, trend: p[kind].trend }))}
            selected={selected}
            onToggle={toggle}
          />
        </Card>
        <Card
          title={current ? `${current.plant} 常見 KPOV（前 5 名）` : '跨廠共通 KPOV（前 5 名）'}
          extra={
            current && (
              <button type="button" onClick={() => setSelected(null)} className="h-9 rounded-md border border-[#0076C8] px-3 text-sm font-semibold text-[#0076C8] hover:bg-[#EEF6FC]">
                看全部
              </button>
            )
          }
        >
          {kpovs.length ? (
            <Bars
              wideLabel
              items={kpovs.slice(0, TOP_KPOVS).map((k) => ({
                id: k.name,
                label: k.name,
                tip: [k.name, ...k.plants, `佔 ${pct(k.count, sum(kpovs.map((x) => x.count)))}`].join('\n'),
                parts: [{ size: k.count / kpovs[0].count, color: BLUE }],
                value: <Value n={k.count} unit="筆" />,
              }))}
            />
          ) : (
            <p className="flex flex-1 items-center justify-center py-10 text-slate-500">0 筆</p>
          )}
        </Card>
      </div>
    </TipArea>
  )
}

type PlantMetricProps = {
  rows: PlantRow[]
  metric: Metric
  selected: string | null
  onToggle: (plant: string) => void
  onEnter: (plant: string) => void
}

/** 一項指標的 WJ1～WJ8；點廠區在原地展開數量與各線明細 */
function PlantMetric({ rows, metric, selected, onToggle, onEnter }: PlantMetricProps) {
  const size = (c: BoardCounts) => (metric.den ? ratio(metric.num(c), metric.den(c)) : metric.num(c))
  // 結案率看離 100% 多遠，其他用最大的廠當滿格，數字小也分得出高低
  const max = metric.id === 'closed' ? 1 : Math.max(...rows.map(size)) || 1
  return (
    <ul className="flex flex-1 flex-col justify-evenly gap-1">
      {rows.map((p) => {
        const open = selected === p.plant
        return (
          <li key={p.plant} className={`rounded-md border ${open ? 'border-[#0076C8] bg-[#EEF6FC]' : 'border-transparent'}`}>
            <button
              type="button"
              data-plant={p.plant}
              aria-expanded={open}
              onClick={() => onToggle(p.plant)}
              className="grid min-h-10 w-full grid-cols-[3rem_minmax(0,1fr)_4.5rem_0.75rem] items-center gap-2.5 rounded-md px-2 text-left hover:bg-[#EEF6FC]"
            >
              <b className="text-[#0A4F86]">{p.plant}</b>
              <span className="h-5 rounded bg-slate-100">
                <span className="block h-full rounded-r" style={{ width: `${(size(p) / max) * 100}%`, background: metric.color }} />
              </span>
              <span className="whitespace-nowrap text-right tabular-nums">
                <b>{metricText(metric, p)}</b>
                {!metric.den && <span className="text-sm text-slate-700"> {metric.unit}</span>}
              </span>
              <svg viewBox="0 0 12 12" aria-hidden className={`h-3 w-3 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M2 4l4 4 4-4" />
              </svg>
            </button>
            {open && (
              <div data-detail={p.plant} className="space-y-2 px-2 pb-3 pt-1 text-sm">
                {p.lines ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <b>{metricDetail(metric, p)}</b>
                      <button type="button" onClick={() => onEnter(p.plant)} className="h-9 rounded-md bg-[#0076C8] px-3 font-semibold text-white hover:bg-[#0067AE]">
                        進入 {p.plant} 總覽
                      </button>
                    </div>
                    <ul className="divide-y divide-slate-200 border-t border-slate-200">
                      {p.byLine.map((l) => (
                        <li key={l.dataset} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                          <span>{l.dataset}</span>
                          <span className="tabular-nums text-slate-700">
                            {metricDetail(metric, l)}
                            {metric.den && <b className="ml-2 text-slate-900">{metricText(metric, l)}</b>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-slate-600">尚未匯入資料</p>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** 滑過或以鍵盤移到有 data-tip 的圖形時顯示說明 */
function TipArea({ busy, children }: { busy: boolean; children: ReactNode }) {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const show = (target: EventTarget, x?: number, y?: number) => {
    const el = (target as Element).closest<HTMLElement>('[data-tip]')
    if (!el) return setTip(null)
    const r = el.getBoundingClientRect()
    setTip({ text: el.dataset.tip!, x: x ?? r.left + r.width / 2, y: y ?? r.top + r.height / 2 })
  }

  // 靠近右邊、下緣時往回移，不超出畫面
  useEffect(() => {
    const el = box.current
    if (!el || !tip) return
    const { clientWidth, clientHeight } = document.documentElement
    el.style.left = `${Math.max(8, Math.min(tip.x + 14, clientWidth - el.offsetWidth - 8))}px`
    el.style.top = `${Math.max(8, Math.min(tip.y + 14, clientHeight - el.offsetHeight - 8))}px`
  }, [tip])

  return (
    <div
      className={`space-y-5 transition-opacity ${busy ? 'opacity-50' : ''}`}
      aria-busy={busy}
      onPointerMove={(e) => (e.buttons ? setTip(null) : show(e.target, e.clientX, e.clientY))}
      onPointerLeave={() => setTip(null)}
      onFocus={(e) => e.target.matches(':focus-visible') && show(e.target)}
      onBlur={() => setTip(null)}
    >
      {children}
      {tip && (
        <div
          ref={box}
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-64 whitespace-pre-line rounded-md bg-slate-900 px-3 py-2 text-[13px] text-white"
        >
          {tip.text}
        </div>
      )}
    </div>
  )
}

type LegendItem = [label: string, color: string]

function Card({ title, legend, extra, children }: { title: string; legend?: LegendItem[]; extra?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {legend && <Legend items={legend} />}
        {extra}
      </div>
      {children}
    </section>
  )
}

function Legend({ items, className = '' }: { items: LegendItem[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-slate-700 ${className}`}>
      {items.map(([label, color]) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-black/20" style={{ background: color }} />
          {label}
        </li>
      ))}
    </ul>
  )
}

function Toggle<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="group" className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={`h-8 rounded px-3 text-sm ${v === value ? 'bg-[#0076C8] font-semibold text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Value({ n, unit }: { n: number | string; unit: string }) {
  return (
    <>
      <b className="text-base">{n.toLocaleString()}</b> {unit}
    </>
  )
}

/** size 為 0～1；沒有 onClick 的只顯示說明 */
type Segment = { size: number; color: string; border?: string }
type Mark = { id: string; label: string; tip: string; dim?: boolean; onClick?: () => void }

const markProps = (m: Mark) => ({
  type: 'button' as const,
  'data-mark': m.id,
  'data-tip': m.tip,
  'aria-label': m.tip.replace(/\n/g, '，'),
  onClick: m.onClick,
})
const markClass = (m: Mark) => `${m.dim ? 'opacity-35' : ''} ${m.onClick ? 'hover:bg-[#EEF6FC]' : 'cursor-default'}`

/** 橫向長條 */
function Bars({ items, wideLabel }: { items: (Mark & { parts: Segment[]; value: ReactNode })[]; wideLabel?: boolean }) {
  return (
    <div className="grid flex-1 content-evenly gap-1.5">
      {items.map((m) => (
        <button
          key={m.id}
          {...markProps(m)}
          className={`grid min-h-9 items-center gap-2.5 rounded-md px-1 text-left ${markClass(m)} ${
            wideLabel ? 'grid-cols-[7.5rem_minmax(0,1fr)_3.5rem]' : 'grid-cols-[3rem_minmax(0,1fr)_6.5rem]'
          }`}
        >
          <span className={wideLabel ? 'text-sm' : 'font-semibold'}>{m.label}</span>
          <span className="flex h-5 gap-0.5 rounded bg-slate-100">
            {m.parts.map(
              (s, i) => s.size > 0 && <span key={i} className="h-full rounded-r" style={{ width: `${s.size * 100}%`, background: s.color }} />,
            )}
          </span>
          <span className="whitespace-nowrap text-right text-sm tabular-nums text-slate-700">{m.value}</span>
        </button>
      ))}
    </div>
  )
}

/** 柱狀圖：stacks 為並排的柱子，每根由上到下堆疊 */
function Columns({ items, max, unit = '', tall }: { items: (Mark & { stacks: Segment[][]; note?: number })[]; max: number; unit?: string; tall?: boolean }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  const height = tall ? 'h-72' : 'h-52'
  return (
    <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-1.5 pt-2">
      <div className={`relative text-xs text-slate-500 ${height}`} aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 translate-y-1/2 tabular-nums" style={{ bottom: `${t * 100}%` }}>
            {(t * max).toLocaleString()}
            {unit}
          </span>
        ))}
      </div>
      <div className={`relative border-b-2 border-slate-700 ${height}`}>
        {ticks.slice(1).map((t) => (
          <span key={t} aria-hidden className="absolute inset-x-0 border-t border-slate-200" style={{ bottom: `${t * 100}%` }} />
        ))}
        <div className="absolute inset-0 flex">
          {items.map((m) => (
            <button key={m.id} {...markProps(m)} className={`flex min-w-0 flex-1 items-end justify-center gap-[3px] ${markClass(m)} hover:bg-transparent`}>
              {m.stacks.map((segments, i) => (
                <span
                  key={i}
                  className={`flex h-full flex-col justify-end gap-0.5 ${m.stacks.length > 1 ? 'w-[30%] max-w-[22px]' : 'w-[62%] max-w-[46px]'}`}
                >
                  {segments.map(
                    (s, j) =>
                      s.size > 0 && (
                        <span
                          key={j}
                          className="first:rounded-t"
                          style={{ height: `${s.size * 100}%`, background: s.color, boxShadow: s.border && `inset 0 0 0 1px ${s.border}` }}
                        />
                      ),
                  )}
                </span>
              ))}
            </button>
          ))}
        </div>
      </div>
      <div className="col-start-2 flex pt-1 text-xs sm:text-[13px]" aria-hidden>
        {items.map((m) => (
          <span key={m.id} className={`min-w-0 flex-1 text-center leading-snug ${m.dim ? 'opacity-35' : ''}`}>
            {m.label}
            {m.note !== undefined && <b className="block tabular-nums">{m.note}</b>}
          </span>
        ))}
      </div>
    </div>
  )
}
