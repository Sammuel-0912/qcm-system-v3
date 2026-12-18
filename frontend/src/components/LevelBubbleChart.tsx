import { useEffect, useRef, useState } from 'react'
import type { LevelCounts } from '../api/client'
import { LEVEL_COLORS, LEVEL_STROKES } from '../constants'

type Props = {
  /** 現在各 Level 的 KPOV 數（與象限圖同一範圍） */
  now: LevelCounts
  /** 期間第一天的分佈；未給期間時為 null */
  start: LevelCounts | null
  /** 期間說明，例：近 30 天 */
  startLabel: string
  /** true：縮成一條圖例（有高風險項目、下方要放表格時） */
  compact?: boolean
}

const LEVELS = [0, 1, 2, 3] as const

/** 等級異動總覽的 Level 氣泡圖：一排由左到右，泡泡面積＝KPOV 個數，顏色同象限圖 */
export function LevelBubbleChart({ now, start, startLabel, compact = false }: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(420)
  const [picked, setPicked] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
    // 從縮小圖例切回氣泡圖時 ref 才會掛上，要重新觀察
  }, [compact])

  const rated = LEVELS.reduce<number>((sum, lv) => sum + now[`level${lv}`], 0)
  const max = Math.max(1, ...LEVELS.map((lv) => now[`level${lv}`]))
  const pct = (n: number) => (rated ? ((n / rated) * 100).toFixed(1) : '0.0') + '%'
  const describe = (lv: number) => {
    const n = now[`level${lv}` as keyof LevelCounts]
    if (!start) return `Level ${lv}：現在 ${n} 項，占 ${pct(n)}`
    const before = start[`level${lv}` as keyof LevelCounts]
    const diff = n - before
    const trend = diff === 0 ? '持平' : `${diff > 0 ? '▲' : '▼'}${Math.abs(diff)}`
    return `Level ${lv}：${startLabel}期初 ${before} → 現在 ${n}（${trend}），占 ${pct(n)}`
  }
  const shown = hover ?? picked
  const tip =
    shown !== null
      ? describe(shown)
      : start
        ? `滑過或點泡泡，看${startLabel}期初 → 現在的變化`
        : '滑過或點泡泡，看各 Level 的個數與占比'
  const toggle = (lv: number) => setPicked((p) => (p === lv ? null : lv))

  if (compact) {
    return (
      <div className="rounded-md bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-xs text-slate-500">各 Level</span>
          {LEVELS.map((lv) => {
            const n = now[`level${lv}`]
            const d = Math.round(2 * Math.max(6, 14 * Math.sqrt(n / max)))
            return (
              <button
                key={lv}
                type="button"
                aria-pressed={picked === lv}
                aria-label={describe(lv)}
                onClick={() => toggle(lv)}
                onMouseEnter={() => setHover(lv)}
                onMouseLeave={() => setHover(null)}
                className={`flex min-h-9 items-center gap-1.5 rounded px-1.5 text-xs text-slate-700 ${
                  picked === lv ? 'bg-sky-100' : 'hover:bg-slate-100'
                }`}
              >
                <span
                  className={`inline-block rounded-full ${lv === 3 ? 'outline outline-2 outline-offset-2 outline-rose-600' : ''}`}
                  style={{ width: d, height: d, background: LEVEL_COLORS[lv], border: `1.5px solid ${LEVEL_STROKES[lv]}` }}
                />
                L{lv} <b className="tabular-nums">{n}</b>
              </button>
            )
          })}
        </div>
        <p className="mt-1 min-h-5 text-xs text-slate-600">{shown !== null ? describe(shown) : ''}</p>
      </div>
    )
  }

  // 由大往小找出放得下的半徑：每顆佔 max(直徑, 外側標籤寬)，加上間距不超過可用寬度；
  // 面板太窄時縮到下限就停，改由 flex-wrap 換行
  const LABEL_W = 56
  const GAP = 12
  const avail = width - 32
  const sizeOf = (R: number, n: number) => Math.max(18, R * Math.sqrt(n / max))
  let R = 95
  while (
    R > 30 &&
    LEVELS.reduce<number>((sum, lv) => {
      const r = sizeOf(R, now[`level${lv}`])
      return sum + Math.max(2 * r, r >= 44 ? 0 : LABEL_W)
    }, 0) +
      GAP * 3 >
      avail
  )
    R -= 2
  return (
    <div ref={boxRef} className="rounded-lg border border-dashed border-slate-300 p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-slate-500">
        <span className="text-sm font-semibold text-slate-800">目前各 Level 分布</span>
        <span>泡泡面積＝KPOV 個數・顏色同象限圖</span>
      </div>
      <div className="flex flex-wrap items-end justify-center pb-1" style={{ columnGap: GAP, rowGap: 8 }}>
        {LEVELS.map((lv) => {
          const n = now[`level${lv}`]
          const r = sizeOf(R, n)
          const d = Math.round(r * 2)
          const big = r >= 44
          const sel = picked === lv
          return (
            <div key={lv} className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                aria-pressed={sel}
                aria-label={describe(lv)}
                onClick={() => toggle(lv)}
                onMouseEnter={() => setHover(lv)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(lv)}
                onBlur={() => setHover(null)}
                className={`flex flex-col items-center justify-center rounded-full text-slate-900 shadow-sm transition-transform hover:scale-105 motion-reduce:transition-none motion-reduce:hover:scale-100 ${
                  lv === 3 ? 'outline outline-2 outline-offset-[3px] outline-rose-600' : ''
                } ${sel ? 'ring-4 ring-sky-300' : ''}`}
                style={{
                  width: d,
                  height: d,
                  background: LEVEL_COLORS[lv],
                  border: `${sel ? 3 : 1.5}px solid ${LEVEL_STROKES[lv]}`,
                }}
              >
                {big && <span className="text-xs font-semibold text-slate-600">Level {lv}</span>}
                <span className="font-bold tabular-nums leading-tight" style={{ fontSize: Math.max(15, Math.round(r * 0.42)) }}>
                  {n}
                </span>
                {big && <span className="text-xs text-slate-600">{pct(n)}</span>}
              </button>
              {!big && (
                <span className="text-center text-xs font-semibold leading-tight text-slate-700" style={{ width: LABEL_W }}>
                  Level {lv}
                  <br />
                  <span className="font-normal">{pct(n)}</span>
                </span>
              )}
            </div>
          )
        })}
      </div>
      <p className="mt-2 min-h-10 text-center text-sm text-slate-700" aria-live="polite">
        {tip}
      </p>
      {now.unrated > 0 && (
        <p className="text-center text-xs text-slate-500">另有 {now.unrated} 項 KPOV 算不出 Level，未畫入</p>
      )}
    </div>
  )
}
