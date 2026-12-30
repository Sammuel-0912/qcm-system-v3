import { useEffect, useState } from 'react'

import { api, type LineSettings, type ShiftDef, type StationRef } from '../api/client'
import { getDataset } from '../api/session'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { formatLocalDateTime } from '../utils/datetime'

const WEEKDAYS = ['週一', '週二', '週三', '週四', '週五', '週六', '週日']
const MAX_SHIFTS = 4
const THREE_SHIFTS: ShiftDef[] = [
  { name: '早班', start: '06:00', hours: 8, exportName: '早班' },
  { name: '中班', start: '14:00', hours: 8, exportName: '中班' },
  { name: '晚班', start: '22:00', hours: 8, exportName: '晚班' },
]

function shiftText(shifts: ShiftDef[]): string {
  return shifts.map((s) => `${s.name} ${s.start}（${s.hours}h）`).join('、')
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback
}

const input = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:bg-slate-50 disabled:text-slate-500'
const card = 'rounded-lg border border-slate-200 bg-white p-5'
const primary =
  'rounded-md bg-[#0086DB] px-4 py-2 text-sm font-medium text-white hover:bg-[#0074bf] disabled:cursor-not-allowed disabled:opacity-50'
const secondary = 'rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'

/**
 * 產線設定（v2.25，spec §30）：目前選的那條線的班別（帶生效日）、點檢看板起算日與不生產星期、站別現場名稱與順序。
 * 所有管理者看得到這頁；只有可匯入這個廠的管理者能修改。
 */
