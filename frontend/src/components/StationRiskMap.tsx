import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, type ChangeWindow, type StationLevelCounts } from '../api/client'
import { LEVEL_COLORS } from '../constants'

type Props = {
  window: ChangeWindow
  scopeLabel: string
  reloadKey?: number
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

type Risk = Awaited<ReturnType<typeof api.stationRisk>>
type Stations = Awaited<ReturnType<typeof api.stationKpovLevels>>['stations']

/**
 * 站別風險地圖：目前這條線每站一張卡片，底色＝該站現況的最高 Level（與象限圖同一套顏色），沒有 KPOV 時為白色；
 * 期間內的維修／客訴次數以標籤顯示。v2.40（spec §45）起只看現況、不能點，選到線別才顯示。
 */
export function StationRiskMap({ window, scopeLabel, reloadKey }: Props) {
  const [risk, setRisk] = useState<Risk | null>(null)
  const [stations, setStations] = useState<Stations | null>(null)

  useEffect(() => {
    let alive = true
    api
      .stationKpovLevels()
      .then((d) => alive && setStations(d.stations))
      .catch(() => alive && setStations([]))
    return () => {
      alive = false
    }
  }, [reloadKey])

  useEffect(() => {
    let alive = true
    api
      .stationRisk(window)
      .then((d) => alive && setRisk(d))
      .catch(() => alive && setRisk(null))
    return () => {
      alive = false
    }
  }, [window, reloadKey])

  const alerted = (stations ?? []).filter((s) => {
    const c = risk?.stations[s.equipmentCode]
    return c && (c.repairs > 0 || c.complaints > 0)
  }).length

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-slate-900">站別風險地圖</h2>
        <span className="text-sm text-slate-500">
          {scopeLabel}・底色依現況 Level・{WINDOW_HINT[window]}・{risk && stations ? `${alerted} / ${stations.length} 站有預警` : '載入中…'}
        </span>
        {risk && risk.unmappedComplaints > 0 && (
          <Link to="/complaints" className="text-xs text-amber-700 underline underline-offset-2">
            另有 {risk.unmappedComplaints} 筆客訴未對應站別
          </Link>
        )}
      </div>

      {stations?.length === 0 && <p className="py-6 text-center text-sm text-slate-400">尚無 KPOV 資料</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stations?.map((station) => {
          const counts = risk?.stations[station.equipmentCode] ?? { repairs: 0, complaints: 0, worstLevel: null }
          const alert = counts.repairs > 0 || counts.complaints > 0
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
                {!alert && (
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
