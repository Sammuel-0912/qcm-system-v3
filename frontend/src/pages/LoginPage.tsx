import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'
import { PLATFORM_NAME } from '../components/AppShell'

// 管制圖的量測點：在上下限之間起伏，其中一點超出上限
const POINTS = [
  [0, 470], [80, 410], [160, 520], [240, 440], [320, 560], [400, 480], [480, 390], [560, 500], [640, 430], [720, 540],
  [800, 460], [880, 580], [960, 490], [1040, 400], [1120, 530], [1200, 420], [1280, 340], [1360, 180], [1440, 390],
]

/** 登入頁背景：品管管制圖（上限、中心線、下限與量測點），純裝飾 */
function ControlChartBackdrop() {
  return (
    <svg aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <defs>
        <linearGradient id="login-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0B3558" />
          <stop offset="0.55" stopColor="#0A5C99" />
          <stop offset="1" stopColor="#0086DB" />
        </linearGradient>
        <pattern id="login-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="#fff" strokeOpacity="0.05" />
        </pattern>
      </defs>
      <rect width="1440" height="900" fill="url(#login-bg)" />
      <rect width="1440" height="900" fill="url(#login-grid)" />
      <g stroke="#fff" fill="none">
        <path d="M0 270H1440M0 690H1440" strokeOpacity="0.35" strokeDasharray="10 8" strokeWidth="1.5" />
        <path d="M0 480H1440" strokeOpacity="0.25" strokeWidth="1.5" />
        <polyline points={POINTS.map((p) => p.join()).join(' ')} strokeOpacity="0.55" strokeWidth="2.5" strokeLinejoin="round" />
      </g>
      {POINTS.map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r={y < 270 ? 8 : 5} fill={y < 270 ? '#FFC20E' : '#fff'} fillOpacity={y < 270 ? 1 : 0.8} />
      ))}
    </svg>
  )
}

/** 登入頁（spec §15）：帳號密碼由管理者建立，忘記密碼請洽管理者重設。 */
export default function LoginPage() {
  const { user, login } = useAuth()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const from = (location.state as { from?: string } | null)?.from ?? '/home'
  if (user) return <Navigate to={from} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(username.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : '登入失敗')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#0A5C99] px-4">
      <ControlChartBackdrop />
      <form onSubmit={submit} className="relative w-full max-w-sm rounded-lg bg-white p-6 shadow-2xl">
        <h1 className="mb-1 text-lg font-semibold text-slate-800">{PLATFORM_NAME}</h1>
        <p className="mb-5 text-sm text-slate-500">請登入</p>
        <label className="mb-3 block">
          <span className="mb-1 block text-xs font-medium text-slate-500">帳號</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            required
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0086DB] focus:outline-none"
          />
        </label>
        <label className="mb-4 block">
          <span className="mb-1 block text-xs font-medium text-slate-500">密碼</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#0086DB] focus:outline-none"
          />
        </label>
        {error && <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-md bg-[#0086DB] px-3 py-2 text-sm font-medium text-white hover:bg-[#0073bd] disabled:opacity-60"
        >
          {busy ? '登入中…' : '登入'}
        </button>
        <p className="mt-4 text-xs text-slate-400">忘記密碼請洽各廠管理者重設。</p>
      </form>
    </div>
  )
}
