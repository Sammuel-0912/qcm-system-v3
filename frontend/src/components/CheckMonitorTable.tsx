import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, type CheckMonitorResponse, type CheckMonitorRow, type CheckSlot, type SlotState } from '../api/client'
import { ALL_MODELS, CheckModelSelect, usableModel, useCheckModel } from './CheckModelSelect'
import { CheckKindTag, KpivLevelBadge } from './KpivLevelBadge'
import { PhotoCheckButton } from './PhotoCheckButton'
import { LoadError } from './LoadError'
import { useAuth } from '../auth/AuthContext'
import { NO_DATA, useBlank } from '../blank'
import { formatLocalDateTime } from '../utils/datetime'

// 點檢時段隨時間變化，每分鐘重抓
const REFRESH_MS = 60_000

type Props = {
  scopeLabel: string
  reloadKey: number
  /** 拍照點檢上傳後，同頁其他點檢數字也要重抓 */
  onChanged: () => void
}

const SLOT: Record<SlotState, { label: string; className: string }> = {
  ok: { label: '已點檢・正常', className: 'bg-emerald-500' },
  warn: { label: '已點檢・異常', className: 'bg-red-500' },
  missed: { label: '漏檢', className: 'bg-red-100 ring-1 ring-inset ring-red-300' },
  current: { label: '本時段待點檢', className: 'bg-white ring-2 ring-inset ring-amber-400' },
  upcoming: { label: '尚未到', className: 'bg-slate-100' },
}

