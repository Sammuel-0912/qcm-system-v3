import { useEffect, useMemo, useState } from 'react'

import { api, RecordFormError, type RecordFormOptions, type RecordKind } from '../api/client'
import { localInputToIso } from '../utils/datetime'
import { computeLevel } from './EightDForm'
import { LevelChip } from './LevelChip'

const INPUT =
  'w-full rounded-md border px-2 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0086DB]/30'

type Kpov = RecordFormOptions['kpovs'][number]
type Form = Record<string, string>
type FieldDef = { name: string; label: string; type?: 'text' | 'long' | 'date' | 'datetime'; required?: boolean; hint?: string }

const pad = (n: number) => String(n).padStart(2, '0')
function nowLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function today() {
  return nowLocal().slice(0, 10)
}

const REPAIR_BASIC: FieldDef[] = [
  { name: 'serialNo', label: '序號', required: true },
  { name: 'testedAt', label: '測試時間', type: 'datetime', required: true },
  { name: 'productModel', label: '機種' },
  { name: 'workOrder', label: '工單' },
  { name: 'line', label: '線別' },
  { name: 'team', label: '組別' },
  { name: 'productDefectDesc', label: '產品不良描述', type: 'long' },
  { name: 'defectDesc', label: '不良描述', type: 'long' },
  { name: 'defectCause', label: '不良原因' },
  { name: 'countermeasure', label: '處理對策' },
  { name: 'technician', label: '維修人員' },
  { name: 'remark', label: '備註' },
]
const COMPLAINT_BASIC: FieldDef[] = [
  { name: 'complainedAt', label: '客訴日期', type: 'date', required: true },
  { name: 'customer', label: '客戶', required: true },
  { name: 'reportNo', label: '8D 編號', hint: '和 Excel 認同一筆用；沒有可不填' },
  { name: 'serialNo', label: '產品序號', hint: '13 碼英數，例 IOV25C75081W0' },
  { name: 'category', label: '類別' },
  { name: 'item', label: '客訴項目' },
  { name: 'site', label: '廠區' },
  { name: 'plant', label: '產品廠' },
]
const MEASURES: FieldDef[] = [
  { name: 'emergencyMeasure', label: '緊急措施', type: 'long' },
  { name: 'emergencyMeasureAt', label: '緊急措施日期', type: 'date' },
  { name: 'improvement', label: '長期措施（改善措施）', type: 'long' },
  { name: 'improvementEffectiveAt', label: '改善生效日期', type: 'date' },
]
const METHODS = [
  { side: '失效後（不良發生時）', small: 'smallYMethodAfter', big: 'bigYMethodAfter' },
  { side: '改善後', small: 'smallYMethodImproved', big: 'bigYMethodImproved' },
] as const

function kpovLabel(k: Kpov) {
  return `${k.station} · ${k.name} · ${k.kpovNo}${k.equipmentCode ? ` × ${k.equipmentCode}` : ''}`
}

