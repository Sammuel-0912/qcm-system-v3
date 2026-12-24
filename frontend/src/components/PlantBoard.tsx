import { useEffect, useRef, useState, type ReactNode } from 'react'

import { api, type ChangeWindow, type LevelTuple, type PlantBoardData, type PlantRow } from '../api/client'
import { LEVEL_COLORS, LEVEL_STROKES } from '../constants'
import { ACTIVE_REGION } from '../regions'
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
const focus = (p: PlantRow) => p.level3 + p.escalated

/** 能整除成 4 格的刻度上限 */
function niceMax(value: number): number {
  for (let unit = 1; ; unit *= 10)
    for (const step of [4, 8, 12, 16, 20]) if (step * unit >= value) return step * unit
}

function total(rows: PlantRow[]): PlantRow {
  const add = (pick: (p: PlantRow) => number) => sum(rows.map(pick))
  const addList = (pick: (p: PlantRow) => number[]) => (rows[0] ? pick(rows[0]).map((_, i) => add((p) => pick(p)[i])) : [])
  const kpovs = new Map<string, number>()
  for (const k of rows.flatMap((p) => p.kpovs)) kpovs.set(k.name, (kpovs.get(k.name) ?? 0) + k.count)
  return {
    plant: 'CNE',
    lines: add((p) => p.lines),
    levels: addList((p) => p.levels) as LevelTuple,
    level3: add((p) => p.level3),
    escalated: add((p) => p.escalated),
    complaints: add((p) => p.complaints),
    eightD: { done: add((p) => p.eightD.done), total: add((p) => p.eightD.total), overdue: add((p) => p.eightD.overdue) },
    checks: {
      inspected: add((p) => p.checks.inspected),
      warn: add((p) => p.checks.warn),
      due: add((p) => p.checks.due),
      missed: add((p) => p.checks.missed),
    },
    repairsByMonth: addList((p) => p.repairsByMonth),
    complaintsByMonth: addList((p) => p.complaintsByMonth),
    kpovs: [...kpovs].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  }
}

type Props = {
  window: ChangeWindow
  reloadKey: number
  /** 進入該廠的總覽 */
  onEnter: (plant: string) => void
}

