import { Fragment, useEffect, useMemo, useRef, useState } from 'react'

import { api, RecordFormError, type MeasurePhotoSlot, type RecordFormOptions, type RecordKind } from '../api/client'
import { localInputToIso } from '../utils/datetime'
import { finishPairs } from './actionPairs'
import { computeLevel, deriveVerdicts, toForm } from './EightDForm'
import { CauseFields, CountermeasureTable, InspectionTable, type EightDCell } from './EightDTables'
import { Card, FullScreenForm, scrollToFirstError } from './FullScreenForm'
import { LoadError } from './LoadError'
import { MeasurePhotos } from './MeasurePhotos'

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
  { name: 'technician', label: '維修人員' },
  { name: 'repairedAt', label: '修復時間', type: 'datetime' },
  { name: 'defectCode', label: '不良代碼' },
  { name: 'productDefectCode', label: '產品不良代碼' },
  { name: 'repairPartLocation', label: '維修零件位置' },
  { name: 'responsibility', label: '責任分類' },
  { name: 'defectDesc', label: '不良描述', type: 'long' },
  { name: 'productDefectDesc', label: '產品不良描述', type: 'long' },
  { name: 'defectCause', label: '不良原因', type: 'long' },
  { name: 'remark', label: '維修備註', type: 'long' },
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
// 短期對策＝緊急措施、長期對策＝長期措施（改善措施）
const SHORT_TERM: FieldDef[] = [
  { name: 'emergencyMeasure', label: '對策內容', type: 'long' },
  { name: 'emergencyMeasureAt', label: '執行日期', type: 'date' },
]
const LONG_TERM: FieldDef[] = [
  { name: 'improvement', label: '對策內容', type: 'long' },
  { name: 'improvementEffectiveAt', label: '改善生效日期', type: 'date' },
]
function kpovLabel(k: Kpov) {
  return `${k.station} · ${k.name} · ${k.kpovNo}${k.equipmentCode ? ` × ${k.equipmentCode}` : ''}`
}

/** KPOV × 設備下拉：預設收合，點了才打開清單，可輸入關鍵字篩選（選了自動帶出站別） */
function KpovPicker({
  kpovs,
  value,
  onChange,
  error,
}: {
  kpovs: Kpov[]
  value: Kpov | null
  onChange: (k: Kpov) => void
  error?: string
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    // 用 click 而不是 mousedown：先收合會讓畫面位移，點到的按鈕就收不到 click
    const onOutside = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    // 全螢幕表單的 Esc 先收到，看到 data-dropdown-open 就不關表單，由這裡只收合清單
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('click', onOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', onOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return kpovs.filter((k) => {
      const text = `${k.station} ${k.name} ${k.kpovNo} ${k.equipmentCode ?? ''} ${k.processUnit ?? ''}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
  }, [kpovs, query])
  return (
    <div ref={boxRef} data-dropdown-open={open || undefined}>
      <button
        type="button"
        id="rc-kpov"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`${INPUT} flex items-center justify-between gap-2 text-left ${error ? 'border-red-400 bg-red-50' : 'border-slate-300 bg-white'}`}
      >
        <span className={`min-w-0 break-words ${value ? '' : 'text-slate-500'}`}>{value ? kpovLabel(value) : '請選擇'}</span>
        <span aria-hidden className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}>
          ▾
        </span>
      </button>
      {open && (
        <div className="mt-1 rounded-md border border-slate-300 bg-white p-2 shadow-lg">
          <input
            autoFocus
            aria-label="篩選 KPOV"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="輸入站別、KPOV 名稱、編號或設備ID 篩選"
            className={`${INPUT} border-slate-300 bg-white`}
          />
          <ul className="mt-1 max-h-60 overflow-y-auto rounded-md border border-slate-200 bg-white text-sm" role="listbox" aria-label="KPOV 清單">
            {matches.slice(0, 80).map((k) => (
              <li key={`${k.kpovNo}|${k.equipmentCode}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={k === value}
                  onClick={() => {
                    onChange(k)
                    setOpen(false)
                    setQuery('')
                  }}
                  className="block w-full px-2 py-1 text-left hover:bg-slate-100"
                >
                  {kpovLabel(k)}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="px-2 py-2 text-slate-400">找不到符合的 KPOV</li>}
            {matches.length > 80 && <li className="px-2 py-1 text-xs text-slate-400">還有 {matches.length - 80} 筆，請再輸入關鍵字</li>}
          </ul>
        </div>
      )}
      {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
    </div>
  )
}

