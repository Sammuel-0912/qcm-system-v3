import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { api, type PhotoInspection, type PhotoInspectionStat } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { CheckTrendPanel } from '../components/CheckTrendPanel'
import { CountImportDialog } from '../components/CountImportDialog'
import { KpivLevelBadge } from '../components/KpivLevelBadge'
import { LoadError } from '../components/LoadError'
import { PhotoThumbnail, PhotoViewer } from '../components/Photo'
import { formatLocalDateTime, localInputToIso } from '../utils/datetime'

function rateTone(rate: number): string {
  if (rate >= 0.9) return 'border-emerald-200 bg-emerald-50'
  if (rate >= 0.6) return 'border-amber-200 bg-amber-50'
  return 'border-red-200 bg-red-50'
}

function rateText(rate: number): string {
  if (rate >= 0.9) return 'text-emerald-700'
  if (rate >= 0.6) return 'text-amber-700'
  return 'text-red-700'
}

function StatusBadge({ status }: { status: 'ok' | 'warn' }) {
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-semibold ${
        status === 'ok' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
      }`}
    >
      {status === 'ok' ? '正常' : '異常'}
    </span>
  )
}

/** 點檢照片大圖，上方列出站別、結果、時間與點檢內容 */
function InspectionViewer({ record, onClose }: { record: PhotoInspection; onClose: () => void }) {
  return (
    <PhotoViewer url={record.photoUrl} alt={`${record.station} 點檢照片`} label="點檢照片" onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-800">{record.station}</span>
        <StatusBadge status={record.status} />
        <span className="tabular-nums text-slate-500">{formatLocalDateTime(record.inspectedAt)}</span>
      </div>
      <p className="mt-0.5 text-xs text-slate-500">
        {record.kpovNo ? `${record.kpovNo} · ` : ''}
        {record.checkContent}
        {record.productModel && ` · 機種 ${record.productModel}`}
        {record.note && <span className="ml-1 text-amber-700">（{record.note}）</span>}
      </p>
    </PhotoViewer>
  )
}

/**
 * 緊急措施（v2.15）：工程師在點檢紀錄上補填，按「儲存」才寫入；有該廠權限的人都可以修改。
 * 顯示最後修改人與時間。
 */
function EmergencyMeasureCell({ record, onSaved }: { record: PhotoInspection; onSaved: (saved: PhotoInspection) => void }) {
  const saved = record.emergencyMeasure ?? ''
  const [value, setValue] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setValue(saved), [saved])
  const dirty = value.trim() !== saved.trim()
  const { canWrite } = useAuth()
  // 管理層只能看（v2.39）：只顯示已填的內容
  if (!canWrite) {
    return saved ? <p className="w-56 whitespace-pre-line text-xs text-slate-700">{saved}</p> : <span className="text-slate-300">—</span>
  }

  async function save() {
    setSaving(true)
    setError(null)
    try {
      onSaved(await api.saveCheckEmergencyMeasure(record.id, value))
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="w-56">
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="填寫緊急措施"
        aria-label="緊急措施"
        className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
      />
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || saving}
          className="rounded bg-[#0086DB] px-2 py-0.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {saving ? '儲存中…' : '儲存'}
        </button>
        {dirty && !saving && (
          <button type="button" onClick={() => setValue(saved)} className="text-xs text-slate-500 hover:underline">
            取消
          </button>
        )}
        {!dirty && record.emergencyMeasureAt && (
          <span className="truncate text-[11px] text-slate-400" title={`${record.emergencyMeasureBy ?? ''} ${formatLocalDateTime(record.emergencyMeasureAt)}`}>
            {record.emergencyMeasureBy}・{formatLocalDateTime(record.emergencyMeasureAt).slice(5, 16)}
          </span>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  )
}

/** 點檢儀表板：拍照點檢的良率統計與紀錄（含照片）。AR 掃碼紀錄不在此顯示。 */
export default function ArDashboardPage() {
  const [stats, setStats] = useState<PhotoInspectionStat[]>([])
  const [rows, setRows] = useState<PhotoInspection[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<PhotoInspection | null>(null)
  // 「重新整理」時一併更新上方的趨勢與分布
  const [reloadKey, setReloadKey] = useState(0)
  const { isSuper } = useAuth()
  const { blank, base, off } = useBlank()
  const [importing, setImporting] = useState(false)

  const [equipmentCode, setEquipmentCode] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  // 點檢結果篩選（v2.17）：全部／正常／異常
  // 從模塊頁「點檢異常」點進來時先篩出異常（v2.41）
  const [params] = useSearchParams()
  const [status, setStatus] = useState<'' | 'ok' | 'warn'>(params.get('status') === 'warn' ? 'warn' : '')
  // 星期日休息：預設不算（趨勢圖與站別卡片共用）
  const [excludeOffDays, setExcludeOffDays] = useState(true)

  const latest = useRef(0)
  const load = useCallback(async () => {
    const id = ++latest.current
    setLoading(true)
    setError(null)
    try {
      const [s, r] = await Promise.all([
        api.photoInspectionStats(excludeOffDays),
        api.photoInspections({
          equipmentCode: equipmentCode || undefined,
          // 輸入框是本地時間，轉成帶時區的 ISO，後端才能正確和 UTC 比較
          start: localInputToIso(start),
          end: localInputToIso(end),
          status: status || undefined,
        }),
      ])
      if (id !== latest.current) return
      setStats(s)
      setRows(r.items)
    } catch (err) {
      if (id === latest.current) setError(err instanceof Error ? err.message : '載入失敗')
    } finally {
      if (id === latest.current) setLoading(false)
    }
  }, [equipmentCode, start, end, status, excludeOffDays])

  useEffect(() => {
    void load()
  }, [load])

  // 點檢紀錄是稽核證據，看板只讀：不提供刪除（使用者 2026-10-20 決定）

  const actions = (
    <>
      {isSuper && (
        <button
          onClick={() => setImporting(true)}
          title="重新部署後補回站別卡片的正常／異常次數與趨勢圖的異常（不會出現在點檢紀錄）"
          {...off}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          匯入歷史點檢數量
        </button>
      )}
      <Link
        to={`${base}/ar/photo`}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700"
      >
        拍照管理
      </Link>
      {blank ? (
        <button {...off} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
          匯出紀錄（含照片）
        </button>
      ) : (
      <a
        href={api.photoInspectionExportUrl({
          equipmentCode: equipmentCode || undefined,
          start: localInputToIso(start),
          end: localInputToIso(end),
          status: status || undefined,
          baseUrl: window.location.origin,
        })}
        title="依目前的站別、時間與點檢結果篩選匯出 Excel：時間、班別、點檢結果與照片縮圖"
        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
      >
        匯出紀錄（含照片）
      </a>
      )}
      <button
        onClick={() => {
          setReloadKey((k) => k + 1)
          void load()
        }}
        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
      >
        重新整理
      </button>
    </>
  )

  const filtered = Boolean(equipmentCode || start || end || status)

  return (
    <AppShell title="高風險點檢看板" actions={actions}>
      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {error && (
          <LoadError
            message={error}
            onRetry={() => {
              setReloadKey((k) => k + 1)
              void load()
            }}
          />
        )}

        <CheckTrendPanel reloadKey={reloadKey} excludeOffDays={excludeOffDays} onExcludeOffDaysChange={setExcludeOffDays} />

        {/* 失敗時不顯示良率與紀錄：舊資料或「尚無點檢紀錄」都會誤導 */}
        <section className={error ? 'hidden' : ''}>
          <h2 className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-400">站別良率總覽</h2>
          {loading && stats.length === 0 ? (
            <p className="text-sm text-slate-500">載入中…</p>
          ) : stats.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center">
              <p className="text-sm text-slate-500">{blank ? NO_DATA : '尚無點檢紀錄'}</p>
              <p className={blank ? 'hidden' : 'mt-1 text-xs text-slate-400'}>
                到<Link to={`${base}/ar/photo`} className="mx-1 underline">拍照管理</Link>上傳照片即可記錄點檢
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {stats.map((s) => (
                <div key={s.equipmentCode} className={`rounded-lg border p-4 ${rateTone(s.okRate)}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="truncate text-sm font-semibold text-slate-800">{s.station}</h3>
                    <span className="shrink-0 font-mono text-xs text-slate-400">{s.equipmentCode}</span>
                  </div>
                  <div className={`mt-2 text-3xl font-bold tabular-nums ${rateText(s.okRate)}`}>
                    {(s.okRate * 100).toFixed(1)}%
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-700">正常 {s.okCount}</span>
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700">異常 {s.warnCount}</span>
                    <span className="text-slate-500">共 {s.total} 次</span>
                    {s.importedCount > 0 && <span className="text-slate-400">（含匯入 {s.importedCount} 次）</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-base font-semibold text-slate-800">點檢紀錄</h2>

          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">站別</span>
              <select
                value={equipmentCode}
                onChange={(e) => setEquipmentCode(e.target.value)}
                className="min-w-[180px] rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">全部站別</option>
                {stats.map((s) => (
                  <option key={s.equipmentCode} value={s.equipmentCode}>
                    {s.station}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">點檢結果</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as '' | 'ok' | 'warn')}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">全部</option>
                <option value="ok">正常</option>
                <option value="warn">異常</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">開始時間</span>
              <input
                type="datetime-local"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">結束時間</span>
              <input
                type="datetime-local"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            {filtered && (
              <button
                onClick={() => {
                  setEquipmentCode('')
                  setStart('')
                  setEnd('')
                  setStatus('')
                }}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
              >
                清除篩選
              </button>
            )}
          </div>

          {error ? null : loading && rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">載入中…</p>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">{blank ? NO_DATA : filtered ? '沒有符合條件的紀錄' : '尚無點檢紀錄'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
                    <th className="py-2 pr-2 font-medium">站別</th>
                    <th className="py-2 pr-2 font-medium">狀態</th>
                    <th className="py-2 pr-2 font-medium">點檢時間</th>
                    <th className="py-2 pr-2 font-medium">照片</th>
                    <th className="py-2 pr-2 font-medium">異常說明</th>
                    <th className="py-2 pr-2 font-medium">緊急措施</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 align-middle">
                      <td className="py-2 pr-2">
                        <span className="text-slate-800">{r.station}</span>
                        <span className="ml-1.5 font-mono text-xs text-slate-400">{r.equipmentCode}</span>
                        <span className="block text-xs text-slate-500">
                          {r.kpovNo ? `${r.kpovNo} · ` : ''}
                          {r.checkContent}
                          {r.productModel && ` · 機種 ${r.productModel}`}
                        </span>
                        {r.kpivControlLevel && <KpivLevelBadge value={r.kpivControlLevel} />}
                      </td>
                      <td className="py-2 pr-2">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="whitespace-nowrap py-2 pr-2 tabular-nums text-slate-500">
                        {formatLocalDateTime(r.inspectedAt)}
                      </td>
                      <td className="py-2 pr-2">
                        <PhotoThumbnail url={r.photoUrl} alt="點檢照片縮圖" onOpen={() => setViewing(r)} />
                      </td>
                      <td className="max-w-[14rem] py-2 pr-2 text-xs">
                        {r.note ? <span className="whitespace-pre-line text-amber-800">{r.note}</span> : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="py-2 pr-2">
                        <EmergencyMeasureCell
                          record={r}
                          onSaved={(saved) => setRows((prev) => prev.map((x) => (x.id === saved.id ? saved : x)))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {viewing && <InspectionViewer record={viewing} onClose={() => setViewing(null)} />}
      {importing && (
        <CountImportDialog
          onClose={() => {
            setImporting(false)
            setReloadKey((k) => k + 1) // 趨勢圖也算入匯入的數量
            void load()
          }}
        />
      )}
    </AppShell>
  )
}
