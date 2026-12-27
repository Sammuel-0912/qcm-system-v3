import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

import { ACTIVE_REGION, REGIONS } from '../regions'
import { VIEW_H, VIEW_W, WORLD, landDots, toXY } from './siteMapLand'

type View = { x: number; y: number; k: number }
type Point = [number, number]

const HOME: View = { x: 0, y: 0, k: 1 }
const K_MIN = 0.62
const K_MAX = 5
const STEP = 1.5
// 移動超過這個距離才算拖拉，否則是點選
const DRAG_PX = 5

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function fit({ x, y, k }: View): View {
  const kk = clamp(k, K_MIN, K_MAX)
  return {
    k: kk,
    x: clamp(x, WORLD.left, WORLD.right - VIEW_W / kk),
    y: clamp(y, WORLD.top, WORLD.bottom - VIEW_H / kk),
  }
}

/** 以畫面上的 (u, v)（0～1）為中心縮放 */
function zoomAt(view: View, factor: number, u = 0.5, v = 0.5): View {
  const px = view.x + (u * VIEW_W) / view.k
  const py = view.y + (v * VIEW_H) / view.k
  const k = clamp(view.k * factor, K_MIN, K_MAX)
  return fit({ k, x: px - (u * VIEW_W) / k, y: py - (v * VIEW_H) / k })
}

type Props = {
  tip: string
  onSelect: () => void
}

/**
 * 據點地圖（v2.46，spec §51）：可拖拉、縮放。滾輪要先點過地圖（或按住 Ctrl）才縮放，
 * 避免捲動頁面時被地圖攔住；觸控為左右拖地圖、上下捲頁面、兩指縮放。
 */
