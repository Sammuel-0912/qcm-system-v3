import { useEffect, useMemo, useState, type ReactNode } from 'react'

import {
  api,
  EightDFormError,
  type EightD,
  type EightDForm as Form,
  type MeasurePhoto,
  type MeasurePhotoSlot,
  type RecordFormOptions,
  type RecordKind,
} from '../api/client'
import { formatLocalDateTime, recordDate } from '../utils/datetime'
import { finishPairs } from './actionPairs'
import { BLOCK_NOTE } from './blockNote'
import { computeLevel, deriveVerdicts, toForm } from './EightDForm'
import { CauseFields, CountermeasureTable, InspectionTable, type EightDCell } from './EightDTables'
import { Card, FIELD_LABEL, FullScreenForm, scrollToFirstError } from './FullScreenForm'
import { LoadError } from './LoadError'
import { MeasurePhotos } from './MeasurePhotos'

type MeasureText = { text: string | null; at: string | null }

const INPUT =
  'w-full rounded-md border px-2 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0086DB]/30'

/**
 * 編輯已存在紀錄的 8D（v2.42 改全螢幕，欄位與新增紀錄相同）。
 * 有改的欄位標黃，沒改就不能按儲存。維修的短期、長期對策在這裡改（v2.66）；客訴的只看、可加照片。
 * 照片選了就上傳，不必按儲存。
 */
