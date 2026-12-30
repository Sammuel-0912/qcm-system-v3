import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import {
  api,
  ApiError,
  type ChangeWindow,
  type DatasetInfo,
  type HistoryResponse,
  type KpovItem,
  type OverviewResponse,
  type StationKpovLevels,
} from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { BroadcastBar } from '../components/BroadcastBar'
import { CheckMonitorTable } from '../components/CheckMonitorTable'
import { CheckRates } from '../components/CheckRates'
import { ImportDialog } from '../components/ImportDialog'
import { KpovList } from '../components/KpovList'
import { LevelTimeline } from '../components/LevelTimeline'
import { LoadError } from '../components/LoadError'
import { PlantBoard } from '../components/PlantBoard'
import { QuadrantChart } from '../components/QuadrantChart'
import { RiskBubbleChart } from '../components/RiskBubbleChart'
import { ScopeFilter, linesIn, scopeName, type ScopePath } from '../components/ScopeFilter'
import { StationLevelChart } from '../components/StationLevelChart'
import { StationRiskMap } from '../components/StationRiskMap'
import { formatLocalDateTime } from '../utils/datetime'

const WINDOWS: { value: ChangeWindow; label: string; hint: string }[] = [
  { value: 'day', label: '天', hint: '近 1 天' },
  { value: 'week', label: '週', hint: '近 7 天' },
  { value: 'month', label: '月', hint: '近 30 天' },
  { value: 'year', label: '年', hint: '近 365 天' },
]
const DEFAULT_WINDOW: ChangeWindow = 'year'
// 點檢與漏點檢隨時間變化，每分鐘重抓
const REFRESH_MS = 60_000

const pathOf = (d: DatasetInfo): ScopePath => [d.plant, d.factory, d.line]

/**
 * 總覽（v2.40，spec §45）：Delta › 廠區 › 產品廠 › 線別 四層篩選，同一塊畫面跟著範圍變。
 *
 * Delta 層是 WJ1～WJ8 的彙總版面（PlantBoard，v2.46，spec §51），廠區以下才是象限圖、氣泡圖與點檢。
 *
 * 範圍與期間只存在網址（?scope=WJ1/DCS/PM1&window=month），沒寫就是預設：管理層與最高權限管理者看 Delta，
 * 其他人看目前的線別。選到線別時同步切換資料集，切到其他頁就是同一條線；切換資料集會重新掛載本頁
 * （App.tsx 的 Protected），所以不能把範圍放在元件的 state。
 */