export default function LineSettingsPage() {
  const { blank, off } = useBlank()
  const [data, setData] = useState<LineSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // 班別編輯
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [shifts, setShifts] = useState<ShiftDef[]>([])
  // 點檢看板與站別
  const [checkFrom, setCheckFrom] = useState('')
  const [offWeekdays, setOffWeekdays] = useState<number[]>([])
  const [stations, setStations] = useState<StationRef[]>([])

  function load(next: LineSettings) {
    setData(next)
    setEffectiveFrom(next.today)
    setShifts(next.todayShifts.map((s) => ({ ...s })))
    setCheckFrom(next.checkFrom)
    setOffWeekdays(next.offWeekdays)
    setStations(next.stations.map((s) => ({ ...s })))
  }

  useEffect(() => {
    api
      .lineSettings()
      .then((next) => {
        load(next)
        setLoadError(null)
      })
      .catch((err) => setLoadError(errorText(err, '載入失敗')))
  }, [retry])

  async function run(action: () => Promise<LineSettings>, done: string) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      load(await action())
      setNotice(done)
    } catch (err) {
      setError(errorText(err, '儲存失敗'))
    } finally {
      setBusy(false)
    }
  }

  const editable = Boolean(data?.editable)

  function updateShift(index: number, patch: Partial<ShiftDef>) {
    setShifts((list) => list.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  }

  function moveStation(index: number, delta: number) {
    setStations((list) => {
      const target = index + delta
      if (target < 0 || target >= list.length) return list
      const out = [...list]
      ;[out[index], out[target]] = [out[target], out[index]]
      return out
    })
  }

  return (
    <AppShell title="產線設定">
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold text-slate-800">{blank ? getDataset() : (data?.dataset ?? '…')}</h2>
          {data && <span className="text-sm text-slate-500">目前班別：{data.currentShift}</span>}
          {data?.updatedAt && (
            <span className="text-xs text-slate-400">
              最後修改：{data.updatedBy}・{formatLocalDateTime(data.updatedAt)}
            </span>
          )}
        </div>
        {data && !editable && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            只有這個廠的管理者可以修改產線設定，你目前只能檢視。
          </div>
        )}
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>
        )}
        {loadError && <LoadError message={loadError} onRetry={() => setRetry((k) => k + 1)} />}
        {!data && !loadError && <p className="py-10 text-center text-sm text-slate-400">載入中…</p>}

        {data && (
          <fieldset {...off} className="min-w-0 space-y-5">
            {/* ── 班別 ── */}
            <section className={card}>
              <h3 className="text-base font-semibold text-slate-800">班別</h3>
              <p className="mt-1 text-sm text-slate-500">
                點檢監控的當班進度、漏點檢與點檢紀錄匯出的班別都依這裡。改班別會新增一個版本，
                <strong className="font-semibold text-slate-700">生效日之前的點檢時段與漏點檢統計沿用舊班別</strong>。
                時間為廠區時間（UTC{data.utcOffset >= 0 ? '+' : ''}
                {data.utcOffset}）。
              </p>

              <ol className="mt-4 space-y-1.5 text-sm">
                <li className="flex flex-wrap gap-x-3 text-slate-500">
                  <span className="w-28 shrink-0">系統預設</span>
                  <span>{blank ? NO_DATA : shiftText(data.defaultShifts)}</span>
                </li>
                {data.shiftVersions.map((v) => (
                  <li key={v.effectiveFrom} className="flex flex-wrap items-center gap-x-3">
                    <span className="w-28 shrink-0 font-medium text-slate-700">{v.effectiveFrom} 起</span>
                    <span className="text-slate-700">{shiftText(v.shifts)}</span>
                    {editable && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`刪除 ${v.effectiveFrom} 起的班別版本？那段期間會改用前一版。`)) {
                            void run(() => api.deleteShiftVersion(v.effectiveFrom), `已刪除 ${v.effectiveFrom} 起的班別版本`)
                          }
                        }}
                        className="text-xs text-red-600 underline underline-offset-2 disabled:opacity-50"
                      >
                        刪除
                      </button>
                    )}
                  </li>
                ))}
              </ol>

              {editable && (
                <div className="mt-5 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-500">新版本生效日</span>
                      <input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className={input} />
                    </label>
                    <button type="button" className={secondary} onClick={() => setShifts(THREE_SHIFTS.map((s) => ({ ...s })))}>
                      套用三班制範本
                    </button>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="text-xs text-slate-500">
                        <tr>
                          <th className="py-1.5 pr-2 font-medium">班別名稱</th>
                          <th className="py-1.5 pr-2 font-medium">開始時間</th>
                          <th className="py-1.5 pr-2 font-medium">時數</th>
                          <th className="py-1.5 pr-2 font-medium">匯出名稱</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {shifts.map((s, i) => (
                          <tr key={i}>
                            <td className="py-1 pr-2">
                              <input aria-label="班別名稱" value={s.name} maxLength={20}
                                onChange={(e) => updateShift(i, { name: e.target.value })} className={`${input} w-28`} />
                            </td>
                            <td className="py-1 pr-2">
                              <input aria-label="開始時間" type="time" value={s.start}
                                onChange={(e) => updateShift(i, { start: e.target.value })} className={input} />
                            </td>
                            <td className="py-1 pr-2">
                              <input aria-label="時數" type="number" min={0.5} max={24} step={0.5} value={s.hours}
                                onChange={(e) => updateShift(i, { hours: Number(e.target.value) })} className={`${input} w-20`} />
                            </td>
                            <td className="py-1 pr-2">
                              <input aria-label="匯出名稱" value={s.exportName} maxLength={20} placeholder={s.name}
                                onChange={(e) => updateShift(i, { exportName: e.target.value })} className={`${input} w-28`} />
                            </td>
                            <td className="py-1 text-right">
                              <button type="button" disabled={shifts.length <= 1}
                                onClick={() => setShifts((list) => list.filter((_, j) => j !== i))}
                                className="text-xs text-slate-500 underline underline-offset-2 disabled:opacity-40">
                                移除
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button type="button" className={secondary} disabled={shifts.length >= MAX_SHIFTS}
                      onClick={() => setShifts((list) => [...list, { name: '', start: '00:00', hours: 8, exportName: '' }])}>
                      新增班別
                    </button>
                    <button
                      type="button"
                      className={primary}
                      disabled={busy || !effectiveFrom}
                      onClick={() =>
                        void run(() => api.saveShiftVersion(effectiveFrom, shifts), `已儲存 ${effectiveFrom} 起的班別`)
                      }
                    >
                      儲存班別
                    </button>
                    <span className="text-xs text-slate-400">同一個生效日再儲存會覆蓋那一版</span>
                  </div>
                </div>
              )}
            </section>

            {/* ── 點檢看板＋站別 ── */}
            <section className={card}>
              <h3 className="text-base font-semibold text-slate-800">點檢看板</h3>
              <div className="mt-3 flex flex-wrap items-start gap-6">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-500">起算日（之前為試運行，不算漏點檢與異常次數）</span>
                  <input type="date" value={checkFrom} disabled={!editable} onChange={(e) => setCheckFrom(e.target.value)} className={input} />
                </label>
                <fieldset>
                  <legend className="mb-1 text-xs font-medium text-slate-500">不生產的星期（看板可勾選是否排除）</legend>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {WEEKDAYS.map((label, day) => (
                      <label key={day} className="flex items-center gap-1 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          disabled={!editable}
                          checked={offWeekdays.includes(day)}
                          onChange={(e) =>
                            setOffWeekdays((list) => (e.target.checked ? [...list, day].sort() : list.filter((d) => d !== day)))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>

              <h3 className="mt-6 text-base font-semibold text-slate-800">站別顯示</h3>
              <p className="mt-1 text-sm text-slate-500">
                站別清單來自這條線的 KPOV 庫。現場名稱留白就顯示 KPOV 庫的站名；順序影響總覽的站別風險地圖。
              </p>
              {stations.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">{blank ? NO_DATA : '這條線的 KPOV 庫還沒有站別'}</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500">
                      <tr>
                        <th className="px-2 py-2 font-medium">#</th>
                        <th className="px-2 py-2 font-medium">設備ID</th>
                        <th className="px-2 py-2 font-medium">KPOV 庫站名</th>
                        <th className="px-2 py-2 font-medium">屬性</th>
                        <th className="px-2 py-2 font-medium">現場名稱</th>
                        <th className="px-2 py-2 font-medium">順序</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stations.map((s, i) => (
                        <tr key={s.equipmentCode}>
                          <td className="px-2 py-1.5 text-slate-400">{i + 1}</td>
                          <td className="px-2 py-1.5 font-mono text-xs text-slate-600">{s.equipmentCode}</td>
                          <td className="px-2 py-1.5 text-slate-700">{s.station}</td>
                          <td className="px-2 py-1.5 text-slate-500">{s.attribute}</td>
                          <td className="px-2 py-1.5">
                            <input
                              aria-label={`${s.station} 的現場名稱`}
                              value={s.displayName === s.station ? '' : s.displayName}
                              placeholder={s.station}
                              maxLength={40}
                              disabled={!editable}
                              onChange={(e) =>
                                setStations((list) =>
                                  list.map((x, j) => (j === i ? { ...x, displayName: e.target.value || x.station } : x)),
                                )
                              }
                              className={`${input} w-full min-w-[10rem]`}
                            />
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5">
                            <button type="button" aria-label="上移" disabled={!editable || i === 0} onClick={() => moveStation(i, -1)}
                              className="rounded px-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30">↑</button>
                            <button type="button" aria-label="下移" disabled={!editable || i === stations.length - 1}
                              onClick={() => moveStation(i, 1)}
                              className="rounded px-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30">↓</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {editable && (
                <div className="mt-4 flex items-center gap-3">
                  <button
                    type="button"
                    className={primary}
                    disabled={busy || !checkFrom}
                    onClick={() =>
                      void run(
                        () =>
                          api.saveLineSettings({
                            checkFrom,
                            offWeekdays,
                            stations: stations.map((s) => ({ equipmentCode: s.equipmentCode, displayName: s.displayName })),
                          }),
                        '已儲存點檢看板與站別設定',
                      )
                    }
                  >
                    儲存點檢看板與站別
                  </button>
                  {!data.stored && <span className="text-xs text-slate-400">目前用系統預設，儲存後改用這裡的設定</span>}
                </div>
              )}
            </section>
          </fieldset>
        )}
      </main>
    </AppShell>
  )
}
