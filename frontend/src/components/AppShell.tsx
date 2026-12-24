import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { api } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { usePresence } from '../hooks/usePresence'
import { DatasetSelect, UserMenu } from './SessionControls'

import { accessOf, moduleOf, pagesFor, type ModulePage } from '../modules'

/** 目前在哪一頁：網址對得上的頁面中取最長的（/level3/dashboard 不算 /level3） */
function activePage(pathname: string, pages: ModulePage[]): ModulePage | undefined {
  return pages
    .filter((p) => pathname === p.to || pathname.startsWith(p.to + '/'))
    .sort((a, b) => b.to.length - a.to.length)[0]
}

/** 相鄰且同一個 group 的頁面收成一組 */
function groupPages(pages: ModulePage[]): ModulePage[][] {
  const out: ModulePage[][] = []
  for (const p of pages) {
    const last = out[out.length - 1]
    if (p.group && last?.[0].group === p.group) last.push(p)
    else out.push([p])
  }
  return out
}

function NavLinkItem({ item, active }: { item: ModulePage; active: boolean }) {
  return (
    <Link
      to={item.to}
      aria-current={active ? 'page' : undefined}
      className={`block rounded-lg border-2 px-3 py-2 transition ${
        active
          ? 'border-[#0A4F86] bg-[#0076C8] text-white'
          : 'border-[#B9DCF3] bg-white text-[#062C4D] hover:border-[#0086DB] hover:bg-[#EEF6FD]'
      }`}
    >
      <span className="block text-base font-bold">{item.label}</span>
      {item.hint && (
        <span className={`block text-xs font-semibold ${active ? 'text-white' : 'text-slate-600'}`}>{item.hint}</span>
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

/** 側邊欄（v2.39）：只列目前模塊的頁面；換模塊點上方平台名稱回模塊頁 */
function SideNav() {
  const { pathname } = useLocation()
  const { user } = useAuth()
  const role = user?.role
  const current = moduleOf(pathname)
  const pages = current ? pagesFor(current, role) : []
  const active = activePage(pathname, pages)
  const readOnly = current ? accessOf(current.id, role) === 'read' : false
  return (
    <nav aria-label="主要導覽" className="space-y-3 px-3 py-4">
      {current && (
        <div>
          <div className="mb-3 border-b-2 border-[#0A4F86] px-1 pb-2">
            <span className="block text-lg font-bold text-[#062C4D]">{current.name}</span>
            <span className="block text-xs font-semibold text-slate-600">
              {current.hint}
              {readOnly && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">只能看</span>}
            </span>
          </div>
          <ul className="space-y-2">
            {groupPages(pages).map((items) =>
              items[0].group ? (
                <li key={items[0].to} className="rounded-lg border-2 border-[#B9DCF3] bg-white p-2">
                  <Link to={items[0].to} className="block px-1 pb-2 text-[#062C4D] hover:text-[#0076C8]">
                    <span className="block text-base font-bold">{items[0].group}</span>
                    <span className="block text-xs font-semibold text-slate-600">{items[0].groupHint}</span>
                  </Link>
                  <ul className="space-y-2 border-l-2 border-[#B9DCF3] pl-2">
                    {items.map((item) => (
                      <li key={item.to}>
                        <NavLinkItem item={item} active={item === active} />
                      </li>
                    ))}
                  </ul>
                </li>
              ) : (
                <li key={items[0].to}>
                  <NavLinkItem item={items[0]} active={items[0] === active} />
                </li>
              ),
            )}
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
              className="flex items-center gap-2 whitespace-nowrap border-t border-[#B9DCF3] px-4 py-3 text-left text-sm font-bold text-[#062C4D] transition hover:bg-[#EEF6FD]"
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