function hhmm(value: string) {
  const d = new Date(value)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function slotTitle(slot: CheckSlot) {
  const range = `${hhmm(slot.start)}–${hhmm(slot.end)}`
  const at = slot.inspectedAt ? `（${hhmm(slot.inspectedAt)} 點檢）` : ''
  const photo = slot.photoUrl ? '・點擊看照片' : ''
  return `${range} ${SLOT[slot.state].label}${at}${photo}`
}

/** 需要處理的排前面：有異常 → 有漏檢 → 完成度低 */
function urgency(row: CheckMonitorRow) {
  const warn = row.slots.some((s) => s.state === 'warn') ? 0 : 1
  const missed = row.slots.some((s) => s.state === 'missed') ? 0 : 1
  return [warn, missed, row.progress] as const
}

function compare(a: CheckMonitorRow, b: CheckMonitorRow) {
  const ua = urgency(a)
  const ub = urgency(b)
  for (let i = 0; i < ua.length; i++) if (ua[i] !== ub[i]) return ua[i] - ub[i]
  return 0
}

function Progress({ row }: { row: CheckMonitorRow }) {
  if (row.dueThisShift === false) {
    return <span className="text-sm text-slate-600">本班免點檢（{row.skipReason}）</span>
  }
  return (
    <div className="flex items-center gap-2">
      <div className="flex min-w-[9.25rem] gap-0.5" role="img" aria-label={`本班完成 ${row.progress}%`}>
        {row.slots.map((slot) =>
          slot.photoUrl ? (
            <a
              key={slot.start}
              href={slot.photoUrl}
              target="_blank"
              rel="noreferrer"
              title={slotTitle(slot)}
              className={`h-5 w-7 rounded-sm ${SLOT[slot.state].className} hover:opacity-80`}
            />
          ) : (
            <span
              key={slot.start}
              title={slotTitle(slot)}
              className={`h-5 w-7 rounded-sm ${SLOT[slot.state].className}`}
            />
          ),
        )}
      </div>
      <span className="w-12 text-right text-base font-semibold tabular-nums text-slate-800">{row.progress}%</span>
    </div>
  )
}

/** Level 3 項目點檢監控（v2.53，spec §58）：目前線別本班每個點檢項目的執行狀況，可直接拍照點檢 */
export function CheckMonitorTable({ scopeLabel, reloadKey, onChanged }: Props) {
  const { canWrite } = useAuth()
  const { blank } = useBlank()
  const [data, setData] = useState<CheckMonitorResponse | null>(null)
  const [failed, setFailed] = useState(false)
  const [savedModel, setModel] = useCheckModel()
  const models = data?.models ?? []
  const model = usableModel(models, savedModel)
  const blocked = (row: CheckMonitorRow) =>
    models.length > 0 && !model
      ? '請先在上方選目前生產的機種'
      : model !== ALL_MODELS && row.models.length > 0 && !row.models.includes(model)
        ? `這一項只適用機種 ${row.models.join('、')}`
        : undefined

  const load = useCallback(
    () =>
      api.checkMonitor().then(
        (d) => {
          setData(d)
          setFailed(false)
        },
        () => setFailed(true),
      ),
    [],
  )
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [load, reloadKey])

  const rows = data ? [...data.items].sort(compare) : []
  const muted = 'text-sm text-slate-600'

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base font-semibold text-slate-900">Level 3 項目點檢監控</h2>
        <span className={muted}>{scopeLabel}</span>
        {canWrite && <CheckModelSelect models={models} value={model} onChange={setModel} className="h-9 px-2 text-sm" />}
        {data && data.summary.total > 0 && (
          <span className="flex flex-wrap items-center gap-2 text-sm sm:ml-auto">
            <span className="text-slate-600">
              {data.shift.label}
              {data.shift.ended && '（已結束）'}
            </span>
            <span className="rounded bg-slate-100 px-2 py-1 font-semibold text-slate-900">平均完成 {data.summary.progress}%</span>
            {data.summary.warnSlots > 0 && (
              <span className="rounded bg-red-100 px-2 py-1 font-semibold text-red-700">異常 {data.summary.warnSlots} 次</span>
            )}
            {data.summary.missedSlots > 0 && (
              <span className="rounded bg-red-50 px-2 py-1 font-semibold text-red-700 ring-1 ring-inset ring-red-200">
                漏檢 {data.summary.missedSlots} 次
              </span>
            )}
          </span>
        )}
      </div>

      {!data && failed ? (
        <LoadError message="載入失敗" onRetry={() => void load()} />
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-slate-500">{blank ? NO_DATA : data ? '這條線沒有 Level 3 點檢項目' : '載入中…'}</p>
      ) : (
        <div className="max-h-[34rem] overflow-auto" tabIndex={0} role="region" aria-label="點檢項目清單">
          <table className="w-full min-w-[60rem] table-fixed text-left text-base">
            <colgroup>
              {['18%', '17%', '29%', '14%', '22%'].map((width, i) => (
                <col key={i} style={{ width }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10 bg-white text-sm text-slate-600 shadow-[inset_0_-1px_0_#cbd5e1]">
              <tr>
                {['站別', 'KPOV', 'KPIV(x) 點檢內容', '點檢頻率', '執行狀況（本班）'].map((h) => (
                  <th key={h} className="py-2.5 pr-4 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-slate-200 align-top last:border-0 [&>td]:py-3 [&>td]:pr-4">
                  <td>
                    <span className="block font-medium text-slate-900">{row.station ?? '—'}</span>
                    <span className="font-mono text-sm text-slate-500">{row.equipmentCode ?? '未對應設備'}</span>
                  </td>
                  <td>
                    <span className="block text-slate-900">{row.kpovName ?? '—'}</span>
                    <span className="font-mono text-sm text-slate-500">{row.kpovNo}</span>
                    <span className="mt-1 block">
                      <CheckKindTag kind={row.kind} />
                    </span>
                  </td>
                  <td className="text-slate-900">
                    {row.checkContent}
                    {row.kpivControlLevel && (
                      <span className="block">
                        <KpivLevelBadge value={row.kpivControlLevel} />
                      </span>
                    )}
                  </td>
                  <td className="text-slate-700">
                    {row.frequency ?? `${row.intervalHours}h/次`}
                    {row.models.length > 0 && <span className="block text-sm text-slate-500">機種 {row.models.join('、')}</span>}
                  </td>
                  <td>
                    <Progress row={row} />
                    <span className={`mt-1 block tabular-nums ${muted}`}>
                      {row.dueThisShift === false ? '' : `${row.completed}/${row.slots.length} 次・`}上次{' '}
                      {row.lastInspectedAt ? formatLocalDateTime(row.lastInspectedAt).slice(5, 16) : '—'}
                      {row.lastPhotoUrl && (
                        <>
                          ・
                          <a href={row.lastPhotoUrl} target="_blank" rel="noreferrer" className="underline">
                            照片
                          </a>
                        </>
                      )}
                    </span>
                    {row.lastNote && (
                      <span className="block text-sm text-red-700" title="最近一次點檢的異常說明">
                        {row.lastNote}
                      </span>
                    )}
                    {row.equipmentCode && (
                      <div className="mt-2">
                        <PhotoCheckButton
                          item={row}
                          model={model || undefined}
                          blocked={blocked(row)}
                          onUploaded={() => {
                            void load()
                            onChanged()
                          }}
                          compact
                        />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ul className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-700">
        {(Object.keys(SLOT) as SlotState[]).map((state) => (
          <li key={state} className="flex items-center gap-2">
            <span className={`h-4 w-5 rounded-sm ${SLOT[state].className}`} />
            {SLOT[state].label}
          </li>
        ))}
      </ul>
      <p className={`mt-2 ${muted}`}>
        依點檢頻率切格：每班一次（開線/班）每班 1 格，每 2 小時（巡檢 2h/次）每 2 小時一格，每日一次只在當天第一班 1 格；同一時段點檢多次只算一次。結果來自{' '}
        {/* DQA 沒有拍照管理頁（v2.81） */}
        {blank ? (
          '拍照管理'
        ) : (
          <Link to="/ar/photo" className="underline hover:text-slate-900">
            拍照管理
          </Link>
        )}
        ，每分鐘自動更新。
      </p>
    </>
  )
}
