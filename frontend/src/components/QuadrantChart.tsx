import type { KeyboardEvent } from 'react'

import type { LevelTuple } from '../api/client'
import { LEVEL_COLORS } from '../constants'

// 左上 L2（小y 低、大Y 高）、右上 L0（兩軸皆高）、左下 L3（兩軸皆低）、右下 L1（小y 高、大Y 低）
const W = 220
const H = 200
const RECTS: Record<number, { x: number; y: number }> = {
  2: { x: 140, y: 100 },
  0: { x: 360, y: 100 },
  3: { x: 140, y: 300 },
  1: { x: 360, y: 300 },
}
const LABELS: Record<number, { x: number; y: number; anchor: 'start' | 'end' }> = {
  2: { x: 140, y: 85, anchor: 'start' },
  0: { x: 580, y: 85, anchor: 'end' },
  3: { x: 140, y: 528, anchor: 'start' },
  1: { x: 580, y: 528, anchor: 'end' },
}
const AXIS_TEXT: [number, number, string][] = [
  [334, 75, 'Y'],
  [370, 80, '高'],
  [370, 528, '低'],
  [100, 295, '低'],
  [608, 288, 'y'],
  [608, 328, '高'],
]
// 刻度：切點在 5 / 6 之間（spec.md §2.1）
const TICKS: [number, number, number][] = [
  [343, 118, 1],
  [336, 492, 10],
  [146, 293, 10],
  [338, 293, 6],
  [367, 293, 5],
  [564, 293, 1],
]
const NUMBER_FONT = 'Arial, Helvetica, sans-serif'

type Props = {
  /** 現況 Level 0～3 的 KPOV 數 */
  levels: LevelTuple
  /** 給了才能點（選到線別時：列出該 Level 的 KPOV） */
  onSelect?: (level: number) => void
}

/** 品控力象限圖（v2.40）：每格只有 Level 名稱與現況數字，數字用 Arial。 */
export function QuadrantChart({ levels, onSelect }: Props) {
  return (
    <svg
      viewBox="92 50 560 500"
      className="block h-auto w-full"
      style={{ fontFamily: "'PingFang TC','Microsoft JhengHei',sans-serif" }}
      role={onSelect ? 'group' : 'img'}
      aria-label={`品控力象限圖：${levels.map((n, l) => `Level ${l} ${n} 項`).join('，')}`}
    >
      {[2, 0, 3, 1].map((level) => {
        const { x, y } = RECTS[level]
        const label = LABELS[level]
        return (
          <g
            key={level}
            {...(onSelect && {
              role: 'button',
              tabIndex: 0,
              style: { cursor: 'pointer' },
              'aria-label': `Level ${level}，${levels[level]} 項 KPOV，看明細`,
              onClick: () => onSelect(level),
              onKeyDown: (e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(level)
                }
              },
            })}
          >
            <rect x={x} y={y} width={W} height={H} fill={LEVEL_COLORS[level]} stroke="#00000022" />
            <text
              x={x + W / 2}
              y={y + 122}
              textAnchor="middle"
              fontSize="64"
              fontWeight="700"
              fill="#111"
              style={{ fontFamily: NUMBER_FONT }}
              data-level={level}
            >
              {levels[level].toLocaleString()}
            </text>
            <text x={label.x} y={label.y} textAnchor={label.anchor} fontSize="19" fontWeight="700" fill="#222">
              Level {level}
            </text>
          </g>
        )
      })}
      <g pointerEvents="none" fontWeight="700" fill="#333">
        <path d="M360 512V68M118 300H626" stroke="#333" strokeWidth="2" />
        <path d="M360 58l-6 12h12zM636 300l-12-6v12z" />
        {AXIS_TEXT.map(([x, y, s]) => (
          <text key={`${x}-${y}`} x={x} y={y} fontSize="18">
            {s}
          </text>
        ))}
        {TICKS.map(([x, y, n]) => (
          <text key={`${x}-${y}`} x={x} y={y} fontSize="14" style={{ fontFamily: NUMBER_FONT }}>
            {n}
          </text>
        ))}
      </g>
    </svg>
  )
}
