import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { usePresence } from '../hooks/usePresence'
import { DatasetSelect, UserMenu } from './SessionControls'

import { MODULES, accessOf, moduleOf, pagesFor, type ModulePage } from '../modules'

function isActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(to + '/')
}

function NavLinkItem({ item, active }: { item: ModulePage; active: boolean }) {
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={`block rounded-md px-2.5 py-2 transition ${
        active ? 'bg-[#0086DB] text-white' : 'text-slate-700 hover:bg-slate-100'
      }`}
    >
      <span className="block text-sm font-medium">{item.label}</span>
      {item.hint && (
        <span className={`block text-xs ${active ? 'text-sky-100' : 'text-slate-400'}`}>{item.hint}</span>
      )}
    </Link>
  )
}

// AI 風險助理（試用，spec §35）：只有後端啟用的環境才能用。整個分頁只查一次。
let agentEnabledCache: Promise<boolean> | null = null

export function useAgentEnabled(active = true) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    if (!active) return
    agentEnabledCache ??= api
      .agentStatus()
      .then((s) => s.enabled)
      .catch(() => {
        agentEnabledCache = null // 查詢失敗（例如尚未登入）下次換頁再查
        return false
      })
    let alive = true
    agentEnabledCache.then((v) => alive && setEnabled(v))
    return () => {
      alive = false
    }
  }, [active])
  return enabled
}

/** 側邊欄（v2.39）：只列目前模塊的頁面；上方「‹ 模塊頁」與切換模塊 */
function SideNav() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const role = user?.role
  const agent = useAgentEnabled(role === 'super_admin')
  const current = moduleOf(pathname)
  const switchable = MODULES.filter(
    (m) => !m.comingSoon && accessOf(m.id, role) !== 'none' && pagesFor(m, role).length > 0 && (m.id !== 'ai' || agent),
  )
  const pages = current ? pagesFor(current, role) : []
  const readOnly = current ? accessOf(current.id, role) === 'read' : false
  return (
    <nav aria-label="主要導覽" className="space-y-3 px-3 py-4">
      <Link
        to="/home"
        className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-sm font-medium text-[#0086DB] hover:bg-sky-50"
      >
        <span aria-hidden>‹</span> 模塊頁
      </Link>
      {switchable.length > 1 && (
        <label className="block px-2.5">
          <span className="mb-1 block text-xs text-slate-400">切換模塊</span>
          <select
            value={current?.id ?? ''}
            onChange={(e) => {
              const mod = MODULES.find((m) => m.id === e.target.value)
              const first = mod && pagesFor(mod, role)[0]
              if (first) navigate(first.to)
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
          >
            {!current && <option value="">—</option>}
            {switchable.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {current && (
        <div>
          <div className="px-2.5 pb-1.5">
            <span className="block text-sm font-semibold text-slate-800">{current.name}</span>
            <span className="block text-xs text-slate-400">
              {current.hint}
              {readOnly && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">只能看</span>}
            </span>
          </div>
          <ul className="space-y-0.5">
            {pages.map((item) => (
              <li key={item.to}>
                <NavLinkItem item={item} active={isActive(pathname, item.to)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  )
}

export const PLATFORM_NAME = 'CNE 品質風險智控平台'
const PIN_KEY = 'qcm.sidebar.pinned'

function readPinned(): boolean {
  try {
    return window.localStorage.getItem(PIN_KEY) !== 'false'
  } catch {
    return true
  }
}

function writePinned(pinned: boolean) {
  try {
    window.localStorage.setItem(PIN_KEY, String(pinned))
  } catch {
    // 無法存取瀏覽器儲存（私密模式等）時只是不記住，不影響使用
  }
}

/** 平台名稱，點了回模塊頁 */
export function PlatformLink({ className = '' }: { className?: string }) {
  return (
    <Link to="/home" title="回模塊頁" className={`font-bold text-slate-900 transition hover:text-[#0086DB] ${className}`}>
      {PLATFORM_NAME}
    </Link>
  )
}

function SidebarTitle() {
  return (
    <div className="whitespace-nowrap border-b border-slate-100 px-4 py-4">
      <PlatformLink className="text-xl" />
    </div>
  )
}

type Props = {
  title: string
  /** 右側的頁面專屬操作（口徑切換、匯入…） */
  actions?: ReactNode
  /** 不顯示資料集（線別）選單：總覽等自己有範圍篩選的頁面 */
  hideDataset?: boolean
  children: ReactNode
}

/**
 * 一般頁面的外殼：左側導覽列 + 頁首 + 內容區。桌機導覽列可固定或收合（記在瀏覽器），手機改為抽屜。
 */
export function AppShell({ title, actions, hideDataset = false, children }: Props) {
  const online = usePresence()
  const { pathname } = useLocation()
  const [drawer, setDrawer] = useState(false)
  // 桌機：固定時常駐展開並推開內容；取消固定後收成窄條，滑過或點擊才浮出展開
  const [pinned, setPinned] = useState(readPinned)
  const [peek, setPeek] = useState(false)
  const expanded = pinned || peek

  // 換頁就收起手機抽屜與浮出的側邊欄
  useEffect(() => {
    setDrawer(false)
    setPeek(false)
  }, [pathname])

  const togglePin = () => {
    const next = !pinned
    setPinned(next)
    setPeek(false)
    writePinned(next)
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside
        onMouseEnter={() => !pinned && setPeek(true)}
        onMouseLeave={() => setPeek(false)}
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col overflow-hidden border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex ${
          expanded ? 'w-[17rem]' : 'w-12'
        } ${peek && !pinned ? 'shadow-xl' : ''}`}
      >
        {expanded ? (
          <>
            <SidebarTitle />
            <div className="flex-1 overflow-y-auto">
              <SideNav />
            </div>
            <button
              type="button"
              onClick={togglePin}
              aria-pressed={pinned}
              title={pinned ? '取消固定，側邊欄收合成窄條' : '固定側邊欄，常駐展開'}
              className="flex items-center gap-2 whitespace-nowrap border-t border-slate-100 px-4 py-3 text-left text-xs text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
            >
              <span aria-hidden>{pinned ? '«' : '📌'}</span>
              {pinned ? '收合選單' : '固定選單'}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setPeek(true)}
            aria-label="展開選單"
            title="展開選單"
            className="flex h-14 w-full items-center justify-center text-slate-600 hover:bg-slate-50"
          >
            ☰
          </button>
        )}
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="關閉選單"
            className="absolute inset-0 bg-black/30"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[17rem] overflow-y-auto bg-white shadow-xl">
            <SidebarTitle />
            <SideNav />
          </aside>
        </div>
      )}

      <div className={`transition-[padding] duration-200 ${pinned ? 'lg:pl-[17rem]' : 'lg:pl-12'}`}>
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-6 py-4">
            <button
              type="button"
              onClick={() => setDrawer(true)}
              aria-label="開啟選單"
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-700 lg:hidden"
            >
              ☰
            </button>
            <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
            {!hideDataset && <DatasetSelect />}
            <div className="ml-auto flex items-center gap-4">
              {online !== null && (
                <span className="flex items-center gap-1.5 text-sm text-slate-500" title="目前開著本網站的分頁數">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  線上 {online} 人
                </span>
              )}
              {actions && <div className="flex items-center gap-2">{actions}</div>}
              <UserMenu />
            </div>
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}
