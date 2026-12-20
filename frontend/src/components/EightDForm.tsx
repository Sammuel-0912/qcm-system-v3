import { useMemo, useState } from 'react'

import { api, EightDFormError, type EightD, type EightDForm as Form, type EightDKind, type EightDSide } from '../api/client'
import { LevelChip } from './LevelChip'

type Kind = 'text' | 'long' | 'score' | 'date' | 'choice'
type Field = { name: string; label: string; kind?: Kind; options?: string[] }
type Section = { title: string; fields: Field[]; level?: 'before' | 'after' }

const YES_NO = ['有', '無']
const VERDICT = ['OK', 'NG']

function side(s: 'before' | 'after'): Field[] {
  const kpov = s === 'before' ? 'product_kpov' : 'product_kpov_after'
  return [
    { name: `big_y_item_${s}`, label: 'Y-CC/SC 檢測項目' },
    { name: `big_y_method_${s}`, label: 'Y 偵測方式' },
    { name: `big_y_score_${s}`, label: 'Y 偵測度', kind: 'score' },
    { name: kpov, label: 'y 產品 KPOV' },
    { name: `small_y_method_${s}`, label: 'y 偵測方式' },
    { name: `small_y_score_${s}`, label: 'y 偵測度', kind: 'score' },
    { name: `kpiv_factor_${s}`, label: 'KPIV(x) 因子' },
    { name: `kpiv_foolproof_${s}`, label: '防呆防錯（有無）', kind: 'choice', options: YES_NO },
    { name: `kpiv_foolproof_desc_${s}`, label: '防呆防錯（簡述作業方式）', kind: 'long' },
    { name: `kpiv_monitor_${s}`, label: '監控方式' },
    { name: `kpiv_monitor_desc_${s}`, label: '監控方式（簡述作業方式）', kind: 'long' },
    { name: `kpiv_level_${s}`, label: 'x 管控等級' },
  ]
}

/** 和 Excel 表頭同樣的四段（修護報表 T～BI、客訴報表 I～AX） */
export const SECTIONS: Section[] = [
  {
    title: '現狀盤查（品質管控力）',
    level: 'before',
    fields: [{ name: 'process_unit', label: '製程單元' }, ...side('before')],
  },
  {
    title: '原因',
    fields: [
      { name: 'cause_occur', label: '發生原因', kind: 'long' },
      { name: 'cause_escape', label: '流出原因', kind: 'long' },
    ],
  },
  {
    title: '改善對策',
    fields: [
      { name: 'mgmt_verdict', label: '管理解・判定', kind: 'choice', options: VERDICT },
      { name: 'mgmt_measure', label: '管理解・管理對策（流程卡控）', kind: 'long' },
      { name: 'tech_ccsc_interception', label: '技術解・CC/SC 設備攔截' },
      { name: 'tech_kpov_design_elimination', label: '技術解・KPOV 設計消除' },
      { name: 'tech_kpov_interception', label: '技術解・KPOV 設備攔截' },
      { name: 'tech_kpiv_foolproof', label: '技術解・KPIV 防呆防錯' },
      { name: 'tech_kpiv_smart', label: '技術解・KPIV 智能監控' },
      { name: 'countermeasure', label: '對策內容', kind: 'long' },
      { name: 'owner', label: '責任人' },
      { name: 'planned_text', label: '預計完成時間', kind: 'date' },
      { name: 'done_text', label: '實際完成時間', kind: 'date' },
      { name: 'effectiveness', label: '對策項目有效性判定', kind: 'choice', options: VERDICT },
    ],
  },
  {
    title: '改善後盤查',
    level: 'after',
    fields: [...side('after'), { name: 'verdict', label: '改善判定', kind: 'choice', options: VERDICT }],
  },
]

/** 欄位名 → 中文名稱（修改紀錄用） */
export const FIELD_LABELS: Record<string, string> = Object.fromEntries([
  ...SECTIONS.flatMap((s) =>
    s.fields.map((f) => [f.name, s.level === 'after' && !f.label.startsWith('改善') ? `改善後 ${f.label}` : f.label]),
  ),
  ['level_before', '品質管控力（現狀）'],
  ['level_after', '品質管控力（改善後）'],
])

