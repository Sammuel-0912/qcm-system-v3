import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, type ChangeWindow, type StationKpovLevels, type StationLevelCounts } from '../api/client'
import { LEVEL_COLORS } from '../constants'
import { useDqa } from '../dqa'
import { LoadError } from './LoadError'

type Props = {
  window: ChangeWindow
  scopeLabel: string
  /** 與上方柱狀圖同一份站別清單；null＝載入中 */
  stations: StationKpovLevels['stations'] | null
  reloadKey?: number
  /** 站別清單載入失敗（訊息與重試在站別分佈圖） */
  stationsFailed?: boolean
}

/** 該站 KPOV 出現過的最高 Level；沒有 KPOV 時為 null */
function highestLevel(counts: StationLevelCounts | undefined): number | null {
  for (const level of [3, 2, 1, 0]) if ((counts?.[String(level)] ?? 0) > 0) return level
  return null
}

const WINDOW_HINT: Record<ChangeWindow, string> = {
  day: '近 1 天',
  week: '近 7 天',
  month: '近 30 天',
  year: '近 365 天',
}

// 維修與 Block 會在別的裝置上新增、解除，和廣播一樣每分鐘更新
const REFRESH_MS = 60_000

type Risk = Awaited<ReturnType<typeof api.stationRisk>>

/**
 * 站別風險地圖：目前這條線每站一張卡片，底色＝該站現況的最高 Level（與象限圖同一套顏色），沒有 KPOV 時為白色；
 * 期間內的維修／客訴次數以標籤顯示；沒解除的 Block 不看期間（v2.66）。v2.40（spec §45）起只看現況、不能點，選到線別才顯示。
 */
export function StationRiskMap({ window, scopeLabel, stations, reloadKey, stationsFailed }: Props) {
  const { dqa } = useDqa()
  const [risk, setRisk] = useState<Risk | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let alive = true
    setError(null)
    const load = (silent: boolean) =>
      api
        .stationRisk(window)
        .then((d) => {
          if (!alive) return
          setRisk(d)
          setError(null)
        })
        .catch((err) => {
          // 定時更新失敗時保留已顯示的內容
          if (!alive || silent) return
          setRisk(null)
          setError(err instanceof Error ? err.message : '載入失敗')
        })
    void load(false)
    const timer = setInterval(() => void load(true), REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [window, reloadKey, retry])

  const alerted = (stations ?? []).filter((s) => {
    const c = risk?.stations[s.equipmentCode]
    return c && (c.blocks > 0 || c.repairs > 0 || c.complaints > 0)
  }).length

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-slate-900">站別風險地圖</h2>
        <span className="text-sm text-slate-500">
          {scopeLabel}・底色依現況 Level・{WINDOW_HINT[window]}・{risk && stations ? `${alerted} / ${stations.length} 站有預警` : error || stationsFailed ? '載入失敗' : '載入中…'}
        </span>
        {risk && risk.unmappedComplaints > 0 &&
          // 客訴頁只有 MQA 的資料，DQA 不連過去
          (dqa ? (
            <span className="text-xs text-amber-700">另有 {risk.unmappedComplaints} 筆客訴未對應站別</span>
          ) : (
            <Link to="/complaints" className="text-xs text-amber-700 underline underline-offset-2">
              另有 {risk.unmappedComplaints} 筆客訴未對應站別
            </Link>
          ))}
      </div>

      {error && (
        <div className="mb-3">
          <LoadError message={error} onRetry={() => setRetry((k) => k + 1)} />
        </div>
      )}
      {stations?.length === 0 && <p className="py-6 text-center text-sm text-slate-400">尚無 KPOV 資料</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stations?.map((station) => {
          const counts = risk?.stations[station.equipmentCode] ?? { repairs: 0, complaints: 0, blocks: 0, worstLevel: null }
          const alert = counts.blocks > 0 || counts.repairs > 0 || counts.complaints > 0
          const level = highestLevel(station.current)
          return (
            <div
              key={station.equipmentCode}
              data-station={station.equipmentCode}
              className="rounded-lg border border-black/10 p-3"
              style={{ backgroundColor: level !== null ? LEVEL_COLORS[level] : '#FFFFFF' }}
            >
              <span className="flex items-center justify-between gap-2">
                <span
                  className={`rounded px-1.5 text-[10px] font-semibold ${
                    station.attribute === 'CTP' ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {station.attribute}
                </span>
                <span className="text-[11px] font-semibold text-slate-700">
                  {level === 3 ? '高風險・L3' : level !== null ? `L${level}` : '無 KPOV'}
                </span>
              </span>
              <span className="mt-1.5 block text-sm font-semibold leading-snug text-slate-900">
                {station.displayName}
              </span>
              <span className="mt-2 flex flex-wrap gap-1">
                {counts.blocks > 0 && (
                  <span className="rounded-full bg-red-700 px-2 py-0.5 text-[11px] font-semibold text-white">
                    Block {counts.blocks}
                  </span>
                )}
                {counts.repairs > 0 && (
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-red-600 ring-1 ring-inset ring-red-200">
                    維修 {counts.repairs}
                  </span>
                )}
                {counts.complaints > 0 && (
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-red-600 ring-1 ring-inset ring-red-200">
                    客訴 {counts.complaints}
                  </span>
                )}
                {/* 維修／客訴次數還沒拿到時不能說「無預警」 */}
                {risk && !alert && (
                  <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-inset ring-black/5">
                    無預警
                  </span>
                )}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
