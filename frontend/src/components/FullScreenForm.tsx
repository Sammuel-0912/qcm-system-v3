import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** 欄位名稱：淺藍底，與 8D 表格的表頭同色 */
export const FIELD_LABEL = 'mb-1 block rounded bg-[#DCEFFB] px-2 py-1 text-sm font-medium text-slate-800'

/** 全螢幕表單裡的一段：深藍底粗體標題列＋內容 */
export function Card({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-lg border border-slate-300 bg-white">
      <h3 className="flex flex-wrap items-baseline gap-x-3 border-l-8 border-[#38BDF8] bg-[#0B4A78] px-4 py-2.5 text-xl font-extrabold tracking-wide text-white">
        {title}
        {note && <span className="text-sm font-normal tracking-normal text-sky-100">{note}</span>}
      </h3>
      {children}
    </section>
  )
}

/** 捲到第一個標紅的欄位（等錯誤畫出來之後） */
export function scrollToFirstError() {
  window.setTimeout(() => {
    document
      .querySelector('[data-record-form] [data-invalid="true"]')
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })
}

/**
 * 全螢幕表單外框（v2.42）：新增紀錄與編輯 8D 共用。
 * 掛在 body 上，從右側明細打開時也能蓋滿整個畫面；有未存的內容時，Esc、關閉、取消都先問。
 */
export function FullScreenForm({
  title,
  subtitle,
  dirty,
  saving,
  canSave,
  message,
  onClose,
  onSave,
  children,
}: {
  title: string
  subtitle: ReactNode
  dirty: boolean
  saving: boolean
  canSave: boolean
  /** 左下角的錯誤訊息 */
  message: ReactNode
  onClose: () => void
  onSave: () => void
  children: ReactNode
}) {
  const close = () => {
    if (saving) return
    if (!dirty || window.confirm('還沒儲存，確定要離開嗎？填寫的內容會清掉。')) onClose()
  }
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })

  useEffect(() => {
    // capture：先於底下明細側欄的 Esc，只關最上面這一層；正在看照片大圖、下拉清單打開時讓它們自己關
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[data-photo-viewer], [data-dropdown-open]')) return
      e.stopPropagation()
      latest.current()
    }
    window.addEventListener('keydown', onKey, true)
    // 底下的頁面不要跟著捲
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = before
    }
  }, [])

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-100" role="dialog" aria-modal="true" aria-label={title} data-record-form>
      <header className="flex items-center justify-between gap-3 bg-[#0086DB] px-4 py-3 text-white sm:px-6">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-bold">{title}</h2>
          <p className="text-sm text-sky-50">{subtitle}</p>
        </div>
        <button type="button" onClick={close} className="shrink-0 rounded-md px-3 py-1.5 text-sm font-medium ring-1 ring-white/60 hover:bg-white/15">
          ✕ 關閉
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1600px] space-y-4 p-3 sm:p-6">{children}</div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-300 bg-white px-4 py-3 sm:px-6">
        {message && (
          <div className="mr-auto text-sm text-red-600" role="alert">
            {message}
          </div>
        )}
        <button type="button" onClick={close} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">
          取消
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving || !canSave}
          className="rounded-md bg-[#0086DB] px-6 py-2 text-sm font-semibold text-white hover:bg-[#0072BB] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? '儲存中…' : '儲存'}
        </button>
      </footer>
    </div>,
    document.body,
  )
}
