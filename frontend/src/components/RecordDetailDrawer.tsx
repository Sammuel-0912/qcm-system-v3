import { useEffect, useState } from 'react'

import { api, type Complaint, type HistoryResponse, type MeasurePhoto, type RecordInfo, type RecordKind, type RepairRecord } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { formatLocalDateTime, recordDate, recordTime } from '../utils/datetime'
import { FIELD_LABELS } from './EightDForm'
import { EightDEditScreen } from './EightDEditScreen'
import { EightDPanel } from './EightDPanel'
import { LevelTimeline } from './LevelTimeline'
import { LoadError } from './LoadError'
import { MeasurePhotos } from './MeasurePhotos'

/** 要開的紀錄：維修或客訴，另帶 KPOV×設備供「等級歷程」分頁使用 */
export type RecordTarget = {
  repairId?: number | null
  complaintId?: number | null
  kpovNo?: string | null
  equipmentCode?: string | null
}

type Tab = 'detail' | 'history'

function day(value: string | null) {
  return recordDate(value)
}

function Measure({
  title,
  text,
  at,
  tone,
  photos,
}: {
  title: string
  text: string | null
  at: string | null
  tone: string
  photos: MeasurePhoto[]
}) {
  return (
    <div className="rounded-md border border-slate-200 bg-white p-3">
      <h4 className="mb-1 text-xs font-semibold text-[#1F5C7A]">{title}</h4>
      <p className="whitespace-pre-wrap text-sm text-slate-800">{text || '—'}</p>
      {at && <p className={`mt-1 text-xs tabular-nums ${tone}`}>{day(at)}</p>}
      {photos.length > 0 && (
        <div className="mt-2">
          <MeasurePhotos
            label={title}
            photos={photos.map((p) => ({ key: p.id, url: p.url, note: `${p.uploadedBy}・${formatLocalDateTime(p.uploadedAt).slice(0, 16)}` }))}
          />
        </div>
      )}
    </div>
  )
}

/** 基本資料、改善對策的照片（v2.48）；沒有照片就不顯示 */
function PhotoBox({ title, photos }: { title: string; photos: MeasurePhoto[] }) {
  if (photos.length === 0) return null
  return (
    <div className="rounded-md border border-slate-200 bg-white p-3">
      <h4 className="mb-2 text-xs font-semibold text-[#1F5C7A]">{title}照片</h4>
      <MeasurePhotos
        label={title}
        photos={photos.map((p) => ({ key: p.id, url: p.url, note: `${p.uploadedBy}・${formatLocalDateTime(p.uploadedAt).slice(0, 16)}` }))}
      />
    </div>
  )
}