/** KPOV × 設備：輸入關鍵字篩選，點一下選取（選了自動帶出站別） */
function KpovPicker({
  kpovs,
  value,
  onChange,
  error,
}: {
  kpovs: Kpov[]
  value: Kpov | null
  onChange: (k: Kpov | null) => void
  error?: string
}) {
  const [query, setQuery] = useState('')
  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return kpovs.filter((k) => {
      const text = `${k.station} ${k.name} ${k.kpovNo} ${k.equipmentCode ?? ''} ${k.processUnit ?? ''}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }, [kpovs, query])
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-[#0086DB]/40 bg-[#0086DB]/5 px-2 py-1.5 text-sm">
        <span className="min-w-0">
          <span className="block text-slate-800">{value.name}</span>
          <span className="font-mono text-xs text-slate-500">
            站別 {value.station} · {value.kpovNo}
            {value.equipmentCode ? ` × ${value.equipmentCode}` : ''}
          </span>
        </span>
        <button type="button" onClick={() => onChange(null)} className="shrink-0 text-xs text-[#0086DB] hover:underline">
          重選
        </button>
      </div>
    )
  }
  return (
    <div>
      <input
        id="rc-kpov"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="輸入站別、KPOV 名稱、編號或設備ID 篩選"
        className={`${INPUT} ${error ? 'border-red-400 bg-red-50' : 'border-slate-300 bg-white'}`}
      />
      <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white text-sm" role="listbox" aria-label="KPOV 清單">
        {matches.slice(0, 80).map((k) => (
          <li key={`${k.kpovNo}|${k.equipmentCode}`}>
            <button
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => onChange(k)}
              className="block w-full px-2 py-1 text-left hover:bg-slate-100"
            >
              {kpovLabel(k)}
            </button>
          </li>
        ))}
        {matches.length === 0 && <li className="px-2 py-2 text-slate-400">找不到符合的 KPOV</li>}
        {matches.length > 80 && <li className="px-2 py-1 text-xs text-slate-400">還有 {matches.length - 80} 筆，請再輸入關鍵字</li>}
      </ul>
      {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
    </div>
  )
}

/**
 * 在系統上新增一筆維修或客訴（v2.38，spec §43）。必填最少，其他選填；8D 存檔後再填。
 * 維修的偵測方式和 Excel 修護報表同一套，兩個都填才會產生等級事件。
 */
export function RecordCreateForm({
  kind,
  onClose,
  onCreated,
  onOpenExisting,
}: {
  kind: RecordKind
  onClose: () => void
  onCreated: (id: number) => void
  onOpenExisting: (id: number) => void
}) {
  const [options, setOptions] = useState<RecordFormOptions | null>(null)
  const [form, setForm] = useState<Form>((): Form =>
    kind === 'repair' ? { testedAt: nowLocal() } : { complainedAt: today() },
  )
  const [kpov, setKpov] = useState<Kpov | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [existingId, setExistingId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const title = kind === 'repair' ? '新增維修紀錄' : '新增客訴'

  useEffect(() => {
    api
      .recordFormOptions()
      .then(setOptions)
      .catch((err) => setMessage(err instanceof Error ? err.message : '載入失敗'))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 改了欄位就清掉那一欄的錯誤和上方訊息，避免已補上的欄位還顯示「請填…」
  const clearError = (name: string) => {
    setErrors(({ [name]: _gone, ...rest }) => rest)
    setMessage(null)
    setExistingId(null)
  }
  const set = (name: string, value: string) => {
    setForm((f) => ({ ...f, [name]: value }))
    clearError(name)
  }
  const chooseKpov = (k: Kpov | null) => {
    setKpov(k)
    clearError('kpov')
  }
  const score = (name: string) => {
    const method = form[name]
    const found = options?.methods.find((m) => m.name === method)
    return found ? String(found.score) : ''
  }

  const submit = async () => {
    setSaving(true)
    setMessage(null)
    setExistingId(null)
    const body: Form = { ...form, kpovNo: kpov?.kpovNo ?? '', equipmentCode: kpov?.equipmentCode ?? '' }
    if (kind === 'repair') body.testedAt = localInputToIso(form.testedAt ?? '') ?? form.testedAt ?? ''
    try {
      const res = await api.createRecord(kind, body)
      onCreated(res.id)
    } catch (err) {
      if (err instanceof RecordFormError) {
        setErrors(err.errors)
        setMessage(err.message)
        setExistingId(err.existingId)
      } else {
        setMessage(err instanceof Error ? err.message : '新增失敗')
      }
      setSaving(false)
    }
  }

  const field = (f: FieldDef) => {
    const id = `rc-${f.name}`
    const error = errors[f.name]
    const cls = `${INPUT} ${error ? 'border-red-400 bg-red-50' : 'border-slate-300 bg-white'}`
    const value = form[f.name] ?? ''
    const control =
      f.type === 'long' ? (
        <textarea id={id} rows={2} value={value} onChange={(e) => set(f.name, e.target.value)} className={cls} />
      ) : (
        <input
          id={id}
          type={f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : 'text'}
          value={value}
          onChange={(e) => set(f.name, e.target.value)}
          className={cls}
        />
      )
    return (
      <div key={f.name} className={`min-w-0 ${f.type === 'long' ? 'sm:col-span-2' : ''}`}>
        <label htmlFor={id} className="mb-0.5 block text-xs text-slate-500">
          {f.label}
          {f.required && <span className="ml-0.5 text-red-600">*</span>}
        </label>
        {control}
        {f.hint && !error && <p className="mt-0.5 text-[11px] text-slate-400">{f.hint}</p>}
        {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
      </div>
    )
  }

  const section = (heading: string, body: React.ReactNode, note?: React.ReactNode) => (
    <section className="rounded-md border border-slate-200 bg-white p-3">
      <h4 className="mb-2 text-xs font-semibold text-[#1F5C7A]">{heading}</h4>
      {note}
      {body}
    </section>
  )

  return (
    <aside
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l border-slate-200 bg-slate-50 shadow-2xl"
      role="dialog"
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          <p className="text-xs text-slate-500">
            <span className="text-red-600">*</span> 為必填；存檔後可接著填 8D，也可以之後再補。
          </p>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700" aria-label="關閉">
          ✕
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-5">
        {!options && !message && <p className="text-sm text-slate-400">載入中…</p>}
        {options && (
          <>
            {section(
              'KPOV × 設備',
              <div>
                <p className="mb-1 text-xs text-slate-500">
                  KPOV<span className="ml-0.5 text-red-600">*</span>（這條線的 KPOV 清單）
                </p>
                <KpovPicker kpovs={options.kpovs} value={kpov} onChange={chooseKpov} error={errors.kpov} />
              </div>,
            )}
            {section(
              '基本資料',
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
                {(kind === 'repair' ? REPAIR_BASIC : COMPLAINT_BASIC).map(field)}
              </div>,
            )}
            {kind === 'repair' &&
              section(
                '偵測方式（等級計算用）',
                <div className="space-y-3">
                  {METHODS.map((m) => {
                    const level = computeLevel(score(m.small), score(m.big))
                    return (
                      <div key={m.side}>
                        <p className="mb-1 flex items-center gap-2 text-xs text-slate-600">
                          {m.side}
                          <span className="flex items-center gap-1 text-slate-500">
                            Level <LevelChip level={level} />
                            <span className="text-[11px] text-slate-400">（自動算）</span>
                          </span>
                        </p>
                        <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
                          {(
                            [
                              [m.small, '小y偵測方式'],
                              [m.big, '大Y偵測方式'],
                            ] as const
                          ).map(([name, label]) => (
                            <div key={name} className="min-w-0">
                              <label htmlFor={`rc-${name}`} className="mb-0.5 block text-xs text-slate-500">
                                {label}
                              </label>
                              <select
                                id={`rc-${name}`}
                                value={form[name] ?? ''}
                                onChange={(e) => set(name, e.target.value)}
                                className={`${INPUT} ${errors[name] ? 'border-red-400 bg-red-50' : 'border-slate-300 bg-white'}`}
                              >
                                <option value="">（不填）</option>
                                {options.methods.map((o) => (
                                  <option key={o.name} value={o.name}>
                                    {o.score} 分 · {o.name}
                                  </option>
                                ))}
                              </select>
                              {errors[name] && <p className="mt-0.5 text-xs text-red-600">{errors[name]}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>,
                <p className="mb-2 rounded-md bg-slate-50 px-2 py-1.5 text-[11px] leading-relaxed text-slate-500">
                  和修護報表同一套：失效後的小y、大Y 都填，這筆維修才會在測試時間改變這個 KPOV 的等級；改善後的兩個也填、並填下方的「改善生效日期」，才會產生改善。沒填就不影響等級。
                </p>,
              )}
            {section('措施', <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">{MEASURES.map(field)}</div>)}
          </>
        )}

        <div className="sticky -bottom-5 -mx-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 pb-5 pt-3">
          {message && (
            <p className="mr-auto text-sm text-red-600" role="alert">
              {message}
              {existingId !== null && (
                <button type="button" onClick={() => onOpenExisting(existingId)} className="ml-2 text-[#0086DB] underline">
                  打開那一筆
                </button>
              )}
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving || !options}
            className="rounded-md bg-[#0086DB] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#0072BB] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? '儲存中…' : '儲存並填 8D'}
          </button>
        </div>
      </div>
    </aside>
  )
}
