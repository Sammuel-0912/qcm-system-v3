import { useEffect, useState, type ReactNode } from 'react'

/** 縮圖；照片檔遺失（例如 volume 未保留）時顯示文字，而不是破圖 */
export function PhotoThumbnail({
  url,
  alt,
  onOpen,
  size = 'h-12 w-12',
}: {
  url: string
  alt: string
  onOpen: () => void
  size?: string
}) {
  const [broken, setBroken] = useState(false)
  if (broken) return <span className="text-xs text-slate-400">照片遺失</span>
  return (
    <button
      type="button"
      onClick={onOpen}
      title="點擊放大照片"
      className={`block ${size} shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100 transition hover:ring-2 hover:ring-[#0086DB]`}
    >
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={() => setBroken(true)}
        className="h-full w-full object-cover"
      />
    </button>
  )
}

type ViewerProps = {
  url: string
  alt: string
  /** 視窗名稱（輔助工具用） */
  label: string
  /** 照片上方的說明 */
  children: ReactNode
  onClose: () => void
}

/** 照片大圖：點背景、✕ 或按 Esc 關閉 */
export function PhotoViewer({ url, alt, label, children, onClose }: ViewerProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-photo-viewer
    >
      <div
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0 text-sm">{children}</div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉"
            className="shrink-0 rounded px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-slate-900">
          <img src={url} alt={alt} className="mx-auto max-h-[75vh] object-contain" />
        </div>
        <div className="border-t border-slate-200 px-4 py-2 text-right">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-sky-700 underline underline-offset-2"
          >
            在新分頁開啟原圖
          </a>
        </div>
      </div>
    </div>
  )
}