/** 系統新增的紀錄：新增者與時間；Excel 也有同一筆時列出兩邊不同的欄位，讓新增者或管理者決定（v2.38） */
function OriginBox({
  kind,
  id,
  info,
  onResolved,
}: {
  kind: RecordKind
  id: number
  info: RecordInfo
  onResolved: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (info.origin !== 'system') return null
  const resolve = async (use: 'system' | 'excel') => {
    const ask =
      use === 'system'
        ? '以系統這筆為主？Excel 的那一列之後匯入都會略過，不再詢問。'
        : '以 Excel 為主？這筆會換成 Excel 那一列的內容，系統新增時填的內容（含 8D）不保留，之後就是一般 Excel 紀錄。' +
          (kind === 'repair' ? '\n等級會重新計算。' : '')
    if (!window.confirm(ask)) return
    setBusy(true)
    setError(null)
    try {
      await api.resolveRecord(kind, id, use)
      onResolved(use === 'system' ? '已決定以系統為主' : '已改用 Excel 的內容')
    } catch (err) {
      setError(err instanceof Error ? err.message : '決定失敗')
    } finally {
      setBusy(false)
    }
  }
  const pending = info.pending.length > 0
  return (
    <div className={`rounded-md border p-3 text-sm ${pending ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
      <p className="text-xs text-slate-600">
        <span className="mr-1.5 rounded bg-[#0086DB]/10 px-1.5 py-0.5 font-semibold text-[#0086DB]">系統新增</span>
        {info.createdBy ?? '—'} · {info.createdAt ? formatLocalDateTime(info.createdAt) : '—'}
        {info.prefer === 'system' && <span className="ml-1.5 text-slate-400">（已選擇以系統為主，Excel 的同一筆會略過）</span>}
      </p>
      {pending && (
        <div className="mt-2">
          <p className="font-semibold text-amber-800">Excel 也有這一筆，請決定以哪一邊為主（決定前以系統這筆為準）</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-xs">
              <thead className="text-slate-500">
                <tr>
                  <th className="py-1 pr-2 font-medium">欄位</th>
                  <th className="py-1 pr-2 font-medium">系統</th>
                  <th className="py-1 font-medium">Excel</th>
                </tr>
              </thead>
              <tbody>
                {info.pending.map((d) => (
                  <tr key={d.field} className="border-t border-amber-200 align-top">
                    <td className="py-1 pr-2 text-slate-600">
                      {d.section === '8d' && <span className="mr-1 text-[10px] text-slate-400">8D</span>}
                      {d.section === '8d' ? (FIELD_LABELS[d.field] ?? d.label) : d.label}
                    </td>
                    <td className="whitespace-pre-wrap break-words py-1 pr-2 text-slate-800">{d.system ?? '—'}</td>
                    <td className="whitespace-pre-wrap break-words py-1 text-slate-800">{d.excel ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
          {info.canResolve ? (
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <button
                onClick={() => void resolve('system')}
                disabled={busy}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                以系統為主
              </button>
              <button
                onClick={() => void resolve('excel')}
                disabled={busy}
                className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                以 Excel 為主
              </button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">由新增者本人或管理者決定。</p>
          )}
        </div>
      )}
    </div>
  )
}

function Facts({ lines }: { lines: [string, string | number | null | undefined][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-1.5 rounded-md border border-slate-200 bg-white p-3 text-sm sm:grid-cols-2">
      {lines.map(([term, value]) => (
        <div key={term} className="min-w-0">
          <dt className="text-xs text-slate-400">{term}</dt>
          <dd className="whitespace-pre-wrap break-words text-slate-800">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * 措施表的列明細：「8D 明細」（緊急措施、長期措施、8D 四段）與「等級歷程」（KPOV 時間軸）兩個分頁。
 * 維修讀 GET /repairs/{id}，客訴讀 GET /complaints/{id}。
 * 有傳 onDeleted 時，管理者在維修明細可刪除這筆紀錄（v2.20，刪除後後端重算等級）。
 * 8D 可在系統上新增／修改（v2.37）：存檔或還原後重新載入明細，並以 onEightDChanged 通知所在頁更新完成率。
 * 系統新增的紀錄（v2.38）：顯示新增者；新增者本人或管理者可刪除，Excel 也有同一筆時在這裡決定以哪邊為主。
 */
export function RecordDetailDrawer({
  target,
  onClose,
  onDeleted,
  onEightDChanged,
}: {
  target: RecordTarget
  onClose: () => void
  onDeleted?: (message: string) => void
  onEightDChanged?: () => void
}) {
  const { isAdmin } = useAuth()
  const [deleting, setDeleting] = useState(false)
  const [tab, setTab] = useState<Tab>('detail')
  const [repair, setRepair] = useState<RepairRecord | null>(null)
  const [complaint, setComplaint] = useState<Complaint | null>(null)
  const [history, setHistory] = useState<HistoryResponse | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyRetry, setHistoryRetry] = useState(0)
  const [recordError, setRecordError] = useState<string | null>(null)
  const [recordRetry, setRecordRetry] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const canHistory = Boolean(target.kpovNo && target.equipmentCode)
  const [eightDVersion, setEightDVersion] = useState(0)
  const eightDChanged = () => {
    setEightDVersion((n) => n + 1)
    onEightDChanged?.()
  }
  const [editing, setEditing] = useState(false)
  const [resolved, setResolved] = useState<string | null>(null)
  const onResolved = (message: string) => {
    setResolved(message)
    eightDChanged()
  }

  useEffect(() => {
    setError(null)
    setRepair(null)
    setComplaint(null)
    setHistory(null)
    setHistoryError(null)
    setResolved(null)
    setEditing(false)
    setTab('detail')
    setRecordError(null)
  }, [target])

  useEffect(() => {
    if (!target.kpovNo || !target.equipmentCode) return
    let alive = true
    setHistoryError(null)
    api
      .history(target.kpovNo, target.equipmentCode)
      .then((d) => alive && setHistory(d))
      .catch((err) => alive && setHistoryError(err instanceof Error ? err.message : '載入失敗'))
    return () => {
      alive = false
    }
  }, [target, historyRetry])

  // 明細：開啟時、8D 存檔或還原後（停在 8D 明細分頁）、按重試時載入
  useEffect(() => {
    let alive = true
    const ok = <T,>(set: (value: T) => void) => (value: T) => {
      if (!alive) return
      set(value)
      setRecordError(null)
    }
    const fail = (err: unknown) => alive && setRecordError(err instanceof Error ? err.message : '載入失敗')
    if (target.repairId) void api.repair(target.repairId).then(ok(setRepair)).catch(fail)
    else if (target.complaintId) void api.complaint(target.complaintId).then(ok(setComplaint)).catch(fail)
    return () => {
      alive = false
    }
  }, [target, eightDVersion, recordRetry])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 正在看照片大圖時，Esc 只關大圖
      if (e.key === 'Escape' && !document.querySelector('[data-photo-viewer]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const loading = !error && !recordError && !repair && !complaint

  const repairSystem = repair?.record?.origin === 'system'
  const canDeleteRepair = Boolean(onDeleted) && (repair?.record ? repair.record.canDelete : isAdmin)
  const canDeleteComplaint = Boolean(onDeleted) && complaint?.record?.origin === 'system' && complaint.record.canDelete

  const removeRepair = async () => {
    if (!repair || !onDeleted) return
    const name = `序號 ${repair.serialNo ?? '（無序號）'} · ${repair.kpovNo} × ${repair.equipmentCode}`
    const ok = window.confirm(
      `確定刪除這筆維修紀錄？\n${name}\n\n刪除後會重新計算這個 KPOV 的等級，無法復原。` +
        (repairSystem ? '' : '\n若 Excel 修護報表仍有這一列，下次匯入會再加回來，請一併從 Excel 刪除。'),
    )
    if (!ok) return
    setDeleting(true)
    try {
      const res = await api.deleteRepair(repair.id)
      const level = (v: number | null) => (v === null ? '—' : `Level ${v}`)
      onDeleted(`已刪除維修紀錄（${name}），現況重算為 ${level(res.levelCurrent)}（基準 ${level(res.levelBaseline)}）`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗')
      setDeleting(false)
    }
  }
  const removeComplaint = async () => {
    if (!complaint || !onDeleted) return
    const name = `${complaint.customer ?? ''} · ${complaint.kpovNo ?? ''} × ${complaint.equipmentCode ?? ''}`
    if (!window.confirm(`確定刪除這筆系統新增的客訴？\n${name}\n\n刪除後無法復原。`)) return
    setDeleting(true)
    try {
      await api.deleteComplaint(complaint.id)
      onDeleted(`已刪除系統新增的客訴（${name}）`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗')
      setDeleting(false)
    }
  }
  const record = repair ?? complaint
  const photosOf = (slot: MeasurePhoto['slot']) => (record?.photos ?? []).filter((p) => p.slot === slot)
  const facts = repair ? (
    <Facts
      lines={[
        ['測試時間', repair.testedAt ? recordTime(repair.testedAt) : null],
        ['站別', repair.station],
        ['機種／工單', [repair.productModel, repair.workOrder].filter(Boolean).join('／') || null],
        ['線別／組別', [repair.line, repair.team].filter(Boolean).join('／') || null],
        ['不良代碼', repair.defectCode],
        ['產品不良代碼', repair.productDefectCode],
        ['不良描述', repair.defectDesc],
        ['產品不良描述', repair.productDefectDesc],
        ['維修零件位置', repair.repairPartLocation],
        ['責任分類', repair.responsibility],
        ['不良原因／小分類', [repair.defectCause, repair.subCategory].filter(Boolean).join('／') || null],
        ['處理對策', repair.countermeasure],
        ['維修人員', repair.technician],
        ['修復時間', repair.repairedAt ? recordTime(repair.repairedAt) : null],
        ['維修備註', repair.remark],
      ]}
    />
  ) : complaint ? (
    <Facts
      lines={[
        ['日期', day(complaint.complainedAt)],
        ['客戶', complaint.customer],
        ['類別', complaint.category],
        ['客訴項目', complaint.item],
        ['廠區／產品廠', [complaint.site, complaint.plant].filter(Boolean).join('／') || null],
      ]}
    />
  ) : null
  const heading = repair
    ? `維修 ${repair.serialNo ?? ''}`
    : complaint
      ? `客訴 ${complaint.reportNo && complaint.reportNo !== 'NA' ? complaint.reportNo : `序號 ${complaint.serialNo ?? complaint.seq ?? ''}`}`
      : '明細'

  return (
    <aside
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l border-slate-200 bg-slate-50 shadow-2xl"
      role="dialog"
      aria-label={heading}
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">{heading}</h2>
          {(target.kpovNo || target.equipmentCode) && (
            <p className="font-mono text-xs text-slate-400">
              {target.equipmentCode} · {target.kpovNo}
            </p>
          )}
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="關閉">
          ✕
        </button>
      </div>

      <div className="flex gap-1 border-b border-slate-200 bg-white px-5" role="tablist">
        {(
          [
            ['detail', '8D 明細'],
            ['history', '等級歷程'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            disabled={value === 'history' && !canHistory}
            onClick={() => setTab(value)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${
              tab === value ? 'border-[#0086DB] font-semibold text-[#0086DB]' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-5">
        {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {resolved && tab === 'detail' && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800" role="status">
            {resolved}
          </div>
        )}
        {tab === 'history' ? (
          historyError ? (
            <LoadError message={historyError} onRetry={() => setHistoryRetry((k) => k + 1)} />
          ) : history ? <LevelTimeline data={history} /> : <p className="text-sm text-slate-400">載入中…</p>
        ) : recordError ? (
          // 存檔後重讀失敗時，舊內容已經過期，一併不顯示
          <LoadError message={recordError} onRetry={() => setRecordRetry((k) => k + 1)} />
        ) : loading ? (
          <p className="text-sm text-slate-400">載入中…</p>
        ) : repair ? (
          <>
            {repair.record && <OriginBox kind="repair" id={repair.id} info={repair.record} onResolved={onResolved} />}
            {facts}
            <PhotoBox title="基本資料" photos={photosOf('basic')} />
            {/* 系統新增的維修沒有短期、長期對策（v2.48）；之前填過的照樣顯示 */}
            {(!repairSystem || repair.emergencyMeasure || repair.improvement || photosOf('short').length > 0 || photosOf('long').length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Measure title="緊急措施" text={repair.emergencyMeasure} at={repair.emergencyMeasureAt} tone="text-red-600" photos={photosOf('short')} />
                <Measure title="長期措施（改善措施）" text={repair.improvement} at={repair.improvementAt} tone="text-slate-500" photos={photosOf('long')} />
              </div>
            )}
            <PhotoBox title="改善對策" photos={photosOf('action')} />
            <EightDPanel
              data={repair.eightD}
              edit={repair.eightDEdit}
              kind="repair"
              recordId={repair.id}
              onChanged={eightDChanged}
              onEdit={() => setEditing(true)}
            />
            {canDeleteRepair && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-red-200 bg-white p-3">
                <p className="text-xs text-slate-500">
                  {repairSystem
                    ? '刪除這筆系統新增的維修紀錄並重算等級（新增者本人或管理者）。'
                    : '刪除這筆維修紀錄並重算等級（管理者）。只從 Excel 刪列再匯入不會移除舊紀錄。'}
                </p>
                <button
                  onClick={() => void removeRepair()}
                  disabled={deleting}
                  className="shrink-0 rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {deleting ? '刪除中…' : '刪除維修紀錄'}
                </button>
              </div>
            )}
          </>
        ) : complaint ? (
          <>
            {complaint.record && (
              <OriginBox kind="complaint" id={complaint.id} info={complaint.record} onResolved={onResolved} />
            )}
            {facts}
            <div className="grid gap-3 sm:grid-cols-2">
              <Measure
                title="緊急措施"
                text={complaint.emergencyMeasure}
                at={complaint.emergencyMeasureAt}
                tone="text-red-600"
                photos={photosOf('short')}
              />
              <Measure
                title="長期措施（改善措施）"
                text={complaint.improvement}
                at={complaint.improvementAt}
                tone="text-slate-500"
                photos={photosOf('long')}
              />
            </div>
            <PhotoBox title="改善對策" photos={photosOf('action')} />
            <EightDPanel
              data={complaint.eightD}
              edit={complaint.eightDEdit}
              kind="complaint"
              recordId={complaint.id}
              onChanged={eightDChanged}
              onEdit={() => setEditing(true)}
            />
            {canDeleteComplaint && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-red-200 bg-white p-3">
                <p className="text-xs text-slate-500">刪除這筆系統新增的客訴（新增者本人或管理者）。</p>
                <button
                  onClick={() => void removeComplaint()}
                  disabled={deleting}
                  className="shrink-0 rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {deleting ? '刪除中…' : '刪除客訴'}
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>
      {editing && record && (
        <EightDEditScreen
          kind={repair ? 'repair' : 'complaint'}
          recordId={record.id}
          heading={heading}
          facts={facts}
          data={record.eightD}
          system={record.record?.origin === 'system'}
          shortTerm={{ text: record.emergencyMeasure, at: record.emergencyMeasureAt }}
          longTerm={{ text: record.improvement, at: record.improvementAt }}
          photos={record.photos ?? []}
          onClose={(changed) => {
            setEditing(false)
            if (changed) eightDChanged()
          }}
        />
      )}
    </aside>
  )
}