function sideForm(s: EightDSide, suffix: 'before' | 'after'): Form {
  return {
    [`big_y_item_${suffix}`]: s.bigY.item ?? '',
    [`big_y_method_${suffix}`]: s.bigY.method ?? '',
    [`big_y_score_${suffix}`]: s.bigY.score?.toString() ?? '',
    [suffix === 'before' ? 'product_kpov' : 'product_kpov_after']: s.smallY.kpov ?? '',
    [`small_y_method_${suffix}`]: s.smallY.method ?? '',
    [`small_y_score_${suffix}`]: s.smallY.score?.toString() ?? '',
    [`kpiv_factor_${suffix}`]: s.kpiv.factor ?? '',
    [`kpiv_foolproof_${suffix}`]: s.kpiv.foolproof ?? '',
    [`kpiv_foolproof_desc_${suffix}`]: s.kpiv.foolproofDesc ?? '',
    [`kpiv_monitor_${suffix}`]: s.kpiv.monitor ?? '',
    [`kpiv_monitor_desc_${suffix}`]: s.kpiv.monitorDesc ?? '',
    [`kpiv_level_${suffix}`]: s.kpiv.level ?? '',
  }
}

/** 明細的 8D → 表單；沒有 8D 時是一張空白表單 */
export function toForm(d: EightD | null): Form {
  const empty: Form = Object.fromEntries(SECTIONS.flatMap((s) => s.fields.map((f) => [f.name, ''])))
  if (!d) return empty
  const m = d.measures
  return {
    ...empty,
    process_unit: d.processUnit ?? '',
    ...sideForm(d.before, 'before'),
    cause_occur: d.causes.occur ?? '',
    cause_escape: d.causes.escape ?? '',
    mgmt_verdict: m.mgmtVerdict ?? '',
    mgmt_measure: m.mgmt ?? '',
    tech_ccsc_interception: m.tech.ccscInterception ?? '',
    tech_kpov_design_elimination: m.tech.kpovDesignElimination ?? '',
    tech_kpov_interception: m.tech.kpovInterception ?? '',
    tech_kpiv_foolproof: m.tech.kpivFoolproof ?? '',
    tech_kpiv_smart: m.tech.kpivSmart ?? '',
    countermeasure: m.content ?? '',
    owner: m.owner ?? '',
    planned_text: m.plannedText ?? '',
    done_text: m.doneText ?? '',
    effectiveness: m.effectiveness ?? '',
    ...sideForm(d.after, 'after'),
    verdict: d.verdict ?? '',
  }
}