/** 總覽的 CNE 層（v2.46，spec §51）：WJ1～WJ8 彙總的數字卡、據點地圖、柱狀圖與長條圖。 */
export function PlantBoard({ window, reloadKey, onEnter }: Props) {
  const [data, setData] = useState<PlantBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [levelUnit, setLevelUnit] = useState<'share' | 'count'>('share')
  const [trend, setTrend] = useState<'repairs' | 'complaints'>('repairs')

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
  }, [window, reloadKey])

  if (error) return <p className="rounded-lg border border-red-200 bg-red-50 p-6 text-center text-red-700">{error}</p>
  if (!data) return <div className="py-20 text-center text-slate-500">載入中…</div>

  const rows = data.plants
  const current = rows.find((p) => p.plant === selected)
  const all = total(rows)
  const t = current ?? all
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

  const maxFocus = Math.max(1, ...rows.map(focus))
  const byShare = levelUnit === 'share'
  const levelMax = byShare ? 100 : niceMax(Math.max(1, ...rows.map((p) => sum(p.levels))))
  const complaintMax = niceMax(Math.max(1, ...rows.map((p) => p.complaints)))
  const warnRate = (p: PlantRow) => ratio(p.checks.warn, p.checks.inspected) * 100
  const missedRate = (p: PlantRow) => ratio(p.checks.missed, p.checks.due) * 100
  const checkMax = Math.min(100, niceMax(Math.max(1, ...rows.flatMap((p) => [warnRate(p), missedRate(p)]))))
  const monthly = trend === 'repairs' ? t.repairsByMonth : t.complaintsByMonth
  const monthMax = niceMax(Math.max(1, ...monthly))
  const kpovs = t.kpovs.slice(0, TOP_KPOVS)

  const cards: [string, string][] = [
    ['製程件數', focus(t).toLocaleString()],
    ['客訴筆數', t.complaints.toLocaleString()],
    ['高風險佔比', pct(t.levels[2] + t.levels[3], sum(t.levels))],
    ['8D 完成率', pct(t.eightD.done, t.eightD.total)],
    ['點檢異常率', pct(t.checks.warn, t.checks.inspected)],
    ['漏檢率', pct(t.checks.missed, t.checks.due)],
  ]

  return (
    <TipArea busy={data.window !== window}>
      {current && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border-2 border-[#0076C8] bg-[#E0F1FC] px-4 py-2">
          <b>已選 {current.plant}</b>
          <button
            type="button"
            disabled={!current.lines}
            onClick={() => onEnter(current.plant)}
            className="h-9 rounded-md bg-[#0076C8] px-4 text-sm font-semibold text-white hover:bg-[#0067AE] disabled:bg-slate-400"
          >
            {current.lines ? `進入 ${current.plant} 總覽` : '尚未匯入資料'}
          </button>
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="h-9 rounded-md border border-[#0076C8] bg-white px-4 text-sm font-semibold text-[#0076C8]"
          >
            看全部
          </button>
        </div>
      )}

      <section aria-label="關鍵數字" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map(([title, value], i) => (
          <div key={title} data-kpi={title} className={`rounded-lg px-2 py-3.5 text-center text-white ${i % 2 ? 'bg-[#0A4F86]' : 'bg-[#0076C8]'}`}>
            <h2 className="text-sm font-bold">{title}</h2>
            <p className="text-3xl font-bold leading-tight tabular-nums sm:text-4xl">{value}</p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card title="據點地圖">
          <SiteMap
            value={focus(all)}
            tip={`${ACTIVE_REGION}\n製程件數 ${focus(all)}\n客訴 ${all.complaints}\n高風險佔比 ${pct(all.levels[2] + all.levels[3], sum(all.levels))}`}
            onSelect={() => setSelected(null)}
          />
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {rows.map((p) => (
              <button
                key={p.plant}
                type="button"
                data-plant={p.plant}
                aria-pressed={current === p}
                onClick={() => toggle(p.plant)}
                className={`flex h-11 items-center justify-between rounded-lg border px-3 ${
                  current === p ? 'border-[#0076C8] bg-[#E0F1FC] ring-1 ring-[#0076C8]' : 'border-slate-300 bg-white hover:bg-slate-50'
                }`}
              >
                <b className="text-[#0A4F86]">{p.plant}</b>
                <span className="text-[13px] text-slate-600">{p.lines} 條線</span>
              </button>
            ))}
          </div>
        </Card>
        <Card title="製程件數排名" legend={[['Level 3', LEVEL_STROKES[3]], ['惡化中', ORANGE]]}>
          <Bars
            items={ranked((a, b) => focus(b) - focus(a)).map((p) => ({
              ...pick(p, `Level 3：${p.level3}\n惡化中：${p.escalated}`),
              parts: [
                { size: p.level3 / maxFocus, color: LEVEL_STROKES[3] },
                { size: p.escalated / maxFocus, color: ORANGE },
              ],
              value: <Value n={focus(p)} unit="件" />,
            }))}
          />
        </Card>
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

        <Card title="8D 完成率">
          <Bars
            items={ranked((a, b) => ratio(a.eightD.done, a.eightD.total) - ratio(b.eightD.done, b.eightD.total)).map((p) => ({
              ...pick(p, `已完成 ${p.eightD.done}／${p.eightD.total}\n逾期 ${p.eightD.overdue}`),
              parts: [{ size: ratio(p.eightD.done, p.eightD.total), color: GREEN }],
              value: <Value n={pct(p.eightD.done, p.eightD.total, 0)} unit={`逾期 ${p.eightD.overdue}`} />,
            }))}
          />
        </Card>
        <Card title="Level 3 點檢" legend={[['異常率', RED], ['漏檢率', NAVY]]}>
          <Columns
            max={checkMax}
            unit="%"
            tall
            items={rows.map((p) => ({
              ...pick(
                p,
                `異常率 ${pct(p.checks.warn, p.checks.inspected)}（${p.checks.warn}／${p.checks.inspected}）\n漏檢率 ${pct(p.checks.missed, p.checks.due)}（${p.checks.missed}／${p.checks.due}）`,
              ),
              stacks: [
                [{ size: warnRate(p) / checkMax, color: RED }],
                [{ size: missedRate(p) / checkMax, color: NAVY }],
              ],
            }))}
          />
        </Card>

        <Card
          title="每月趨勢"
          extra={<Toggle value={trend} options={[['repairs', '維修件數'], ['complaints', '客訴筆數']]} onChange={setTrend} />}
        >
          <Columns
            max={monthMax}
            items={monthly.map((n, i) => {
              const [year, month] = data.months[i].split('-')
              return {
                id: data.months[i],
                label: `${Number(month)}`,
                suffix: '月',
                tip: `${year} 年 ${Number(month)} 月：${n}`,
                note: n,
                stacks: [[{ size: n / monthMax, color: trend === 'repairs' ? BLUE : NAVY }]],
              }
            })}
          />
        </Card>
        <Card title={current ? `${current.plant} 常見 KPOV（前 5 名）` : '跨廠共通 KPOV（前 5 名）'}>
          {kpovs.length ? (
            <Bars
              wideLabel
              items={kpovs.map((k) => ({
                id: k.name,
                label: k.name,
                tip: `${k.name}\n${k.count} 筆，佔期間內維修 ${pct(k.count, sum(t.kpovs.map((x) => x.count)))}`,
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

/** 柱狀圖：stacks 為並排的柱子，每根由上到下堆疊；suffix 是手機上省略的標籤單位 */
function Columns({ items, max, unit = '', tall }: { items: (Mark & { stacks: Segment[][]; note?: number; suffix?: string })[]; max: number; unit?: string; tall?: boolean }) {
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
            {m.suffix && <span className="hidden sm:inline">{m.suffix}</span>}
            {m.note !== undefined && <b className="block tabular-nums">{m.note}</b>}
          </span>
        ))}
      </div>
    </div>
  )
}