export default function QualityPage() {
  const { user, isAdmin, datasets, dataset, selectDataset, refresh } = useAuth()
  const { blank, off } = useBlank()
  const [searchParams, setSearchParams] = useSearchParams()
  const [data, setData] = useState<OverviewResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [showImport, setShowImport] = useState(false)
  // 選到線別時點象限格：該 Level 的 KPOV 明細 → 等級歷程
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null)
  const [deviatedOnly, setDeviatedOnly] = useState(false)
  const [kpovList, setKpovList] = useState<{ total: number; items: KpovItem[] } | null>(null)
  const [history, setHistory] = useState<HistoryResponse | null>(null)
  // 站別柱狀圖與站別風險地圖共用
  const [stationLevels, setStationLevels] = useState<StationKpovLevels | null>(null)
  // 各區塊載入失敗的訊息；不能用 0 或空清單代替，會被看成「沒有風險」
  const [errorStatus, setErrorStatus] = useState<number>()
  const [stationError, setStationError] = useState<string | null>(null)
  const [kpovError, setKpovError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<{ message: string; retry: () => void } | null>(null)
  const [partRetry, setPartRetry] = useState(0)

  const canSeeAll = user?.role === 'super_admin' || user?.role === 'manager'
  const rawScope = searchParams.get('scope')
  const rawWindow = searchParams.get('window')
  const window_ = (WINDOWS.find((w) => w.value === rawWindow) ?? WINDOWS.find((w) => w.value === DEFAULT_WINDOW))!
  const window = window_.value

  const path = useMemo<ScopePath>(() => {
    const asked = (rawScope ?? '').split('/').filter(Boolean).slice(0, 3)
    // 網址的範圍沒有資料或不是自己的廠：當作沒寫，用預設
    if (asked.length && linesIn(datasets, asked).length) return asked
    if (canSeeAll) return []
    const line = datasets.find((d) => d.key === dataset) ?? datasets[0]
    return line ? pathOf(line) : []
  }, [rawScope, datasets, dataset, canSeeAll])
  const pathKey = path.join('/')
  // Delta 層整頁換成各廠彙總（v2.46，spec §51），不抓單一範圍的總覽
  const showBoard = canSeeAll && path.length === 0
  const line = path.length === 3 ? linesIn(datasets, path)[0] : undefined
  // 線別專用的 API 用資料集 header，等資料集切到這條線才抓
  const lineReady = !!line && line.key === dataset

  useEffect(() => {
    if (line && line.key !== dataset) selectDataset(line.key)
  }, [line, dataset, selectDataset])

  const navigateTo = useCallback(
    (next: ScopePath, nextWindow: ChangeWindow) => {
      const params = new URLSearchParams()
      if (next.length) params.set('scope', next.join('/'))
      if (nextWindow !== DEFAULT_WINDOW) params.set('window', nextWindow)
      setSearchParams(params, { replace: true })
      setSelectedLevel(null)
      setHistory(null)
    },
    [setSearchParams],
  )

  useEffect(() => {
    if (showBoard) {
      setError(null)
      return
    }
    let alive = true
    const load = (silent: boolean) =>
      api
        .overview(pathKey, window)
        .then((d) => {
          if (!alive) return
          setData(d)
          setError(null)
        })
        .catch((err) => {
          if (!alive || silent) return
          setErrorStatus(err instanceof ApiError ? err.status : undefined)
          setError(err instanceof Error ? err.message : '載入失敗')
        })
    void load(false)
    const timer = setInterval(() => void load(true), REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [showBoard, pathKey, window, reloadKey])

  useEffect(() => {
    if (!lineReady) return
    let alive = true
    setStationError(null)
    api
      .stationKpovLevels()
      .then((d) => alive && setStationLevels(d))
      .catch((err) => {
        if (!alive) return
        setStationLevels(null)
        setStationError(err instanceof Error ? err.message : '載入失敗')
      })
    return () => {
      alive = false
    }
  }, [lineReady, reloadKey, partRetry])

  useEffect(() => {
    if (selectedLevel === null || !lineReady) return
    let alive = true
    setKpovList(null)
    setKpovError(null)
    api
      .kpov({ view: 'current', level: String(selectedLevel), deviatedOnly: deviatedOnly ? '1' : undefined })
      .then((d) => alive && setKpovList(d))
      .catch((err) => alive && setKpovError(err instanceof Error ? err.message : '載入失敗'))
    return () => {
      alive = false
    }
  }, [selectedLevel, deviatedOnly, lineReady, partRetry])

  // 匯入完成：更新可看的線別並切到剛匯入的線
  function closeImport(importedDataset?: string) {
    setShowImport(false)
    if (!importedDataset) return
    const [plant, ...rest] = importedDataset.split('-')
    const next = [plant, rest.slice(0, -1).join('-'), rest[rest.length - 1]]
    void refresh(importedDataset).then(() => {
      navigateTo(next, window)
      setReloadKey((k) => k + 1)
    })
  }

  function openHistory(kpovNo: string, equipmentCode: string) {
    setHistoryError(null)
    void api
      .history(kpovNo, equipmentCode)
      .then(setHistory)
      .catch((err) => {
        setHistory(null)
        setHistoryError({
          message: err instanceof Error ? err.message : '載入失敗',
          retry: () => openHistory(kpovNo, equipmentCode),
        })
      })
  }

  function retryPage() {
    setError(null)
    setReloadKey((k) => k + 1)
    void refresh()
  }

  if (error && !showBoard) {
    // 一條線都看不到時總覽查的是 Delta，一般角色拿到的是 403，一樣是還沒有資料
    const noData = errorStatus === 404 || (errorStatus === 403 && !datasets.length)
    // 包在 AppShell 裡：沒有資料時仍能管理使用者、登出
    return (
      <AppShell title="總覽" hideDataset>
        <div className="flex min-h-[60vh] items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
            {!noData ? (
              <LoadError message={error} onRetry={retryPage} />
            ) : (
              <p className="mb-4 text-slate-700">{datasets.length ? error : '尚無資料'}</p>
            )}
            {!noData ? null : isAdmin ? (
              <button
                onClick={() => setShowImport(true)}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
              >
                匯入資料
              </button>
            ) : (
              <p className="text-sm text-slate-500">請洽廠管理者匯入 Excel。</p>
            )}
          </div>
        </div>
        {showImport && <ImportDialog onClose={closeImport} />}
      </AppShell>
    )
  }

  const caption = `${scopeName(path)}・${window_.hint}`
  // 換範圍時先淡化舊數字，避免標題已換、數字還是上一個範圍
  const stale = !!data && (data.path.join('/').toUpperCase() !== pathKey.toUpperCase() || data.window !== window)

  return (
    <AppShell
      title="總覽"
      hideDataset
      actions={
        isAdmin && (
          <button
            {...off}
            onClick={() => setShowImport(true)}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            匯入資料
          </button>
        )
      }
    >
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {!showBoard && (
          <BroadcastBar
            path={pathKey}
            window={window}
            windowHint={window_.hint}
            showLine={path.length < 3}
            reloadKey={reloadKey}
          />
        )}

        <section
          aria-label="篩選"
          className="flex flex-wrap items-end gap-x-2.5 gap-y-3 rounded-lg border border-slate-200 bg-white p-4"
        >
          <ScopeFilter
            datasets={datasets}
            path={path}
            canSeeAll={canSeeAll}
            onChange={(next) => navigateTo(next, window)}
          />
          <div className="md:ml-auto">
            <span className="mb-1 block text-xs font-medium text-slate-500">期間</span>
            <div className="inline-flex h-10 rounded-md border border-slate-300 bg-white p-0.5" role="group" aria-label="期間">
              {WINDOWS.map((w) => (
                <button
                  key={w.value}
                  type="button"
                  aria-pressed={window === w.value}
                  title={w.hint}
                  onClick={() => navigateTo(path, w.value)}
                  className={`rounded px-3 text-sm font-medium transition ${
                    window === w.value ? 'bg-[#0086DB] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {showBoard ? (
          <PlantBoard window={window} reloadKey={reloadKey} onEnter={(plant) => navigateTo([plant], window)} />
        ) : !data ? (
          <div className="py-20 text-center text-slate-500">載入中…</div>
        ) : (
          <div className={`space-y-5 transition-opacity ${stale ? 'opacity-50' : ''}`} aria-busy={stale}>
            <section className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]">
              <div className="grid items-center rounded-lg border border-slate-200 bg-white p-4">
                <div>
                  <QuadrantChart levels={data.levels} onSelect={lineReady ? setSelectedLevel : undefined} />
                  {data.unrated > 0 && (
                    <p className="mt-2 text-center text-xs text-slate-500">
                      另有 {data.unrated.toLocaleString()} 項 KPOV 偵測度未填，算不出 Level
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] gap-5">
                <div className="grid grid-cols-2 gap-5">
                  <NumberCard className="bg-[#0076C8]" title="製程件數" value={data.openRepairs} />
                  <NumberCard className="bg-[#0A4F86]" title="客訴筆數" value={data.openComplaints} />
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <RiskBubbleChart
                    key={`${pathKey}|${window}`}
                    items={data.bubbles}
                    showLine={path.length < 3}
                  />
                </div>
              </div>
            </section>

            <section aria-label="站別 Level 分佈" className="rounded-lg border border-slate-200 bg-white p-4">
              {lineReady ? (
                <>
                  <StationLevelChart scopeLabel={scopeName(path)} data={stationLevels} failed={!!stationError} />
                  {stationError && <LoadError message={stationError} onRetry={() => setPartRetry((k) => k + 1)} />}
                </>
              ) : (
                <>
                  <h2 className="text-base font-semibold text-slate-900">站別 Level 分佈</h2>
                  <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                    {line ? '載入中…' : '請在上方選到線別，這裡會顯示該線各站的 Level 分佈。'}
                  </p>
                </>
              )}
            </section>

            <section aria-label="站別風險地圖" className="rounded-lg border border-slate-200 bg-white p-4">
              {lineReady ? (
                <StationRiskMap
                  window={window}
                  scopeLabel={scopeName(path)}
                  stations={stationLevels?.stations ?? null}
                  stationsFailed={!!stationError}
                  reloadKey={reloadKey}
                />
              ) : (
                <>
                  <h2 className="text-base font-semibold text-slate-900">站別風險地圖</h2>
                  <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                    {line ? '載入中…' : '請在上方選到線別，這裡會顯示該線各站的風險。'}
                  </p>
                </>
              )}
            </section>

            <CheckRates data={data.checks} caption={caption} />

            <section aria-label="Level 3 項目點檢監控" className="rounded-lg border border-slate-200 bg-white p-4">
              {lineReady ? (
                <CheckMonitorTable scopeLabel={scopeName(path)} reloadKey={reloadKey} onChanged={() => setReloadKey((k) => k + 1)} />
              ) : (
                <>
                  <h2 className="text-base font-semibold text-slate-900">Level 3 項目點檢監控</h2>
                  <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                    {line ? '載入中…' : '請在上方選到線別，這裡會顯示該線各點檢項目的本班狀況。'}
                  </p>
                </>
              )}
            </section>
          </div>
        )}
      </main>

      {line && !blank && (
        <footer className="mx-auto max-w-7xl px-6 pb-8 text-xs text-slate-400">
          資料批次：{line.filename}
          {line.importedAt && ` · 匯入於 ${formatLocalDateTime(line.importedAt)}`}
        </footer>
      )}

      {selectedLevel !== null && lineReady && (
        <aside className="fixed inset-y-0 right-0 z-40 w-full max-w-2xl overflow-y-auto border-l border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              Level {selectedLevel} KPOV 明細
              <span className="ml-2 text-sm font-normal text-slate-500">{scopeName(path)}</span>
            </h2>
            <CloseButton
              onClick={() => {
                setSelectedLevel(null)
                setHistoryError(null)
              }}
            />
          </div>
          {kpovError ? (
            <LoadError message={kpovError} onRetry={() => setPartRetry((k) => k + 1)} />
          ) : kpovList ? (
            <KpovList
              items={kpovList.items}
              total={kpovList.total}
              deviatedOnly={deviatedOnly}
              onToggleDeviated={setDeviatedOnly}
              onSelect={openHistory}
            />
          ) : (
            <p className="text-sm text-slate-500">載入中…</p>
          )}
        </aside>
      )}

      {historyError && (
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md shadow-lg">
          <LoadError message={historyError.message} onRetry={historyError.retry} />
        </div>
      )}

      {history && (
        <aside className="fixed inset-y-0 right-0 z-50 w-full max-w-xl overflow-y-auto border-l border-slate-200 bg-white p-6 shadow-2xl">
          <div className="mb-4 flex justify-end">
            <CloseButton onClick={() => setHistory(null)} />
          </div>
          <LevelTimeline data={history} />
        </aside>
      )}

      {showImport && <ImportDialog onClose={closeImport} />}
    </AppShell>
  )
}

type NumberCardProps = { title: string; value: number; className: string }

function NumberCard({ title, value, className }: NumberCardProps) {
  return (
    <div className={`rounded-lg px-4 py-3.5 text-center text-white ${className}`}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-4xl font-bold leading-tight tabular-nums sm:text-5xl">{value.toLocaleString()}</p>
    </div>
  )
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="text-slate-400 hover:text-slate-700" aria-label="關閉">
      ✕
    </button>
  )
}
