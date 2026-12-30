import { useEffect, useMemo, useRef, useState } from 'react'

import type { OverviewBubble } from '../api/client'
import { NO_DATA, useBlank } from '../blank'
import { LEVEL_STROKES } from '../constants'

const HEIGHT = 336
const M = { left: 46, right: 14, top: 12, bottom: 40 }
const PER_PAGE = 10
const PER_PAGE_NARROW = 5
const R_MIN = 37
const R_MAX = 44
const LINE_WIDTH = 62

type Placed = OverviewBubble & { x: number; y: number; r: number }

const hits = (b: OverviewBubble) => b.repairs + b.complaints
const worsening = (b: OverviewBubble) => b.levelBaseline !== null && b.level > b.levelBaseline

/** KPOV 中文名稱折成最多兩行，放不下的以 … 結尾（全名在下方說明） */
function wrapName(name: string): string[] {
  const widthOf = (s: string) => [...s].reduce((w, c) => w + (c.charCodeAt(0) < 256 ? 6.6 : 12), 0)
  const lines = ['']
  for (const token of name.trim().match(/[A-Za-z0-9.]+|\s+|./gu) ?? []) {
    // 太長的英文單字逐字折行
    for (const part of widthOf(token) > LINE_WIDTH ? [...token] : [token]) {
      const last = lines.length - 1
      if (widthOf(lines[last] + part) <= LINE_WIDTH) lines[last] += part
      else if (part.trim()) lines.push(part)
    }
  }
  if (lines.length <= 2) return lines.map((l) => l.trim())
  let second = lines[1].trim()
  while (widthOf(second + '…') > LINE_WIDTH) second = second.slice(0, -1)
  return [lines[0].trim(), second + '…']
}

/** 沒有偵測度 5 以下的項目時只畫 6～10，泡泡才有空間攤開 */
type Domain = { x: 1 | 6; y: 1 | 6 }
const TICKS = { 1: [1, 3, 5, 6, 8, 10], 6: [6, 7, 8, 9, 10] }

function scales(width: number, domain: Domain) {
  const iw = width - M.left - M.right
  const ih = HEIGHT - M.top - M.bottom
  return {
    iw,
    ih,
    x: (v: number) => M.left + (iw * (10.4 - v)) / (10.8 - domain.x),
    y: (v: number) => M.top + (ih * (v - domain.y + 0.4)) / (10.8 - domain.y),
  }
}

/** 放在小y × 大Y 的位置上，同分的推開不重疊。結果固定，不含亂數。 */
function place(page: OverviewBubble[], width: number, max: number, domain: Domain): Placed[] {
  const { ih, x, y } = scales(width, domain)
  const nodes = page.map((b, i) => {
    const ax = x(b.smallY)
    const ay = y(b.bigY)
    return {
      b,
      ax,
      ay,
      r: R_MIN + (R_MAX - R_MIN) * Math.sqrt(hits(b) / max),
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
      n.x = Math.min(width - n.r - 3, Math.max(M.left + n.r + 2, n.x))
      n.y = Math.min(M.top + ih - n.r - 2, Math.max(n.r + 2, n.y))
    }
  }
  return nodes.map(({ b, x: px, y: py, r }) => ({ ...b, x: px, y: py, r }))
}

type Props = {
  /** 後端已排序：Block 在前，再依風險分數由高到低 */
  items: OverviewBubble[]
  /** 範圍不只一條線時，說明要寫是哪一條線 */
  showLine: boolean
}

/**
 * Block＋惡化中＋Level 3 的 KPOV 氣泡圖（spec §49、§71）：X＝小y、Y＝大Y 偵測度，與象限圖同軸。
 * 白底，邊框顏色＝現況 Level；Level 文字在下方說明與圖例。
 */
export function RiskBubbleChart({ items, showLine }: Props) {
  const { blank } = useBlank()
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
  const domain = useMemo<Domain>(
    () => ({ x: items.some((b) => b.smallY < 6) ? 1 : 6, y: items.some((b) => b.bigY < 6) ? 1 : 6 }),
    [items],
  )
  const levels = [...new Set(items.map((b) => b.level))].sort((a, b) => b - a)
  const placed = useMemo(() => {
    if (!width) return []
    const max = Math.max(1, ...items.map(hits))
    return place(items.slice(current * size, (current + 1) * size), width, max, domain)
  }, [items, width, current, size, domain])

  const { iw, ih, x, y } = scales(width || 600, domain)
  const shown = placed.find((b) => b.key === hover) ?? placed.find((b) => b.key === picked)
  const go = (next: number) => {
    setPage(next)
    setHover(null)
    setPicked(null)
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-semibold text-slate-900">Block＋惡化中＋Level 3 氣泡圖</h2>
        <div className="flex gap-3 text-xs text-slate-700">
          {levels.map((level) => (
            <span key={level} className="flex items-center gap-1.5">
              <span
                className="h-3 w-3 rounded-full border-2 bg-white"
                style={{ borderColor: LEVEL_STROKES[level] }}
              />
              Level {level}
            </span>
          ))}
        </div>
      </div>

      <div ref={box} className="mt-1.5" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="group" aria-label="Block、惡化中與 Level 3 的 KPOV 氣泡圖" className="block">
            <g fontSize="12" fill="#475569">
              {TICKS[domain.y].map((v) => (
                <g key={v}>
                  <path d={`M${M.left} ${y(v)}H${width - M.right}`} stroke="#e8edf3" />
                  <text x={M.left - 8} y={y(v) + 4} textAnchor="end">
                    {v}
                  </text>
                </g>
              ))}
              {TICKS[domain.x].map((v) => (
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
                  fill="#fff"
                  stroke={LEVEL_STROKES[b.level]}
                  strokeWidth={shown?.key === b.key ? 5 : 3}
                />
                <BubbleLabel bubble={b} />
              </g>
            ))}
          </svg>
        )}
      </div>

      <div aria-live="polite" className="min-h-[3.75rem] rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">
        {shown ? (
          <>
            <b>
              Level {shown.level} {shown.kpovName}（{shown.kpovNo ?? '無編號'}）
            </b>
            {shown.blocked && <span className="ml-1 font-semibold text-red-700">Block 未解除</span>}
            {worsening(shown) && (
              <span className="ml-1 font-semibold text-red-700">
                惡化中 Level {shown.levelBaseline}→{shown.level}
              </span>
            )}
            ｜{showLine && `${shown.dataset}｜`}
            {shown.station}
            {shown.equipmentCode && `（${shown.equipmentCode}）`}
          </>
        ) : items.length ? (
          '滑過或點泡泡，看 KPOV 編號、Level 和站別。邊框顏色是現況 Level，↑ 表示惡化中。'
        ) : (
          blank ? NO_DATA : '這個範圍沒有 Block、惡化中或 Level 3 的 KPOV。'
        )}
      </div>

      <div className="mt-2 flex items-center justify-end gap-2 text-xs text-slate-500">
        <span>共 {items.length} 項，Block 在前，再依風險分數排序</span>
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

function BubbleLabel({ bubble: b }: { bubble: Placed }) {
  const lines = wrapName(b.kpovName)
  const up = worsening(b)
  const top = b.y - (lines.length - 1) * 7 + (up ? 11 : 4)
  return (
    <g textAnchor="middle" fontSize="12" fill="#111827">
      {up && (
        <text x={b.x} y={top - 15} fontWeight="700" fill="#B91C1C">
          ↑
        </text>
      )}
      {lines.map((text, i) => (
        <text key={i} x={b.x} y={top + i * 14}>
          {text}
        </text>
      ))}
    </g>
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
