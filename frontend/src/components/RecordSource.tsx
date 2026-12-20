import type { ListFilter, RecordSource } from '../api/client'

/** 列上的「系統新增」「待決定」標籤（v2.38） */
export function OriginTags({ origin, pending }: { origin?: 'system' | 'excel'; pending?: boolean }) {
  if (origin !== 'system') return null
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      <span className="rounded bg-[#0086DB]/10 px-1 text-[10px] font-semibold text-[#0086DB]">系統新增</span>
      {pending && <span className="rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">待決定</span>}
    </span>
  )
}

/**
 * 清單上方：與 Excel 重複待決定的提示（點了只看待決定），以及「只看系統新增」切換。
 * 沒有系統新增的紀錄時不顯示。
 */
export function SourceBanner({
  counts,
  filter,
  onChange,
}: {
  counts: { system: number; pending: number } | undefined
  filter: ListFilter
  onChange: (next: ListFilter) => void
}) {
  if (!counts || (counts.system === 0 && !filter.source)) return null
  const source = filter.source ?? ''
  const pick = (value: RecordSource) => onChange({ ...filter, source: source === value ? '' : value })
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {counts.pending > 0 && (
        <button
          type="button"
          onClick={() => pick('pending')}
          aria-pressed={source === 'pending'}
          className={`rounded-md border px-3 py-1.5 text-left ${
            source === 'pending'
              ? 'border-amber-500 bg-amber-100 text-amber-900'
              : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
          }`}
        >
          ⚠ {counts.pending} 筆系統新增的紀錄與 Excel 重複，待決定
          <span className="ml-1 text-xs underline">{source === 'pending' ? '顯示全部' : '只看這些'}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => pick('system')}
        aria-pressed={source === 'system'}
        className={`rounded-md border px-3 py-1.5 ${
          source === 'system'
            ? 'border-[#0086DB] bg-[#0086DB]/10 text-[#0086DB]'
            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
        }`}
      >
        只看系統新增（{counts.system}）
      </button>
    </div>
  )
}