export function SiteMap({ tip, onSelect }: Props) {
  const [view, setView] = useState<View>(HOME)
  const [dragging, setDragging] = useState(false)
  const svg = useRef<SVGSVGElement>(null)
  const pointers = useRef(new Map<number, Point>())
  const start = useRef<Point>([0, 0])
  const moved = useRef(false)
  const engaged = useRef(false)

  // React 的 onWheel 是 passive，不能擋頁面捲動，所以自己掛
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!engaged.current && !e.ctrlKey) return
      e.preventDefault()
      const b = el.getBoundingClientRect()
      const factor = Math.exp(-e.deltaY * 0.0015)
      setView((v) => zoomAt(v, factor, (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function onDown(e: ReactPointerEvent) {
    if (e.button) return
    engaged.current = true
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    if (pointers.current.size === 1) {
      moved.current = false
      start.current = [e.clientX, e.clientY]
    }
  }

  function onMove(e: ReactPointerEvent) {
    const active = pointers.current
    const before = active.get(e.pointerId)
    const el = svg.current
    if (!before || !el) return
    const now: Point = [e.clientX, e.clientY]
    if (!moved.current) {
      const far = Math.hypot(now[0] - start.current[0], now[1] - start.current[1]) >= DRAG_PX
      if (active.size === 1 && !far) return
      moved.current = true
      setDragging(true)
      active.forEach((_, id) => el.setPointerCapture(id))
    }
    active.set(e.pointerId, now)
    const b = el.getBoundingClientRect()
    const dx = (now[0] - before[0]) / b.width
    const dy = (now[1] - before[1]) / b.height
    const other = active.size === 2 ? [...active].find(([id]) => id !== e.pointerId)?.[1] : undefined
    if (!other) {
      setView((v) => fit({ ...v, x: v.x - (dx * VIEW_W) / v.k, y: v.y - (dy * VIEW_H) / v.k }))
      return
    }
    const distance = (p: Point) => Math.hypot(p[0] - other[0], p[1] - other[1])
    const factor = distance(now) / Math.max(1, distance(before))
    const u = ((now[0] + other[0]) / 2 - b.left) / b.width
    const w = ((now[1] + other[1]) / 2 - b.top) / b.height
    setView((v) =>
      zoomAt({ ...v, x: v.x - (dx / 2) * (VIEW_W / v.k), y: v.y - (dy / 2) * (VIEW_H / v.k) }, factor, u, w),
    )
  }

  function onEnd(e: ReactPointerEvent) {
    pointers.current.delete(e.pointerId)
    if (!pointers.current.size) setDragging(false)
  }

  function onLeave(e: ReactPointerEvent) {
    if (e.pointerType !== 'mouse') return
    if (!moved.current) pointers.current.delete(e.pointerId)
    if (!pointers.current.size) engaged.current = false
  }

  const button =
    'h-11 min-w-11 flex-1 rounded-lg border border-slate-400 bg-white text-lg font-bold text-[#0A4F86] hover:bg-slate-50 disabled:text-slate-400 sm:flex-none'
  const atHome = view.x === HOME.x && view.y === HOME.y && view.k === HOME.k

  return (
    <div className="relative">
      <svg
        ref={svg}
        viewBox={`${view.x} ${view.y} ${VIEW_W / view.k} ${VIEW_H / view.k}`}
        role="group"
        aria-label="據點地圖，可拖拉與縮放"
        className={`block h-auto w-full touch-pan-y select-none rounded-lg bg-[#EAF4FB] ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onPointerLeave={onLeave}
        onClickCapture={(e) => {
          if (moved.current) e.stopPropagation() // 剛拖完，不當成點選
          moved.current = false
        }}
      >
        <defs>
          <radialGradient id="site-glow">
            <stop offset="20%" stopColor="#0091EA" stopOpacity={0.85} />
            <stop offset="55%" stopColor="#29B6F6" stopOpacity={0.4} />
            <stop offset="100%" stopColor="#29B6F6" stopOpacity={0} />
          </radialGradient>
        </defs>
        <path d={landDots()} stroke="#A9C3D6" strokeWidth={6} strokeLinecap="round" fill="none" />
        {REGIONS.map(({ name, at, left }) => {
          if (!at) return null
          const [x, y] = toXY(at)
          const open = name === ACTIVE_REGION
          const r = open ? 11 : 8
          return (
            // 反向縮放：地圖放大時圓點與文字維持原大小
            <g key={name} transform={`translate(${x},${y}) scale(${1 / view.k})`}>
              <g
                data-region={name}
                data-tip={open ? tip : `${name}\n尚未開放`}
                className={open ? 'cursor-pointer' : undefined}
                {...(open && {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': tip.replace(/\n/g, '，'),
                  onClick: onSelect,
                  onKeyDown: (e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    e.preventDefault()
                    onSelect()
                  },
                })}
              >
                {open && (
                  <g className="pointer-events-none" aria-hidden>
                    <circle r={36} fill="url(#site-glow)" className="qcm-glow" />
                    <circle r={36} className="qcm-ring" />
                    <circle r={36} className="qcm-ring" style={{ animationDelay: '-1.3s' }} />
                  </g>
                )}
                {/* 看不見的點選範圍，讓小圓點也好點 */}
                {open && <circle r={24} fill="transparent" />}
                <circle r={r} fill={open ? '#0A4F86' : '#fff'} stroke={open ? '#fff' : '#64748B'} strokeWidth={2.5} />
                <text
                  x={(left ? -1 : 1) * (open ? 34 : r + 11)}
                  y={5}
                  textAnchor={left ? 'end' : 'start'}
                  fontWeight={open ? 700 : 600}
                  fill={open ? '#0F172A' : '#52627A'}
                  stroke="#EAF4FB"
                  strokeWidth={4}
                  paintOrder="stroke"
                  className="text-[22px] sm:text-[15px]"
                >
                  {name}
                </text>
              </g>
            </g>
          )
        })}
      </svg>
      {/* 手機放在地圖下方，避免蓋住據點 */}
      <div className="mt-2 flex gap-1.5 sm:absolute sm:right-2.5 sm:top-2.5 sm:mt-0 sm:flex-col">
        <button type="button" aria-label="放大" disabled={view.k >= K_MAX} onClick={() => setView((v) => zoomAt(v, STEP))} className={button}>
          ＋
        </button>
        <button type="button" aria-label="縮小" disabled={view.k <= K_MIN} onClick={() => setView((v) => zoomAt(v, 1 / STEP))} className={button}>
          －
        </button>
        <button type="button" disabled={atHome} onClick={() => setView(HOME)} className={`${button} !text-[13px]`}>
          原位
        </button>
      </div>
    </div>
  )
}
