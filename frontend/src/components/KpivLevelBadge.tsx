/** KPIV(x) 管控等級標籤：「A: 防呆防錯+智能」或設備參數的「4級:人工修改+紙本」→ 等級上色＋說明；A、1級為最佳（綠），其餘依序轉暖色 */
const TONES: Record<string, string> = {
  A: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  B: 'bg-sky-100 text-sky-800 ring-sky-200',
  C: 'bg-amber-100 text-amber-800 ring-amber-200',
  D: 'bg-orange-100 text-orange-800 ring-orange-200',
  E: 'bg-rose-100 text-rose-800 ring-rose-200',
  '1級': 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  '2級': 'bg-sky-100 text-sky-800 ring-sky-200',
  '3級': 'bg-amber-100 text-amber-800 ring-amber-200',
  '4級': 'bg-rose-100 text-rose-800 ring-rose-200',
  '5級': 'bg-rose-100 text-rose-800 ring-rose-200',
}

export function KpivLevelBadge({ value }: { value: string }) {
  const match = value.match(/^\s*([A-Z]|[1-5]級)\s*[:：]\s*(.*)$/)
  const grade = match?.[1] ?? null
  const desc = match ? match[2] : value
  return (
    <span
      title="KPIV(x) 管控等級"
      className={`mt-1 inline-flex w-fit items-center gap-1 rounded px-1.5 py-0.5 text-[13px] ring-1 ring-inset ${
        (grade && TONES[grade]) || 'bg-slate-100 text-slate-700 ring-slate-200'
      }`}
    >
      {grade && <span className="font-bold">{grade}</span>}
      <span>{desc}</span>
    </span>
  )
}

/** 點檢項目是哪一塊設定的（Level 3＋設備參數等級設定 → 點檢項目設定） */
export function CheckKindTag({ kind }: { kind: 'level3' | 'param' }) {
  return (
    <span
      className={`inline-flex rounded px-1.5 py-0.5 text-[13px] ring-1 ring-inset ${
        kind === 'level3' ? 'bg-sky-50 text-sky-800 ring-sky-200' : 'bg-slate-100 text-slate-700 ring-slate-300'
      }`}
    >
      {kind === 'level3' ? 'Level 3' : '設備參數'}
    </span>
  )
}
