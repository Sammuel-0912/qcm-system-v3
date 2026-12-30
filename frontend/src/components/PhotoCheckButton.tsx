import { useRef, useState } from 'react'

import { api, type CheckMonitorRow } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { shrinkImage } from '../utils/image'

type Props = {
  item: Pick<CheckMonitorRow, 'equipmentCode' | 'kpovNo' | 'checkContent'>
  onUploaded: () => void
  /** 目前生產的機種，一起記到紀錄 */
  model?: string
  /** 還不能拍的原因（例：還沒選機種）；有值就停用按鈕 */
  blocked?: string
  /** compact：表格內的小按鈕；預設為手機頁的大按鈕＋異常勾選 */
  compact?: boolean
}

/** 拍照點檢：選／拍一張照片，上傳成功即記一次點檢（預設正常，可回報異常） */
export function PhotoCheckButton({ item, onUploaded, model, blocked, compact = false }: Props) {
  const { canWrite } = useAuth()
  const inputRef = useRef<HTMLInputElement>(null)
  const [abnormal, setAbnormal] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // 表格版沒有勾選框，按「異常」時才帶入異常狀態
  const pending = useRef<{ status: 'ok' | 'warn'; note?: string }>({ status: 'ok' })

  function pick(status: 'ok' | 'warn', withNote?: string) {
    pending.current = { status, note: withNote }
    inputRef.current?.click()
  }

  async function upload(file: File) {
    setBusy(true)
    setMessage(null)
    try {
      await api.checkInspect({
        item,
        file: await shrinkImage(file),
        status: pending.current.status,
        note: pending.current.note,
        model,
      })
      setMessage({ ok: true, text: pending.current.status === 'warn' ? '已上傳：異常' : '已上傳：正常' })
      setAbnormal(false)
      setNote('')
      onUploaded()
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : '上傳失敗，請再試一次' })
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  // 管理層只能看（v2.39）：不顯示拍照點檢
  if (!canWrite) return null

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      capture="environment"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0]
        if (file) void upload(file)
      }}
    />
  )

  if (compact) {
    return (
      <span className="inline-flex flex-col items-start gap-1">
        {input}
        <span className="inline-flex gap-2">
          <button
            type="button"
            disabled={busy || Boolean(blocked)}
            onClick={() => pick('ok')}
            className="h-9 rounded-md border border-slate-300 px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            title={blocked ?? '上傳照片，記為正常'}
          >
            {busy ? '上傳中…' : '📷 拍照'}
          </button>
          <button
            type="button"
            disabled={busy || Boolean(blocked)}
            onClick={() => {
              const text = window.prompt('異常說明（可留空）')
              if (text !== null) pick('warn', text)
            }}
            className="h-9 rounded-md border border-red-200 px-3 text-sm text-red-700 hover:bg-red-50 disabled:opacity-40"
            title={blocked ?? '上傳照片，記為異常'}
          >
            異常
          </button>
        </span>
        {message && (
          <span className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</span>
        )}
      </span>
    )
  }

  return (
    <div>
      {input}
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={abnormal}
          onChange={(e) => setAbnormal(e.target.checked)}
          className="h-4 w-4 accent-red-600"
        />
        回報異常
      </label>
      {abnormal && (
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="異常說明（可留空）"
          className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => pick(abnormal ? 'warn' : 'ok', abnormal ? note : undefined)}
        className={`mt-2 w-full rounded-md py-3 text-sm font-semibold text-white transition disabled:opacity-40 ${
          abnormal ? 'bg-red-600 hover:bg-red-700' : 'bg-slate-900 hover:bg-slate-700'
        }`}
      >
        {busy ? '上傳中…' : abnormal ? '📷 拍照上傳（異常）' : '📷 拍照上傳'}
      </button>
      {message && (
        <p className={`mt-2 text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>
      )}
    </div>
  )
}
