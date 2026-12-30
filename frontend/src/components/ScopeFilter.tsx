import { useState } from 'react'
import type { DatasetInfo } from '../api/client'
import { PLANTS } from '../api/client'
import { useBlank } from '../blank'
import { ACTIVE_REGION, REGIONS } from '../regions'

/** 總覽的範圍：[] = Delta（全公司）、[廠區]、[廠區, 產品廠]、[廠區, 產品廠, 線別] */
export type ScopePath = string[]

const LABELS = ['廠區', '產品廠', '線別'] as const

/** 各線的機種：先手動列出；只有選單，還不會篩選數字 */
const LINE_MODELS: Record<string, string[]> = {
  'WJ1/DCS/PM1': ['3915102661', '3915102662'],
}

const parts = (d: DatasetInfo) => [d.plant, d.factory, d.line]

/** 範圍底下的線；沒有任何一條時代表網址裡的範圍無效（別廠、還沒匯入） */
export function linesIn(datasets: DatasetInfo[], path: ScopePath): DatasetInfo[] {
  return datasets.filter((d) => path.every((p, i) => parts(d)[i] === p))
}

export function scopeName(path: ScopePath): string {
  return path.length ? path.join('-') : 'Delta 全公司'
}

type Props = {
  datasets: DatasetInfo[]
  path: ScopePath
  /** 能不能看 Delta（全公司）：管理層與最高權限管理者 */
  canSeeAll: boolean
  onChange: (path: ScopePath) => void
}

/** 四層連動篩選（v2.40，spec §45）：Delta › 廠區 › 產品廠 › 線別；換上層時下層清空。 */
export function ScopeFilter({ datasets, path, canSeeAll, onChange }: Props) {
  const arrow = (
    <span className="hidden h-10 items-center text-slate-400 sm:flex" aria-hidden>
      ›
    </span>
  )
  // 記下是哪條線選的機種，換線就回到「全部」
  const line = path.join('/')
  const { blank } = useBlank()
  const models = (!blank && LINE_MODELS[line]) || []
  const [picked, setPicked] = useState({ line: '', model: '' })
  const model = picked.line === line ? picked.model : ''
  const live = new Set(datasets.map((d) => d.plant))

  const select = (i: number) => {
    const plantLocked = i === 0 && !canSeeAll // 只能看自己的廠
    const disabled = plantLocked || path.length < i
    const options =
      i === 0
        ? canSeeAll
          ? [...PLANTS]
          : path.slice(0, 1)
        : disabled
          ? []
          : [...new Set(linesIn(datasets, path.slice(0, i)).map((d) => parts(d)[i]))]
    const chosen = path[i] ?? ''
    return (
      <label className="min-w-0 flex-[1_1_44%] sm:flex-none">
        <span className="mb-1 block text-xs font-medium text-slate-500">{LABELS[i]}</span>
        <select
          value={chosen}
          disabled={disabled}
          onChange={(e) => onChange([...path.slice(0, i), ...(e.target.value ? [e.target.value] : [])])}
          className={`h-10 w-full rounded-md border bg-white px-3 text-sm disabled:bg-slate-100 disabled:text-slate-500 sm:w-32 ${
            chosen && !plantLocked ? 'border-[#0086DB] font-semibold text-slate-900 ring-1 ring-[#0086DB]' : 'border-slate-300 text-slate-700'
          }`}
        >
          {!plantLocked && <option value="">{i === 0 ? '全部廠區' : '全部'}</option>}
          {options.map((o) => {
            const off = i === 0 && !live.has(o)
            return (
              <option key={o} value={o} disabled={off}>
                {i === 1 ? `${path[0]}-${o}` : o}
                {off ? '（尚未導入）' : ''}
              </option>
            )
          })}
        </select>
      </label>
    )
  }

  return (
    <>
      {canSeeAll && (
        <>
          <div className="min-w-0 flex-[1_1_44%] sm:flex-none">
            <span className="mb-1 block text-xs font-medium text-slate-500">全公司</span>
            <button
              type="button"
              aria-pressed={path.length === 0}
              onClick={() => onChange([])}
              className={`h-10 w-full rounded-md border px-3 text-sm font-semibold sm:min-w-28 ${
                path.length === 0
                  ? 'border-[#0086DB] bg-[#0086DB] text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Delta
            </button>
          </div>
          {arrow}
          <label className="min-w-0 flex-[1_1_44%] sm:flex-none">
            <span className="mb-1 block text-xs font-medium text-slate-500">地區</span>
            <select
              value={ACTIVE_REGION}
              onChange={() => undefined}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 sm:w-32"
            >
              {REGIONS.map(({ name }) => (
                <option key={name} value={name} disabled={name !== ACTIVE_REGION}>
                  {name}
                  {name !== ACTIVE_REGION && '（尚未開放）'}
                </option>
              ))}
            </select>
          </label>
          {arrow}
        </>
      )}
      {select(0)}
      {arrow}
      {select(1)}
      {arrow}
      {select(2)}
      {arrow}
      <label className="min-w-0 flex-[1_1_44%] sm:flex-none">
        <span className="mb-1 block text-xs font-medium text-slate-500">機種</span>
        <select
          value={model}
          disabled={!models.length}
          onChange={(e) => setPicked({ line, model: e.target.value })}
          className={`h-10 w-full rounded-md border bg-white px-3 text-sm disabled:bg-slate-100 disabled:text-slate-500 sm:min-w-36 ${
            model ? 'border-[#0086DB] font-semibold text-slate-900 ring-1 ring-[#0086DB]' : 'border-slate-300 text-slate-700'
          }`}
        >
          <option value="">全部</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