/** 同後端 compute_level：偵測度 ≤5 為「高」；小y高＋大Y高＝L0、小y高＋大Y低＝L1、小y低＋大Y高＝L2、都低＝L3 */
export function computeLevel(smallY: string, bigY: string): number | null {
  if (!smallY || !bigY) return null
  const yHigh = Number(smallY) <= 5
  const bigHigh = Number(bigY) <= 5
  if (yHigh && bigHigh) return 0
  if (yHigh) return 1
  if (bigHigh) return 2
  return 3
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const INPUT =
  'w-full rounded-md border px-2 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0086DB]/30'

function Input({
  field,
  value,
  changed,
  error,
  onChange,
}: {
  field: Field
  value: string
  changed: boolean
  error?: string
  onChange: (v: string) => void
}) {
  const tone = error ? 'border-red-400 bg-red-50' : changed ? 'border-amber-300 bg-amber-50' : 'border-slate-300 bg-white'
  const cls = `${INPUT} ${tone}`
  const id = `eightd-${field.name}`
  let control: React.ReactNode
  if (field.kind === 'score') {
    const known = value === '' || /^(10|[1-9])$/.test(value)
    control = (
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="">—</option>
        {!known && <option value={value}>{value}</option>}
        {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    )
  } else if (field.kind === 'date' && (value === '' || ISO_DAY.test(value))) {
    control = <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
  } else if (field.kind === 'long') {
    control = <textarea id={id} rows={2} value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
  } else {
    control = (
      <>
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          list={field.options ? `${id}-list` : undefined}
          className={cls}
        />
        {field.options && (
          <datalist id={`${id}-list`}>
            {field.options.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        )}
      </>
    )
  }
  return (
    <div className={`min-w-0 ${field.kind === 'long' ? 'sm:col-span-2' : ''}`}>
      <label htmlFor={id} className="mb-0.5 block text-xs text-slate-500">
        {field.label}
      </label>
      {control}
      {field.kind === 'date' && value !== '' && !ISO_DAY.test(value) && !error && (
        <p className="mt-0.5 text-[11px] text-slate-400">多項對策可寫多個日期，例：1.2026/11/3 2.2026/7/30</p>
      )}
      {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
    </div>
  )
}

/**
 * 8D 編輯表單（v2.37）：四段和 Excel 表頭相同。偵測度用 1～10 下拉選單，品質管控力依分數即時算出、不能手填。
 * 只把有改的欄位標黃；沒有改動時「儲存」不能按。
 */
export function EightDEditor({
  kind,
  recordId,
  data,
  onCancel,
  onSaved,
}: {
  kind: EightDKind
  recordId: number
  data: EightD | null
  onCancel: () => void
  onSaved: () => void
}) {
  const initial = useMemo(() => toForm(data), [data])
  const [form, setForm] = useState<Form>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const dirty = Object.keys(form).some((k) => form[k] !== initial[k])

  const level = (s: 'before' | 'after') => {
    const small = `small_y_score_${s}`
    const big = `big_y_score_${s}`
    if (form[small] === initial[small] && form[big] === initial[big]) return data?.[s].level ?? null
    return computeLevel(form[small], form[big])
  }

  const save = async () => {
    setSaving(true)
    setMessage(null)
    try {
      await api.saveEightD(kind, recordId, form)
      onSaved()
    } catch (err) {
      if (err instanceof EightDFormError) {
        setErrors(err.errors)
        setMessage('有欄位需要修正，請看標紅的欄位')
      } else {
        setMessage(err instanceof Error ? err.message : '儲存失敗')
      }
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <p className="rounded-md border border-[#0086DB]/30 bg-[#0086DB]/5 px-3 py-2 text-xs text-slate-600">
        {data ? '編輯 8D' : '新增 8D'}：存檔後以系統上的內容為準，重新匯入 Excel 不會蓋掉，之後也可以還原成 Excel 的值。
        品質管控力依偵測度自動算（≤5 為高）。
      </p>
      {SECTIONS.map((section) => (
        <section key={section.title} className="rounded-md border border-slate-200 bg-white p-3">
          <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#1F5C7A]">
            {section.title}
            {section.level && (
              <span className="flex items-center gap-1 font-normal text-slate-500">
                品質管控力 <LevelChip level={level(section.level)} />
                <span className="text-[11px] text-slate-400">（自動算）</span>
              </span>
            )}
          </h4>
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
            {section.fields.map((field) => (
              <Input
                key={field.name}
                field={field}
                value={form[field.name]}
                changed={form[field.name] !== initial[field.name]}
                error={errors[field.name]}
                onChange={(v) => {
                  setForm((f) => ({ ...f, [field.name]: v }))
                  setErrors(({ [field.name]: _, ...rest }) => rest)
                }}
              />
            ))}
          </div>
        </section>
      ))}
      <div className="sticky -bottom-5 -mx-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 pb-5 pt-3">
        {message && <p className="mr-auto text-sm text-red-600">{message}</p>}
        <button
          onClick={onCancel}
          disabled={saving}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
        >
          取消
        </button>
        <button
          onClick={() => void save()}
          disabled={!dirty || saving}
          className="rounded-md bg-[#0086DB] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#0072BB] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? '儲存中…' : '儲存'}
        </button>
      </div>
    </div>
  )
}
