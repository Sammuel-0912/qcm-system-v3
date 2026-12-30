import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { api, type CheckMonitorRow, type CheckShift, type SlotState } from '../api/client'
import { ALL_MODELS, CheckModelSelect, usableModel, useCheckModel } from '../components/CheckModelSelect'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { CheckKindTag, KpivLevelBadge } from '../components/KpivLevelBadge'
import { PhotoCheckButton } from '../components/PhotoCheckButton'

const SLOT_CLASS: Record<SlotState, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-red-500',
  missed: 'bg-red-100 ring-1 ring-inset ring-red-300',
  current: 'bg-white ring-2 ring-inset ring-amber-400',
  upcoming: 'bg-slate-100',
}

function hhmm(value: string | null) {
  if (!value) return '—'
  const d = new Date(value)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * 拍照點檢：產線不便貼二維碼，改為選站別後逐項拍照上傳，上傳成功即算點檢。
 * 版面以手機直式為主。站別存在網址（?station=），可做成書籤直接開。
 */
export default function PhotoInspectPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { blank } = useBlank()
  const station = blank ? '' : (searchParams.get('station') ?? '')
  const [stations, setStations] = useState<string[]>([])
  const [models, setModels] = useState<string[] | null>(null) // null＝還沒載入
  const [savedModel, setModel] = useCheckModel()
  const model = usableModel(models ?? [], savedModel)
  const [items, setItems] = useState<CheckMonitorRow[]>([])
  const [shift, setShift] = useState<CheckShift | null>(null)
  const [error, setError] = useState<string | null>(null)
  // items 是哪一站的；和目前選的站不同就不顯示，避免對著別站的項目拍照
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const latest = useRef(0)
  // 上傳完成的回呼可能在換站之後才回來，一律查目前選的站
  const stationRef = useRef(station)
  stationRef.current = station
  const modelRef = useRef(savedModel)
  modelRef.current = savedModel

  const load = useCallback(async () => {
    const id = ++latest.current
    const wanted = stationRef.current
    const wantedModel = modelRef.current
    try {
      const body = await api.checkItems(wanted || undefined, wantedModel || undefined)
      if (id !== latest.current) return
      setModels(body.models)
      setStations(body.stations)
      setItems(body.items)
      setShift(body.shift)
      setLoadedFor(`${wanted}|${wantedModel}`)
      setError(null)
    } catch (err) {
      if (id === latest.current) setError(err instanceof Error ? err.message : '載入失敗')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, station, savedModel])

  const needModel = Boolean(models?.length) && !model
  const current = loadedFor === `${station}|${savedModel}` && !needModel

  return (
    <AppShell title="拍照管理">
      <main className="mx-auto max-w-lg space-y-4 px-4 py-5">
        {models && models.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">機種</span>
            <CheckModelSelect models={models} value={model} onChange={setModel} className="w-full px-3 py-2.5 text-base" />
          </label>
        )}
        <div>
          <label htmlFor="station" className="mb-1 block text-sm font-medium text-slate-700">
            站別
          </label>
          <select
            id="station"
            value={station}
            onChange={(e) => setSearchParams(e.target.value ? { station: e.target.value } : {})}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-base"
          >
            <option value="">請選擇站別</option>
            {stations.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {shift && !blank && (
            <p className="mt-1.5 text-xs text-slate-500">
              {shift.label}
              {shift.ended && '（已結束）'}・依各項點檢頻率拍照（開線/班：每班一次；巡檢：依標示間隔），上傳成功即算完成
            </p>
          )}
        </div>

        {error && <LoadError message={error} onRetry={() => void load()} />}

        {blank && <p className="py-8 text-center text-sm text-slate-500">{NO_DATA}</p>}
        {station && needModel && !error && (
          <p className="py-8 text-center text-sm text-slate-600">請先選目前生產的機種，再逐項拍照</p>
        )}
        {station && current && items.length === 0 && !error && (
          <p className="py-8 text-center text-sm text-slate-400">{model ? '此站別沒有這個機種要點檢的項目' : '此站別沒有高風險點檢項目'}</p>
        )}

        <ul className="space-y-3">
          {(current ? items : []).map((item) => (
            <li key={item.id} className="rounded-lg border border-slate-200 bg-white p-4">
              <CheckKindTag kind={item.kind} />
              {model === ALL_MODELS && item.models.length > 0 && (
                <span className="ml-2 text-sm text-slate-600">只限機種 {item.models.join('、')}</span>
              )}
              <p className="mt-1 text-base text-slate-900">{item.checkContent}</p>
              {item.kpivControlLevel && <KpivLevelBadge value={item.kpivControlLevel} />}
              <p className="mt-0.5 text-xs text-slate-500">
                {item.kpovName} <span className="font-mono">{item.kpovNo}</span> ・{' '}
                {item.frequency ?? `${item.intervalHours}h/次`}
              </p>

              <div className="mt-3 flex items-center gap-2">
                {item.dueThisShift === false ? (
                  <span className="text-xs text-slate-400">本班免點檢（{item.skipReason}）</span>
                ) : (
                  <>
                    <div className="flex gap-0.5" role="img" aria-label={`本班完成 ${item.progress}%`}>
                      {item.slots.map((slot) => (
                        <span key={slot.start} className={`h-3.5 w-6 rounded-sm ${SLOT_CLASS[slot.state]}`} />
                      ))}
                    </div>
                    <span className="text-sm font-semibold tabular-nums text-slate-800">{item.progress}%</span>
                  </>
                )}
                <span className="ml-auto text-xs text-slate-500">
                  上次 {hhmm(item.lastInspectedAt)}
                  {item.lastPhotoUrl && (
                    <>
                      {' '}
                      <a href={item.lastPhotoUrl} target="_blank" rel="noreferrer" className="underline">
                        看照片
                      </a>
                    </>
                  )}
                </span>
              </div>

              <div className="mt-3 border-t border-slate-100 pt-3">
                <PhotoCheckButton item={item} model={model || undefined} onUploaded={() => void load()} />
              </div>
            </li>
          ))}
        </ul>
      </main>
    </AppShell>
  )
}
