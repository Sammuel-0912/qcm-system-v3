import { useEffect, useMemo, useRef, useState } from 'react'

import type { OverviewBubble } from '../api/client'
import { LEVEL_COLORS, LEVEL_STROKES } from '../constants'

const HEIGHT = 336
const M = { left: 46, right: 14, top: 12, bottom: 40 }
const PER_PAGE = 10
const PER_PAGE_NARROW = 5
const R_MIN = 23
const R_MAX = 27
/** 大Y 偵測度 5 以下是 Level 2、6 以上是 Level 3（spec §2.1） */
const Y_CUT = 5.5

type Placed = OverviewBubble & { x: number; y: number; r: number }

const hits = (b: OverviewBubble) => b.repairs + b.complaints

function scales(width: number) {
  const iw = width - M.left - M.right
  const ih = HEIGHT - M.top - M.bottom
  return {
    iw,
    ih,
    x: (v: number) => M.left + (iw * (10.4 - v)) / 4.8,
    y: (v: number) => M.top + (ih * (v - 0.4)) / 10,
  }
}

/** 放在小y × 大Y 的位置上，同分的推開不重疊；泡泡不會跨到另一個 Level 的區塊。結果固定，不含亂數。 */
function place(page: OverviewBubble[], width: number, max: number): Placed[] {
  const { ih, x, y } = scales(width)
  const big = Math.min(R_MAX, width / 13)
  const nodes = page.map((b, i) => {
    const ax = x(b.smallY)
    const ay = y(b.bigY)
    return {
      b,
      ax,
      ay,
      r: R_MIN + Math.max(0, big - R_MIN) * Math.sqrt(hits(b) / max),
      x: ax + Math.cos(i * 2.4) * (3 + i),
      y: ay + Math.sin(i * 2.4) * (3 + i),
    }
  })
  for (let k = 0; k < 400; k++) {
    for (const n of nodes) {
      n.x += (n.ax - n.x) * 0.02
      n.y += (n.ay - n.y) * 0.02
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = 0; j < i; j++) {
        const [a, b] = [nodes[i], nodes[j]]
        const dx = a.x - b.x || 0.1
        const dy = a.y - b.y || 0.1
        const d = Math.hypot(dx, dy)
        const overlap = a.r + b.r + 1 - d
        if (overlap > 0) {
          const u = overlap / 2 / d
          a.x += dx * u
          a.y += dy * u
          b.x -= dx * u
          b.y -= dy * u
        }
      }
    }
    for (const n of nodes) {
      const lo = n.b.level === 3 ? y(Y_CUT) + 1 : 3
      const hi = n.b.level === 2 ? y(Y_CUT) - 1 : M.top + ih
      n.x = Math.min(width - n.r - 3, Math.max(M.left + n.r + 2, n.x))
      n.y = Math.min(hi - n.r - 1, Math.max(lo + n.r, n.y))
    }
  }
  return nodes.map(({ b, x: px, y: py, r }) => ({ ...b, x: px, y: py, r }))
}

type Props = {
  /** 已依風險分數由高到低排序 */
  items: OverviewBubble[]
  windowHint: string
  /** 範圍不只一條線時，說明要寫是哪一條線 */
  showLine: boolean
}

