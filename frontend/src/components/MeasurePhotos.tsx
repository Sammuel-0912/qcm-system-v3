import { useRef, useState } from 'react'

import { MEASURE_PHOTO_MAX } from '../api/client'
import { shrinkImage } from '../utils/image'
import { PhotoThumbnail, PhotoViewer } from './Photo'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 10 * 1024 * 1024

export type PhotoTile = { key: string | number; url: string; note?: string }

/**
 * 對策照片：縮圖＋「＋」格（v2.42）。不傳 onAdd 就只能看。
 * 選到的檔案先檢查格式、縮小，再交給呼叫端（新增時先暫存、編輯時直接上傳）。
 */
export function MeasurePhotos({
  label,
  photos,
  busy = false,
  onAdd,
  onRemove,
}: {
  label: string
  photos: PhotoTile[]
  busy?: boolean
  onAdd?: (files: File[]) => void | Promise<void>
  onRemove?: (key: PhotoTile['key']) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<PhotoTile | null>(null)
  const room = MEASURE_PHOTO_MAX - photos.length

  const pick = async (picked: File[]) => {
    const problems: string[] = []
    let files = picked.filter((f) => TYPES.includes(f.type))
    if (files.length < picked.length) problems.push('只能上傳 jpg、png 或 webp 圖片')
    if (files.length > room) {
      problems.push(`最多 ${MEASURE_PHOTO_MAX} 張，多的沒有加入`)
      files = files.slice(0, room)
    }
    setPreparing(true)
    const small = await Promise.all(files.map(shrinkImage))
    setPreparing(false)
    const ready = small.filter((f) => f.size <= MAX_BYTES)
    if (ready.length < small.length) problems.push('照片超過 10 MB')
    setError(problems.join('；') || null)
    if (ready.length) await onAdd?.(ready)
  }

  return (
    <div>
      <div className="flex flex-wrap items-start gap-3">
        {photos.map((p, i) => (
          <div key={p.key} className="relative">
            <PhotoThumbnail url={p.url} alt={`${label}照片 ${i + 1}`} size="h-20 w-20" onOpen={() => setViewing(p)} />
            {onRemove && (
              <button
                type="button"
                onClick={() => {
                  setError(null)
                  onRemove(p.key)
                }}
                disabled={busy}
                aria-label={`刪除${label}照片 ${i + 1}`}
                className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 bg-white text-xs text-slate-600 shadow-sm hover:bg-red-600 hover:text-white disabled:opacity-50"
              >
                ✕
              </button>
            )}
          </div>
        ))}
        {onAdd && room > 0 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy || preparing}
            aria-label={`加入${label}照片`}
            className="flex h-20 w-20 flex-col items-center justify-center rounded border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-[#0086DB] hover:text-[#0086DB] disabled:opacity-50"
          >
            <span className="text-2xl leading-none">＋</span>
            <span className="mt-1 text-xs">{busy || preparing ? '處理中…' : '加照片'}</span>
          </button>
        )}
      </div>
      {onAdd && (
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={TYPES.join(',')}
          aria-label={`選擇${label}照片`}
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = '' // 同一個檔案可以再選一次
            if (files.length) void pick(files)
          }}
        />
      )}
      {error && (
        <p className="mt-1 text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
      {viewing && (
        <PhotoViewer url={viewing.url} alt={`${label}照片`} label={`${label}照片`} onClose={() => setViewing(null)}>
          <p className="font-semibold text-slate-800">{label}照片</p>
          {viewing.note && <p className="text-xs text-slate-500">{viewing.note}</p>}
        </PhotoViewer>
      )}
    </div>
  )
}
