import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'

import { api, type ModuleKpis } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PlatformLink, useAgentEnabled } from '../components/AppShell'
import { AttentionPanel, UpdatesPanel } from '../components/HomePanels'
import { LineArt } from '../components/LineArt'
import { UserMenu } from '../components/SessionControls'
import { MODULES, accessOf, lockReason, pagesFor, usableModules, type ModuleDef } from '../modules'

function greeting(now = new Date()) {
  const h = now.getHours()
  return h < 11 ? '早安' : h < 18 ? '午安' : '晚安'
}

function Icon({ d, muted }: { d: string; muted?: boolean }) {
  return (
    <span
      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl ${
        muted ? 'bg-slate-200/70 text-slate-500' : 'bg-white/15 text-white ring-1 ring-white/30'
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={d} />
      </svg>
    </span>
  )
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

/** 卡片上的關鍵數字（拿不到就不顯示） */
function Kpi({ mod, kpis }: { mod: ModuleDef; kpis: ModuleKpis | null }) {
  if (!kpis) return null
  const show: Partial<Record<ModuleDef['id'], [string, string | number | null, string]>> = {
    quality: ['Level 3 項目', kpis.level3, '項'],
    equip: ['4、5 級設備', kpis.highGradeDevices, '台'],
    check: ['本班漏點檢', kpis.checkMissed, '次'],
    admin: ['最近匯入', kpis.lastImport && kpis.lastImport.slice(5).replace('-', '/'), ''],
  }
  const item = show[mod.id]
  if (!item) return null
  const [label, value, unit] = item
  return (
    <span className="mt-auto flex flex-wrap items-baseline gap-2 text-base text-white">
      {label}
      {value === null ? '尚未匯入' : <b className="text-[28px] leading-none tabular-nums">{value}</b>}
      {value !== null && unit}
    </span>
  )
}

/**
 * 模塊頁（v2.39，spec §44）：登入後先到這裡。沒有權限的模塊照樣顯示但鎖住，點了說明需要什麼權限；
 * 只有一個模塊可用時直接進去。
 * v2.41（spec §46）：深藍橫幅＋產線圖，卡片放關鍵數字，下方是今日需要關注與各線資料更新時間。
 */
export default function ModulesPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const role = user?.role
  const agent = useAgentEnabled(role === 'super_admin')
  const [kpis, setKpis] = useState<ModuleKpis | null>(null)
  const [failed, setFailed] = useState(false)
  const denied = (location.state as { denied?: string } | null)?.denied
  const [toast, setToast] = useState<string | null>(denied ?? null)

  useEffect(() => {
    let alive = true
    api
      .moduleKpis()
      .then((k) => alive && setKpis(k))
      .catch(() => alive && setFailed(true)) // 數字只是輔助，拿不到仍可進模塊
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
    <div className="min-h-screen bg-[#eef6fd] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3">
          <PlatformLink className="text-xl sm:text-[26px]" />
          <div className="ml-auto">
            <UserMenu />
          </div>
        </div>
      </header>
      <div className="relative">
      <div className="absolute inset-x-0 top-0 h-[300px] bg-[linear-gradient(115deg,#062c4d,#0a4f86_60%,#0b6cb4)]" aria-hidden>
        <div className="mx-auto flex max-w-6xl justify-end px-6 pt-3">
          <LineArt className="hidden w-[380px] pt-5 text-[#8fd0fb] opacity-75 md:block lg:w-[560px] lg:pt-0" />
        </div>
      </div>
      <main className="relative mx-auto max-w-6xl px-6 pb-10 pt-12">
        <h1 className="text-2xl font-bold text-white">
          {greeting()}，{user.displayName}
        </h1>
        <p className="mt-1 text-sm text-sky-100">
          {user.roleLabel}
          {scope && `・${scope}`}・可使用 {openCount} 個模塊
        </p>

        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                  title={locked ?? m.desc}
                  className={`flex h-full min-h-52 w-full flex-col gap-4 rounded-xl border-2 p-6 text-left transition ${
                    m.comingSoon
                      ? 'cursor-default border-dashed border-slate-300 bg-[#eef6fd]'
                      : locked
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100'
                        : 'border-[#5bb8f2] bg-[#0086DB] shadow-sm hover:-translate-y-0.5 hover:bg-[#0078C6] hover:shadow-lg'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <Icon d={m.icon} muted={!!locked} />
                    {m.comingSoon && <span className="rounded bg-slate-200 px-2 py-0.5 text-sm text-slate-600">規劃中</span>}
                    {!locked && access === 'read' && (
                      <span className="rounded bg-white px-2 py-0.5 text-sm font-medium text-amber-700">只能看</span>
                    )}
                    {locked && !m.comingSoon && (
                      <span className="text-slate-400">
                        <LockIcon />
                      </span>
                    )}
                  </div>
                  <span className={`text-[28px] font-bold leading-tight ${locked ? 'text-slate-500' : 'text-white'}`}>
                    {m.name}
                  </span>
                  {!locked && <Kpi mod={m} kpis={kpis} />}
                </button>
              </li>
            )
          })}
        </ul>

        {kpis ? (
          <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
            <AttentionPanel attention={kpis.attention} />
            <UpdatesPanel updates={kpis.updates} staleDays={kpis.staleDays} />
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600" role="status">
            {failed ? '今日需要關注與資料更新時間載入失敗，請重新整理' : '載入今日需要關注…'}
          </p>
        )}
      </main>
      </div>
      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
