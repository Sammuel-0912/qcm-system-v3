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
import { formatLocalDateTime } from '../utils/datetime'
import { computeLevel, toForm } from './EightDForm'
import { CountermeasureTable, InspectionTable, type EightDCell } from './EightDTables'
import { Card, FullScreenForm, scrollToFirstError } from './FullScreenForm'
import { MeasurePhotos } from './MeasurePhotos'

type MeasureText = { text: string | null; at: string | null }

/**
 * 編輯已存在紀錄的 8D（v2.42 改全螢幕，欄位與新增紀錄相同）。
 * 有改的欄位標黃，沒改就不能按儲存；短期、長期對策的文字是紀錄本身的欄位，這裡只看、可加照片。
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
  const initial = useMemo(() => toForm(data), [data])
  const [form, setForm] = useState<Form>(initial)
  const [methods, setMethods] = useState<RecordFormOptions['methods']>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [photos, setPhotos] = useState(initialPhotos)
  const [photoChanged, setPhotoChanged] = useState(false)
  const [busySlot, setBusySlot] = useState<MeasurePhotoSlot | null>(null)
  const dirty = Object.keys(form).some((k) => form[k] !== initial[k])

  useEffect(() => {
    api
      .recordFormOptions()
      .then((o) => setMethods(o.methods))
      .catch((err) => setMessage(`偵測方式選項載入失敗：${err instanceof Error ? err.message : '請重新打開'}`))
  }, [])

  const cell: EightDCell = {
    value: (name) => form[name] ?? '',
    initial: (name) => initial[name] ?? '',
    error: (name) => errors[name],
    set: (values) => {
      setForm((f) => ({ ...f, ...values }))
      setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !(k in values))))
      setMessage(null)
    },
    methods,
  }
  // 分數沒動就顯示原本的 Level（Excel 填的可能和算出來的不同）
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

  const measure = (title: string, slot: MeasurePhotoSlot, { text, at }: MeasureText, atLabel: string, note: string) => (
    <Card title={title} note={note}>
      <div className="space-y-3 p-4">
        <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{text || '（沒有填寫）'}</p>
        {at && (
          <p className="text-xs text-slate-500">
            {atLabel} {at.slice(0, 10)}
          </p>
        )}
        <MeasurePhotos
          label={title}
          photos={photos
            .filter((p) => p.slot === slot)
            .map((p) => ({ key: p.id, url: p.url, note: `${p.uploadedBy}・${formatLocalDateTime(p.uploadedAt).slice(0, 16)}` }))}
          busy={busySlot !== null}
          onAdd={(files) => addPhotos(slot, files)}
          onRemove={(id) => void removePhoto(slot, Number(id))}
        />
      </div>
    </Card>
  )
  const cause = (name: string, label: string) => (
    <div className="min-w-0">
      <label htmlFor={`eightd-${name}`} className="mb-0.5 block text-sm text-slate-600">
        {label}
      </label>
      <textarea
        id={`eightd-${name}`}
        rows={3}
        value={form[name]}
        onChange={(e) => cell.set({ [name]: e.target.value })}
        className={`w-full rounded-md border px-2 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0086DB]/30 ${
          form[name] !== initial[name] ? 'border-amber-300 bg-amber-50' : 'border-slate-300 bg-white'
        }`}
      />
    </div>
  )

  return (
    <FullScreenForm
      title={`${data ? '編輯' : '新增'} 8D：${heading}`}
      subtitle={system ? '改過的欄位會標黃' : '改過的欄位會標黃；存檔後重新匯入 Excel 不會蓋掉，也可以還原成 Excel 的值'}
      dirty={dirty}
      saving={saving}
      canSave={dirty}
      message={message}
      onClose={() => onClose(photoChanged)}
      onSave={() => void save()}
    >
      <Card title="基本資料" note="存檔後不能改">
        <div className="[&>dl]:border-0">{facts}</div>
      </Card>
      <Card title="原因分析">
        <div className="grid gap-3 p-4 md:grid-cols-2">
          {cause('cause_occur', '發生原因')}
          {cause('cause_escape', '流出原因')}
        </div>
      </Card>
      {measure('短期對策', 'short', shortTerm, '執行日期', '即緊急措施；照片選了就會上傳')}
      {measure('長期對策', 'long', longTerm, '改善生效日期', '即改善措施；照片選了就會上傳')}
      <Card title={`${kind === 'repair' ? '製程' : '客訴'}分析--品質管控力現狀盤查`}>
        <InspectionTable side="before" cell={cell} level={level('before')} />
      </Card>
      <Card title="改善對策">
        <CountermeasureTable cell={cell} />
      </Card>
      <Card title="改善後--品質管控力盤查">
        <InspectionTable side="after" cell={cell} level={level('after')} />
      </Card>
    </FullScreenForm>
  )
}
