import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, ApiError, type AuthUser, type DatasetInfo } from '../api/client'
import { getDataset, setDataset, UNAUTHORIZED_EVENT } from '../api/session'
import { LoadError } from '../components/LoadError'

type AuthState = {
  /** undefined＝載入中；null＝未登入 */
  user: AuthUser | null | undefined
  datasets: DatasetInfo[]
  /** 目前選的資料集（一條線），例 WJ1-DCS-PM1；尚無資料時為 null */
  dataset: string | null
  isAdmin: boolean
  isSuper: boolean
  /** 管理層（v2.39）：可看全部廠區，只能看不能改 */
  isManager: boolean
  /** 能否新增／修改資料；管理層為 false（後端也會擋） */
  canWrite: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  selectDataset: (key: string) => void
  /** 匯入後重新取得資料集清單；給 key 時順便切換過去 */
  refresh: (selectKey?: string) => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

/** 從使用者可看的資料集中挑出要用的：記住的選擇仍有效就沿用，否則用第一個 */
function pickDataset(datasets: DatasetInfo[], preferred: string | null): string | null {
  if (preferred && datasets.some((d) => d.key === preferred)) return preferred
  return datasets[0]?.key ?? null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined)
  const [datasets, setDatasets] = useState<DatasetInfo[]>([])
  const [dataset, setCurrent] = useState<string | null>(getDataset())
  // 查詢登入狀態失敗（不是 401／403）時的訊息
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)

  const apply = useCallback((list: DatasetInfo[], preferred: string | null) => {
    const key = pickDataset(list, preferred)
    setDatasets(list)
    setDataset(key)
    setCurrent(key)
  }, [])

  const loadMe = useCallback(
    async (selectKey?: string) => {
      const { datasets: list, ...rest } = await api.me()
      setUser(rest)
      setLoadError(null)
      apply(list, selectKey ?? getDataset())
    },
    [apply],
  )

  // 只有 401／403 代表登入失效；伺服器錯誤或斷網時保留已載入的使用者
  const refresh = useCallback(
    async (selectKey?: string) => {
      try {
        await loadMe(selectKey)
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setUser(null)
          setLoadError(null)
        } else {
          setLoadError(err instanceof Error ? err.message : '載入失敗')
        }
      }
    },
    [loadMe],
  )

  useEffect(() => {
    void refresh()
  }, [refresh])

  // 任何 API 回 401（登入過期、帳號被停用）就回到登入頁
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null)
      setLoadError(null)
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [])

  const login = useCallback(
    async (username: string, password: string) => {
      await api.login(username, password)
      // 失敗時往外丟，登入頁顯示訊息
      await loadMe()
    },
    [loadMe],
  )

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined)
    setUser(null)
    setDatasets([])
  }, [])

  const selectDataset = useCallback((key: string) => {
    setDataset(key)
    setCurrent(key)
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      user,
      datasets,
      dataset,
      isAdmin: user?.role === 'super_admin' || user?.role === 'plant_admin',
      isSuper: user?.role === 'super_admin',
      isManager: user?.role === 'manager',
      canWrite: !!user && user.role !== 'manager',
      login,
      logout,
      selectDataset,
      refresh,
    }),
    [user, datasets, dataset, login, logout, selectDataset, refresh],
  )
  // 第一次載入就失敗：還不知道有沒有登入，不能顯示登入表單
  if (user === undefined && loadError) {
    const retry = () => {
      setRetrying(true)
      void refresh().finally(() => setRetrying(false))
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm">
          <LoadError message={loadError} onRetry={retry} busy={retrying} />
        </div>
      </div>
    )
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 必須在 AuthProvider 之內使用')
  return ctx
}
