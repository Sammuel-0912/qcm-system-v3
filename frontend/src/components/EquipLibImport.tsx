import { useRef, useState } from 'react'

import { api, type EquipLibVersion } from '../api/client'
import { useBlank } from '../blank'
import { formatLocalDateTime } from '../utils/datetime'

type Props = {
  kind: 'kpiv' | 'qc'
  /** 檔案說明，例：KPIV參數管理分級盤查 */
  fileLabel: string
  plant: string
  canImport: boolean
  version: EquipLibVersion | null
  history: EquipLibVersion[]
  onImported: () => void
}

/** 設備參數等級庫的資料來源：目前版本、匯入警告、上傳新檔（整份取代）與版本紀錄（v2.36，spec §41） */
export function EquipLibImport({ kind, fileLabel, plant, canImport, version, history, onImported }: Props) {
  const { off } = useBlank()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [showHistory, setShowHistory] = useState(false)

  async function upload(file: File) {
    setBusy(true)
    setError('')
    setDone('')
    try {
      const res = await api.importEquipLib(kind, file)
      setDone(`已匯入「${res.version.filename}」（工作表「${res.sheet}」，${res.version.rowCount} 列），舊資料已被取代。`)
      onImported()
    } catch (err) {
      setError(err instanceof Error ? err.message : '匯入失敗')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="font-semibold text-slate-800">資料來源</h2>
        {version ? (
          <span className="text-slate-600">
            {plant}・{version.filename}・{version.rowCount} 列・{formatLocalDateTime(version.importedAt)}
            {version.importedBy ? `・${version.importedBy}` : ''}
          </span>
        ) : (
          <span className="text-slate-500">{plant} 還沒有匯入{fileLabel}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              className="min-h-9 rounded-md px-2 text-sky-700 hover:bg-sky-50"
            >
              版本紀錄（{history.length}）
            </button>
          )}
          {canImport && (
            <>
              <input
                ref={inputRef}
                type="file"
                accept=".xlsx,.xlsm"
                className="hidden"
                aria-label={`選擇${fileLabel}檔案`}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void upload(file)
                }}
              />
              <button
                type="button"
                disabled={busy}
                {...off}
                onClick={() => inputRef.current?.click()}
                className="min-h-9 rounded-md bg-sky-600 px-3 font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {busy ? '匯入中…' : version ? '上傳新檔（取代）' : `匯入${fileLabel}`}
              </button>
            </>
          )}
        </div>
      </div>
      {!canImport && !version && (
        <p className="mt-2 text-slate-500">請聯絡最高權限管理者或 {plant} 的廠管理者匯入。</p>
      )}
      {done && <p className="mt-2 text-emerald-700" role="status">{done}</p>}
      {error && (
        <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700" role="alert">
          {error}
        </p>
      )}
      {version && version.warnings.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 rounded-md bg-amber-50 px-6 py-2 text-amber-800">
          {version.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {showHistory && (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-slate-500">
            <tr>
              <th className="py-1 pr-3 font-normal">檔名</th>
              <th className="py-1 pr-3 font-normal">列數</th>
              <th className="py-1 pr-3 font-normal">匯入時間</th>
              <th className="py-1 pr-3 font-normal">匯入者</th>
              <th className="py-1 font-normal">狀態</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id} className="border-t border-slate-100">
                <td className="py-1 pr-3">{h.filename}</td>
                <td className="py-1 pr-3 tabular-nums">{h.rowCount}</td>
                <td className="py-1 pr-3">{formatLocalDateTime(h.importedAt)}</td>
                <td className="py-1 pr-3">{h.importedBy ?? '—'}</td>
                <td className="py-1">{h.isActive ? <span className="text-emerald-700">使用中</span> : '已取代'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

/** 篩選下拉：選項附筆數，空值＝全部 */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: { value: string; label: string; count?: number }[]
  onChange: (value: string) => void
}) {
  return (
    <label className="flex min-w-36 flex-col gap-1 text-xs text-slate-500">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-800"
      >
        <option value="">全部</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
            {o.count !== undefined ? `（${o.count}）` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/** 前端分頁：每頁 size 筆 */
export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size))
  if (pages <= 1) return null
  return (
    <div className="flex items-center justify-end gap-2 text-sm text-slate-600">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
        className="min-h-9 rounded-md border border-slate-300 px-3 disabled:opacity-40"
      >
        上一頁
      </button>
      <span className="tabular-nums">
        {page} / {pages}
      </span>
      <button
        type="button"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
        className="min-h-9 rounded-md border border-slate-300 px-3 disabled:opacity-40"
      >
        下一頁
      </button>
    </div>
  )
}
