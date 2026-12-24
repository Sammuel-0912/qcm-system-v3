import type { Due, DueKey, FilteredPaged, ListFilter } from '../api/client'
import { MultiSelect } from './MultiSelect'

export const EMPTY_FILTER: ListFilter = {
  occurredFrom: '',
  occurredTo: '',
  groups: [],
  stations: [],
  kpovs: [],
  improvedFrom: '',
  improvedTo: '',
  due: '',
}

// 圓餅的四塊：未到期用藍、逾期依天數由淺到深的紅
export const SLICES: { key: Exclude<DueKey, 'overdue' | 'overdue_open' | 'ontime'>; label: string; color: string }[] = [
  { key: 'planned', label: '預計完成（未到期）', color: '#38bdf8' },
  { key: 'lt7', label: '逾期 7 天內', color: '#fca5a5' },
  { key: 'd7_14', label: '逾期 7–14 天', color: '#f87171' },
  { key: 'gt14', label: '逾期 14 天以上', color: '#b91c1c' },
]

export const DUE_LABELS: Record<DueKey, string> = {
  planned: '預計完成（未到期）',
  ontime: '已完成（準時）',
  overdue: '全部逾期',
  overdue_open: '逾期且未完成',
  lt7: '逾期 7 天內',
  d7_14: '逾期 7–14 天',
  gt14: '逾期 14 天以上',
}

export function arc(cx: number, cy: number, r: number, start: number, end: number) {
  const point = (a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)]
  const [x1, y1] = point(start)
  const [x2, y2] = point(end)
  return `M ${x1} ${y1} A ${r} ${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${x2} ${y2}`
}

/** 清單篩選列（一列）：機種（客訴為客戶）、站別、KPOV、完成期限；v2.45 起畫面不放日期篩選，API 仍支援 */
export function ListFilterBar({
  value,
  onChange,
  options,
  groupLabel,
}: {
  value: ListFilter
  onChange: (next: ListFilter) => void
  options: FilteredPaged<unknown>['options'] | undefined
  groupLabel: string
}) {
  const set = (patch: Partial<ListFilter>) => onChange({ ...value, ...patch })
  const dirty = JSON.stringify(value) !== JSON.stringify(EMPTY_FILTER)
  return (
    <section className="grid items-end gap-4 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_4rem] [&_button[aria-expanded]]:w-full [&_button[aria-expanded]]:min-w-0">
      <div>
        <MultiSelect
          label={groupLabel}
          options={(options?.groups ?? []).map((g) => ({ value: g, label: g }))}
          selected={value.groups}
          onChange={(groups) => set({ groups })}
        />
      </div>
      <div>
        <MultiSelect
          label="站別"
          options={(options?.stations ?? []).map((s) => ({ value: s, label: s }))}
          selected={value.stations}
          onChange={(stations) => set({ stations })}
        />
      </div>
      <div>
        <MultiSelect
          label="KPOV"
          options={(options?.kpovs ?? []).map((k) => ({ value: k.value, label: k.label, hint: k.value }))}
          selected={value.kpovs}
          onChange={(kpovs) => set({ kpovs })}
        />
      </div>
      <label>
        <span className="mb-1 block text-xs font-medium text-slate-500">完成期限</span>
        <select
          value={value.due}
          onChange={(e) => set({ due: e.target.value as DueKey | '' })}
          className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm"
        >
          <option value="">全部</option>
          {(Object.keys(DUE_LABELS) as DueKey[]).map((k) => (
            <option key={k} value={k}>
              {DUE_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      {dirty && (
        <button type="button" onClick={() => onChange(EMPTY_FILTER)} className="whitespace-nowrap px-1 py-1.5 text-left text-sm text-[#0086DB] hover:underline">
          清除篩選
        </button>
      )}
    </section>
  )
}

/**
 * 完成期限標記：逾期為紅色「逾期 N 天」；準時完成為綠色「已完成」；下方註明 8D 預計／實際完成。
 * 未到期（預計完成）不另加標記。
 */
export function DueBadge({ due }: { due: Due | null | undefined }) {
  if (!due) return null
  if (due.status === 'ontime') {
    return (
      <span className="mt-0.5 block" title={`8D 預計完成 ${due.plannedAt}・實際完成 ${due.doneAt}`}>
        <span className="block w-fit rounded bg-emerald-600 px-1 text-[10px] font-medium text-white">已完成</span>
        <span className="block text-[10px] text-emerald-700">實際 {due.doneAt}</span>
      </span>
    )
  }
  if (due.status !== 'overdue') return null
  return (
    <span className="mt-0.5 block" title={`8D 預計完成 ${due.plannedAt}・實際完成 ${due.doneAt ?? '未完成'}`}>
      <span className="block w-fit rounded bg-red-600 px-1 text-[10px] font-medium text-white">逾期 {due.overdueDays} 天</span>
      <span className="block text-[10px] text-red-600">
        預計 {due.plannedAt}
        {due.doneAt ? `・實際 ${due.doneAt}` : '・未完成'}
      </span>
    </span>
  )
}