const MEASURE_NAMES = new Set([...SHORT_TERM, ...LONG_TERM].map((f) => f.name))
const EMPTY_8D = toForm(null)
type Staged = { key: string; slot: MeasurePhotoSlot; file: File; url: string }
/** 維修的等級計算欄位 ← 表格裡選的偵測方式 */
const LEVEL_METHODS: Record<string, string> = {
  smallYMethodAfter: 'small_y_method_before',
  bigYMethodAfter: 'big_y_method_before',
  smallYMethodImproved: 'small_y_method_after',
  bigYMethodImproved: 'big_y_method_after',
}

/**
 * 在系統上新增一筆維修或客訴（v2.38，spec §43；v2.42 改全螢幕，spec §47）。
 * 基本資料、對策與 8D 盤查表在同一頁填、一次儲存；必填最少，其他可之後到明細補。
 * 盤查表的偵測方式選偵測方式字典的項目，分數與品質管控力自動帶出；維修同時用它計算等級。
 */
export function RecordCreateForm({
  kind,
  onClose,
  onCreated,
  onOpenExisting,
}: {
  kind: RecordKind
  onClose: () => void
  /** failedPhotos：紀錄已存、但沒有傳成功的照片張數 */
  onCreated: (id: number, failedPhotos: number) => void
  onOpenExisting: (id: number) => void
}) {
  const [options, setOptions] = useState<RecordFormOptions | null>(null)
  const [form, setForm] = useState<Form>((): Form =>
    kind === 'repair' ? { testedAt: nowLocal() } : { complainedAt: today() },
  )
  const [eightD, setEightD] = useState<Form>(EMPTY_8D)
  const [kpov, setKpov] = useState<Kpov | null>(null)
  const [station, setStation] = useState('')
  const [dirty, setDirty] = useState(false)
  const [touched8D, setTouched8D] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [existingId, setExistingId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  // 照片先留在畫面上，紀錄存檔拿到 id 後再上傳
  const [photos, setPhotos] = useState<Staged[]>([])
  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), [])
  const title = kind === 'repair' ? '新增維修紀錄' : '新增客訴'

  const [optionsError, setOptionsError] = useState<string | null>(null)
  const [optionsRetry, setOptionsRetry] = useState(0)
  useEffect(() => {
    api
      .recordFormOptions()
      .then((o) => {
        setOptions(o)
        setOptionsError(null)
      })
      .catch((err) => setOptionsError(err instanceof Error ? err.message : '載入失敗'))
  }, [optionsRetry])

  // 改了欄位就清掉那一欄的錯誤和上方訊息，避免已補上的欄位還顯示「請填…」
  const clearError = (name: string) => {
    setDirty(true)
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
    if (k) setStation(k.station)
    // 製程單元、產品 KPOV 跟著選的 KPOV 帶出，仍可改
    setEightD((f) => ({ ...f, process_unit: k?.processUnit ?? '', product_kpov: k?.name ?? '', product_kpov_after: k?.name ?? '' }))
    clearError('kpov')
  }
  // 站別只是縮小 KPOV 清單；存檔的站別一律是所選 KPOV 的站別，換站別時不合的 KPOV 要重選
  const chooseStation = (value: string) => {
    setStation(value)
    setDirty(true)
    if (kpov && value && kpov.station !== value) chooseKpov(null)
  }
  const levelAfter = computeLevel(eightD.small_y_score_after, eightD.big_y_score_after)
  const auto = kind === 'repair'
  const verdicts: Form = !auto ? {} : deriveVerdicts(eightD, {
    before: computeLevel(eightD.small_y_score_before, eightD.big_y_score_before),
    after: levelAfter,
  })
  const cell: EightDCell = {
    value: (name) => verdicts[name] ?? eightD[name] ?? '',
    error: (name) => errors[`eightD.${name}`],
    set: (values) => {
      setEightD((f) => ({ ...f, ...values }))
      setTouched8D(true)
      Object.keys(values).forEach((name) => clearError(`eightD.${name}`))
    },
    methods: options?.methods ?? [],
    auto,
  }

  const submit = async () => {
    const actions = finishPairs(eightD.countermeasure, eightD.owner)
    if (Object.keys(actions.errors).length) {
      setErrors(Object.fromEntries(Object.entries(actions.errors).map(([k, v]) => [`eightD.${k}`, v])))
      setMessage('有欄位需要填寫或修正，請看標紅的欄位')
      scrollToFirstError()
      return
    }
    setSaving(true)
    setMessage(null)
    setExistingId(null)
    const body: Record<string, string | Form> = { ...form, kpovNo: kpov?.kpovNo ?? '', equipmentCode: kpov?.equipmentCode ?? '' }
    if (kind === 'repair') {
      body.testedAt = localInputToIso(form.testedAt ?? '') ?? form.testedAt ?? ''
      body.repairedAt = localInputToIso(form.repairedAt ?? '') ?? form.repairedAt ?? ''
      for (const [target, source] of Object.entries(LEVEL_METHODS)) body[target] = eightD[source]
    }
    // 只有自動帶出的欄位、沒有真的填 8D 時不送
    if (touched8D) body.eightD = { ...eightD, ...actions.values }
    try {
      const { id } = await api.createRecord(kind, body)
      // 紀錄已經存了：照片失敗不擋，改由清單提示去補傳，避免再按一次變成重複新增
      let failed = 0
      for (const p of photos) {
        try {
          await api.uploadMeasurePhoto(kind, id, p.slot, p.file)
        } catch {
          failed += 1
        }
      }
      onCreated(id, failed)
    } catch (err) {
      if (err instanceof RecordFormError) {
        setErrors(err.errors)
        setMessage(Object.keys(err.errors).length ? '有欄位需要填寫或修正，請看標紅的欄位' : err.message)
        setExistingId(err.existingId)
        scrollToFirstError()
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
        <textarea id={id} rows={3} value={value} onChange={(e) => set(f.name, e.target.value)} className={cls} />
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
      <div key={f.name} data-invalid={!!error} className={`min-w-0 ${f.type === 'long' && !MEASURE_NAMES.has(f.name) ? 'sm:col-span-2' : ''}`}>
        <label htmlFor={id} className="mb-0.5 block text-sm text-slate-600">
          {f.label}
          {f.required && <span className="ml-0.5 text-red-600">*</span>}
        </label>
        {control}
        {f.hint && !error && <p className="mt-0.5 text-xs text-slate-500">{f.hint}</p>}
        {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
      </div>
    )
  }
  const photoArea = (label: string, slot: MeasurePhotoSlot) => (
    <MeasurePhotos
      label={label}
      photos={photos.filter((p) => p.slot === slot)}
      onAdd={(files) => {
        setPhotos((list) => [
          ...list,
          ...files.map((file) => ({ key: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, slot, file, url: URL.createObjectURL(file) })),
        ])
        setDirty(true)
      }}
      onRemove={(key) => {
        const gone = photos.find((p) => p.key === key)
        if (gone) URL.revokeObjectURL(gone.url)
        setPhotos((list) => list.filter((p) => p.key !== key))
      }}
    />
  )
  const measure = (label: string, slot: MeasurePhotoSlot, fields: FieldDef[]) => (
    <div className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_12rem]">
      {fields.map(field)}
      <div className="md:col-span-2">{photoArea(label, slot)}</div>
    </div>
  )
  const stations = [...new Set((options?.kpovs ?? []).map((k) => k.station))]
  const kpovField = options && (
    <div data-invalid={!!errors.kpov}>
      <label htmlFor="rc-kpov" className="mb-0.5 block text-sm text-slate-600">
        KPOV × 設備<span className="ml-0.5 text-red-600">*</span>
      </label>
      <KpovPicker
        kpovs={kind === 'repair' && station ? options.kpovs.filter((k) => k.station === station) : options.kpovs}
        value={kpov}
        onChange={chooseKpov}
        error={errors.kpov}
      />
    </div>
  )

  return (
    <FullScreenForm
      title={title}
      subtitle="標 * 為必填，其他可以存檔後再補"
      dirty={dirty}
      saving={saving}
      canSave={options !== null}
      message={
        message && (
          <>
            {message}
            {existingId !== null && (
              <button type="button" onClick={() => onOpenExisting(existingId)} className="ml-2 text-[#0086DB] underline">
                打開那一筆
              </button>
            )}
          </>
        )
      }
      onClose={onClose}
      onSave={() => void submit()}
    >
          {optionsError ? (
            <LoadError message={optionsError} onRetry={() => setOptionsRetry((k) => k + 1)} />
          ) : (
            !options && <p className="text-sm text-slate-500">載入中…</p>
          )}
          {options && (
            <>
              <Card title="基本資料">
                <div className="space-y-3 p-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {(kind === 'repair' ? REPAIR_BASIC : COMPLAINT_BASIC).map((f) => (
                      <Fragment key={f.name}>
                        {field(f)}
                        {f.name === 'team' && (
                          <div className="min-w-0">
                            <label htmlFor="rc-station" className="mb-0.5 block text-sm text-slate-600">
                              站別
                            </label>
                            <select
                              id="rc-station"
                              value={station}
                              onChange={(e) => chooseStation(e.target.value)}
                              className={`${INPUT} border-slate-300 bg-white`}
                            >
                              <option value="">請選擇</option>
                              {stations.map((s) => (
                                <option key={s}>{s}</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </Fragment>
                    ))}
                  </div>
                  {kind === 'repair' && photoArea('基本資料', 'basic')}
                </div>
              </Card>
              <Card title="原因分析">
                <div className="px-4 pt-4">{kpovField}</div>
                <CauseFields cell={cell} />
              </Card>
              {kind === 'complaint' && (
                <>
                  <Card title="短期對策" note="即緊急措施">
                    {measure('短期對策', 'short', SHORT_TERM)}
                  </Card>
                  <Card title="長期對策" note="即改善措施">
                    {measure('長期對策', 'long', LONG_TERM)}
                  </Card>
                </>
              )}
              <Card
                title={`${kind === 'repair' ? '製程' : '客訴'}分析--品質管控力現狀盤查`}
                note={kind === 'repair' ? 'Y、y 的偵測方式都選，這筆維修才會改變 KPOV 的等級' : undefined}
              >
                <InspectionTable side="before" cell={cell} />
              </Card>
              <Card title="改善對策">
                <CountermeasureTable cell={cell} />
                <div className="px-3 pb-4">{photoArea('改善對策', 'action')}</div>
              </Card>
              <Card title="改善後--品質管控力盤查">
                <InspectionTable side="after" cell={cell} />
                {kind === 'repair' && levelAfter !== null && !eightD.done_text && (
                  <p className="px-4 py-2 text-sm text-amber-800">還要在「改善對策」填實際完成時間，等級才會更新成改善後的 Level。</p>
                )}
              </Card>
            </>
          )}
    </FullScreenForm>
  )
}
