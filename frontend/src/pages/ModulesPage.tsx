import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import { api, type ModuleKpis } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PLATFORM_NAME, useAgentEnabled } from '../components/AppShell'
import { UserMenu } from '../components/SessionControls'
import { MODULES, accessOf, lockReason, pagesFor, usableModules, type ModuleDef } from '../modules'

function greeting(now = new Date()) {
  const h = now.getHours()
  return h < 11 ? '早安' : h < 18 ? '午安' : '晚安'
}

function Icon({ d, muted }: { d: string; muted?: boolean }) {
  return (
    <span
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
        muted ? 'bg-slate-100 text-slate-400' : 'bg-white/15 text-white ring-1 ring-white/30'
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={d} />
      </svg>
    </span>
  )
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

/** 卡片上的關鍵數字（拿不到就不顯示） */
function Kpi({ mod, kpis }: { mod: ModuleDef; kpis: ModuleKpis | null }) {
  if (mod.id === 'quality' && kpis?.quality) {
    return (
      <p className="text-sm text-sky-100">
        {kpis.quality.lines > 1 ? `${kpis.quality.lines} 條線・` : ''}
        {kpis.quality.label}：<b className="text-lg text-white">{kpis.quality.value}</b> 項
      </p>
    )
  }
  if (mod.id === 'board' && kpis?.board && kpis.board.value !== null) {
    return (
      <p className="text-sm text-sky-100">
        {kpis.board.label}：<b className="text-lg text-white">{kpis.board.value}</b>
        {kpis.board.unit}
      </p>
    )
  }
  return null
}

/**
 * 模塊頁（v2.39，spec §44）：登入後先到這裡。沒有權限的模塊照樣顯示但鎖住，點了說明需要什麼權限；
 * 只有一個模塊可用時直接進去。
 */
export default function ModulesPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const role = user?.role
  const agent = useAgentEnabled(role === 'super_admin')
  const [kpis, setKpis] = useState<ModuleKpis | null>(null)
  const denied = (location.state as { denied?: string } | null)?.denied
  const [toast, setToast] = useState<string | null>(denied ?? null)

  useEffect(() => {
    let alive = true
    api
      .moduleKpis()
      .then((k) => alive && setKpis(k))
      .catch(() => undefined) // 數字只是輔助，拿不到就不顯示
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 3500)
    return () => window.clearTimeout(t)
  }, [toast])

  if (!user) return null
  const usable = usableModules(role)
  if (usable.length === 1 && !denied) return <Navigate to={pagesFor(usable[0], role)[0].to} replace />

  const scope = role === 'super_admin' || role === 'manager' ? '全部廠區' : user.plant ?? ''
  const lockedFor = (m: ModuleDef): string | null => {
    if (m.comingSoon || accessOf(m.id, role) === 'none') return lockReason(m)
    if (m.id === 'ai' && !agent) return '此環境未啟用 AI 風險助理'
    return null
  }
  const openCount = MODULES.filter((m) => !lockedFor(m)).length

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3">
          <span className="text-lg font-semibold">{PLATFORM_NAME}</span>
          <div className="ml-auto">
            <UserMenu />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">
        <h1 className="text-2xl font-bold">
          {greeting()}，{user.displayName}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {user.roleLabel}
          {scope && `・${scope}`}・可使用 {openCount} 個模塊
        </p>

        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m) => {
            const locked = lockedFor(m)
            const access = accessOf(m.id, role)
            const pages = pagesFor(m, role)
            const open = () => {
              if (locked) return setToast(locked)
              navigate(pages[0].to)
            }
            return (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={open}
                  aria-disabled={!!locked}
                  className={`flex h-full w-full flex-col gap-3 rounded-xl border-2 p-5 text-left transition ${
                    m.comingSoon
                      ? 'cursor-default border-dashed border-slate-300 bg-transparent'
                      : locked
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100/70'
                        : 'border-[#005A94] bg-[#0086DB] shadow-sm hover:-translate-y-0.5 hover:bg-[#0078C6] hover:shadow-lg'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <Icon d={m.icon} muted={!!locked} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-xl font-semibold leading-tight ${locked ? 'text-slate-500' : 'text-white'}`}>{m.name}</span>
                        {m.comingSoon && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-600">規劃中</span>}
                        {!locked && access === 'read' && (
                          <span className="rounded bg-white px-1.5 py-0.5 text-xs font-medium text-amber-700">只能看</span>
                        )}
                      </div>
                      <span className={`block text-xs ${locked ? 'text-slate-400' : 'text-sky-100'}`}>{m.hint}</span>
                    </div>
                    {locked && !m.comingSoon && (
                      <span className="text-slate-400">
                        <LockIcon />
                      </span>
                    )}
                  </div>
                  <p className={`text-sm ${locked ? 'text-slate-400' : 'text-white'}`}>{m.desc}</p>
                  {!locked && <Kpi mod={m} kpis={kpis} />}
                  {locked ? (
                    <p className="mt-auto text-xs text-slate-500">{locked}</p>
                  ) : (
                    <p className="mt-auto text-xs text-sky-100">{pages.map((p) => p.label).join('・')}</p>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </main>
      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