export function EightDEditScreen({
  kind,
  recordId,
  heading,
  facts,
  data,
  system,
  shortTerm,
  longTerm,
  photos: initialPhotos,
  onClose,
}: {
  kind: RecordKind
  recordId: number
  heading: string
  facts: ReactNode
  data: EightD | null
  /** 系統新增的紀錄：沒有 Excel 原值，不提「還原」 */
  system: boolean
  shortTerm: MeasureText
  longTerm: MeasureText
  photos: MeasurePhoto[]
  /** changed：8D 或照片有變動，明細要重新載入 */
  onClose: (changed: boolean) => void
}) {
  const auto = kind === 'repair'
  const initial = useMemo<Form>(
    () =>
      kind === 'repair'
        ? {
            ...toForm(data),
            emergency_measure: shortTerm.text ?? '',
            emergency_measure_at: recordDate(shortTerm.at) ?? '',
            improvement: longTerm.text ?? '',
            improvement_effective_at: recordDate(longTerm.at) ?? '',
          }
        : toForm(data),
    [kind, data, shortTerm.text, shortTerm.at, longTerm.text, longTerm.at],
  )
  const [form, setForm] = useState<Form>(initial)
  const [methods, setMethods] = useState<RecordFormOptions['methods']>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [photos, setPhotos] = useState(initialPhotos)
  const [photoChanged, setPhotoChanged] = useState(false)
  const [busySlot, setBusySlot] = useState<MeasurePhotoSlot | null>(null)
  const dirty = Object.keys(form).some((k) => form[k] !== initial[k])

  const [methodsError, setMethodsError] = useState<string | null>(null)
  const [methodsRetry, setMethodsRetry] = useState(0)
  useEffect(() => {
    api
      .recordFormOptions()
      .then((o) => {
        setMethods(o.methods)
        setMethodsError(null)
      })
      .catch((err) => setMethodsError(`偵測方式選項載入失敗：${err instanceof Error ? err.message : '請重試'}`))
  }, [methodsRetry])

  // 分數沒動就顯示原本的 Level（Excel 填的可能和算出來的不同）；維修的 Excel 沒有 Level 時補算
  const level = (s: 'before' | 'after') => {
    const small = `small_y_score_${s}`
    const big = `big_y_score_${s}`
    const computed = computeLevel(form[small], form[big])
    if (form[small] === initial[small] && form[big] === initial[big]) return data?.[s].level ?? (auto ? computed : null)
    return computed
  }
  const verdicts: Form = !auto ? {} : deriveVerdicts(form, { before: level('before'), after: level('after') }, initial)
  // 自動判定和存檔的不同（例：Excel 沒填）也可以直接儲存
  const judged = Object.keys(verdicts).some((k) => verdicts[k] !== initial[k])

  const cell: EightDCell = {
    value: (name) => verdicts[name] ?? form[name] ?? '',
    initial: (name) => initial[name] ?? '',
    error: (name) => errors[name],
    set: (values) => {
      setForm((f) => ({ ...f, ...values }))
      setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !(k in values))))
      setMessage(null)
    },
    methods,
    auto,
  }

  const save = async () => {
    let body = form
    // 對策內容、責任人有改才整理和檢查，Excel 原本的寫法不動
    if (form.countermeasure !== initial.countermeasure || form.owner !== initial.owner) {
      const { values, errors: missing } = finishPairs(form.countermeasure, form.owner)
      if (Object.keys(missing).length) {
        setErrors(missing)
        setMessage('有欄位需要修正，請看標紅的欄位')
        scrollToFirstError()
        return
      }
      body = { ...form, ...values }
    }
    setSaving(true)
    setMessage(null)
    try {
      await api.saveEightD(kind, recordId, body)
      onClose(true)
    } catch (err) {
      if (err instanceof EightDFormError) {
        setErrors(err.errors)
        setMessage('有欄位需要修正，請看標紅的欄位')
        scrollToFirstError()
      } else {
        setMessage(err instanceof Error ? err.message : '儲存失敗')
      }
      setSaving(false)
    }
  }

  const addPhotos = async (slot: MeasurePhotoSlot, files: File[]) => {
    setBusySlot(slot)
    setMessage(null)
    try {
      for (const file of files) {
        const photo = await api.uploadMeasurePhoto(kind, recordId, slot, file)
        setPhotos((list) => [...list, photo])
        setPhotoChanged(true)
      }
    } catch (err) {
      setMessage(`照片上傳失敗：${err instanceof Error ? err.message : '請再試一次'}`)
    } finally {
      setBusySlot(null)
    }
  }
  const removePhoto = async (slot: MeasurePhotoSlot, id: number) => {
    if (!window.confirm('確定刪除這張照片？刪除後無法復原。')) return
    setBusySlot(slot)
    setMessage(null)
    try {
      await api.deleteMeasurePhoto(kind, recordId, id)
      setPhotos((list) => list.filter((p) => p.id !== id))
      setPhotoChanged(true)
    } catch (err) {
      setMessage(`照片刪除失敗：${err instanceof Error ? err.message : '請再試一次'}`)
    } finally {
      setBusySlot(null)
    }
  }

  const photoArea = (label: string, slot: MeasurePhotoSlot) => (
    <MeasurePhotos
      label={label}
      photos={photos
        .filter((p) => p.slot === slot)
        .map((p) => ({ key: p.id, url: p.url, note: `${p.uploadedBy}・${formatLocalDateTime(p.uploadedAt).slice(0, 16)}` }))}
      busy={busySlot !== null}
      onAdd={(files) => addPhotos(slot, files)}
      onRemove={(id) => void removePhoto(slot, Number(id))}
    />
  )
  const input = (name: string, label: string, type: 'long' | 'date') => {
    const props = {
      id: `ed-${name}`,
      value: form[name],
      onChange: (e: { target: { value: string } }) => cell.set({ [name]: e.target.value }),
      className: `${INPUT} ${errors[name] ? 'border-red-400 bg-red-50' : form[name] !== initial[name] ? 'border-amber-400 bg-amber-50' : 'border-slate-300 bg-white'}`,
    }
    return (
      <div data-invalid={!!errors[name]} className="min-w-0">
        <label htmlFor={props.id} className={FIELD_LABEL}>
          {label}
        </label>
        {type === 'long' ? <textarea rows={3} {...props} /> : <input type="date" {...props} />}
        {errors[name] && <p className="mt-0.5 text-xs text-red-600">{errors[name]}</p>}
      </div>
    )
  }
  const measureEdit = (title: string, slot: MeasurePhotoSlot, name: string, at: string, atLabel: string, note: string) => (
    <Card title={title} note={note}>
      <div className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_12rem]">
        {input(name, '對策內容', 'long')}
        {input(at, atLabel, 'date')}
        <div className="md:col-span-2">{photoArea(title, slot)}</div>
      </div>
    </Card>
  )
  const measure = (title: string, slot: MeasurePhotoSlot, { text, at }: MeasureText, atLabel: string, note: string) => (
    <Card title={title} note={note}>
      <div className="space-y-3 p-4">
        <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{text || '（沒有填寫）'}</p>
        {at && (
          <p className="text-xs text-slate-500">
            {atLabel} {recordDate(at)}
          </p>
        )}
        {photoArea(title, slot)}
      </div>
    </Card>
  )
  return (
    <FullScreenForm
      title={`${data ? '編輯' : '新增'} 8D：${heading}`}
      subtitle={system ? '改過的欄位會標黃' : '改過的欄位會標黃；存檔後重新匯入 Excel 不會蓋掉，也可以還原成 Excel 的值'}
      dirty={dirty}
      saving={saving}
      canSave={dirty || judged}
      message={message}
      onClose={() => onClose(photoChanged)}
      onSave={() => void save()}
    >
      {methodsError && <LoadError message={methodsError} onRetry={() => setMethodsRetry((k) => k + 1)} />}
      <Card title="基本資料" note="存檔後不能改">
        <div className="[&>dl]:border-0">{facts}</div>
        {kind === 'repair' && <div className="px-4 pb-4">{photoArea('基本資料', 'basic')}</div>}
      </Card>
      <Card title="原因分析">
        <CauseFields cell={cell} />
      </Card>
      {auto
        ? measureEdit('短期對策', 'short', 'emergency_measure', 'emergency_measure_at', '執行日期', BLOCK_NOTE)
        : measure('短期對策', 'short', shortTerm, '執行日期', '即緊急措施；照片選了就會上傳')}
      {auto
        ? measureEdit('長期對策', 'long', 'improvement', 'improvement_effective_at', '改善生效日期', '即改善措施；改了生效日期會重算等級')
        : measure('長期對策', 'long', longTerm, '改善生效日期', '即改善措施；照片選了就會上傳')}
      <Card title={`${kind === 'repair' ? '製程' : '客訴'}分析--品質管控力現狀盤查`}>
        <InspectionTable side="before" cell={cell} level={level('before')} />
      </Card>
      <Card title="改善對策">
        <CountermeasureTable cell={cell} />
        <div className="px-3 pb-4">{photoArea('改善對策', 'action')}</div>
      </Card>
      <Card title="改善後--品質管控力盤查">
        <InspectionTable side="after" cell={cell} level={level('after')} />
      </Card>
    </FullScreenForm>
  )
}
