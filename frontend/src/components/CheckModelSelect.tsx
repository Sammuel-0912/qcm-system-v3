import { useState } from 'react'

const KEY = 'qcm.checkModel'
/** 這條線的機種同時生產，一次點檢完（同後端 ALL_MODELS） */
export const ALL_MODELS = '全部'

/** 記住的選擇在這條線還能不能用；不能用就當作還沒選 */
export function usableModel(models: string[], saved: string) {
  return models.includes(saved) || (saved === ALL_MODELS && models.length > 1) ? saved : ''
}

/** 拍照點檢目前選的機種；同一個瀏覽器分頁內，拍照頁與總覽共用，關掉分頁要重選 */
export function useCheckModel(): [string, (model: string) => void] {
  const [model, setModel] = useState(() => sessionStorage.getItem(KEY) ?? '')
  return [
    model,
    (next) => {
      sessionStorage.setItem(KEY, next)
      setModel(next)
    },
  ]
}

/** 目前生產的機種；沒有分機種的線不顯示 */
export function CheckModelSelect({
  models,
  value,
  onChange,
  className = '',
}: {
  models: string[]
  value: string
  onChange: (model: string) => void
  className?: string
}) {
  if (models.length === 0) return null
  return (
    <select
      aria-label="拍照機種"
      value={usableModel(models, value)}
      onChange={(e) => onChange(e.target.value)}
      className={`rounded-md border border-slate-300 bg-white ${className}`}
    >
      <option value="">請選擇目前生產的機種</option>
      {models.map((m) => (
        <option key={m}>{m}</option>
      ))}
      {models.length > 1 && <option value={ALL_MODELS}>全部（{models.join('＋')}）</option>}
    </select>
  )
}