/** Level 2＋3 的 KPOV 氣泡圖（v2.40，spec §45）：X＝小y、Y＝大Y 偵測度，與象限圖同軸。 */
export function RiskBubbleChart({ items, windowHint, showLine }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [page, setPage] = useState(0)
  const [hover, setHover] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  const size = width < 440 ? PER_PAGE_NARROW : PER_PAGE
  const pages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(page, pages - 1)
  const placed = useMemo(() => {
    if (!width) return []
    const max = Math.max(1, ...items.map(hits))
    return place(items.slice(current * size, (current + 1) * size), width, max)
  }, [items, width, current, size])

  const { iw, ih, x, y } = scales(width || 600)
  const shown = placed.find((b) => b.key === hover) ?? placed.find((b) => b.key === picked)
  const go = (next: number) => {
    setPage(next)
    setHover(null)
    setPicked(null)
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Level 2＋3 氣泡圖</h2>
          <p className="text-xs text-slate-500">泡泡越大，{windowHint}製程＋客訴件數越多；位置相同的攤開排列</p>
        </div>
        <div className="flex gap-3 text-xs text-slate-700">
          {[3, 2].map((level) => (
            <span key={level} className="flex items-center gap-1.5">
              <span
                className="h-3 w-3 rounded-full border"
                style={{ backgroundColor: LEVEL_COLORS[level], borderColor: LEVEL_STROKES[level] }}
              />
              Level {level}
            </span>
          ))}
        </div>
      </div>

      <div ref={box} className="mt-1.5" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="group" aria-label="Level 2 與 3 的 KPOV 氣泡圖" className="block">
            <rect x={M.left} y={M.top} width={iw} height={y(Y_CUT) - M.top} fill={LEVEL_COLORS[2]} opacity={0.3} />
            <rect x={M.left} y={y(Y_CUT)} width={iw} height={M.top + ih - y(Y_CUT)} fill={LEVEL_COLORS[3]} opacity={0.28} />
            <g fontSize="12" fill="#475569">
              {[1, 3, 5, 6, 8, 10].map((v) => (
                <g key={v}>
                  <path d={`M${M.left} ${y(v)}H${width - M.right}`} stroke="#e8edf3" />
                  <text x={M.left - 8} y={y(v) + 4} textAnchor="end">
                    {v}
                  </text>
                </g>
              ))}
              {[10, 9, 8, 7, 6].map((v) => (
                <text key={v} x={x(v)} y={HEIGHT - M.bottom + 17} textAnchor="middle">
                  {v}
                </text>
              ))}
              <text x={M.left + iw / 2} y={HEIGHT - 5} textAnchor="middle">
                小y 偵測度分數（越右越好）
              </text>
              <text transform={`translate(13 ${M.top + ih / 2}) rotate(-90)`} textAnchor="middle">
                大Y 偵測度分數（越上越好）
              </text>
            </g>
            <path
              d={`M${M.left} ${M.top}V${HEIGHT - M.bottom}H${width - M.right}`}
              fill="none"
              stroke="#334155"
              strokeWidth="1.5"
            />
            {placed.map((b) => (
              <g
                key={b.key}
                role="button"
                tabIndex={0}
                aria-pressed={picked === b.key}
                aria-label={`Level ${b.level} ${b.kpovNo ?? ''} ${b.kpovName}`}
                data-bubble={b.level}
                className="cursor-pointer outline-none"
                onMouseEnter={() => setHover(b.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(b.key)}
                onBlur={() => setHover(null)}
                onClick={() => setPicked(picked === b.key ? null : b.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setPicked(picked === b.key ? null : b.key)
                  }
                }}
              >
                <circle
                  cx={b.x}
                  cy={b.y}
                  r={b.r}
                  fill={LEVEL_COLORS[b.level]}
                  fillOpacity={0.88}
                  stroke={LEVEL_STROKES[b.level]}
                  strokeWidth={shown?.key === b.key ? 3 : 1.3}
                />
                <text x={b.x} y={b.y - 2} textAnchor="middle" fontSize="12" fontWeight="700" fill="#111827">
                  L{b.level}
                </text>
                <text x={b.x} y={b.y + 11} textAnchor="middle" fontSize="11" fill="#111827">
                  {b.kpovNo ?? '無編號'}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>

      <div aria-live="polite" className="min-h-[3.75rem] rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">
        {shown ? (
          <>
            <b>
              L{shown.level} {shown.kpovNo} {shown.kpovName}
            </b>
            ｜{showLine && `${shown.dataset}｜`}
            {shown.station}
            {shown.equipmentCode && `（${shown.equipmentCode}）`}
            <br />
            風險分數 {Math.round(shown.score)}・小y {shown.smallY}・大Y {shown.bigY}・製程 {shown.repairs} 件・客訴{' '}
            {shown.complaints} 筆
          </>
        ) : items.length ? (
          '滑過或點泡泡，看 KPOV 名稱、站別和件數。'
        ) : (
          '這個範圍沒有 Level 2＋3 的 KPOV。'
        )}
      </div>

      <div className="mt-2 flex items-center justify-end gap-2 text-xs text-slate-500">
        <span>共 {items.length} 項，依風險分數排序</span>
        <PageButton label="上一頁" disabled={current === 0} onClick={() => go(current - 1)}>
          ‹
        </PageButton>
        <span className="tabular-nums">
          {current + 1} / {pages}
        </span>
        <PageButton label="下一頁" disabled={current >= pages - 1} onClick={() => go(current + 1)}>
          ›
        </PageButton>
      </div>
    </div>
  )
}

function PageButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="h-8 w-8 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:opacity-40"
    >
      {children}
    </button>
  )
}
