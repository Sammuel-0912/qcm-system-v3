import { useEffect, useState, type FormEvent, type ReactNode } from 'react'

import { api, type CheckItemIn, type CheckItemKind, type CheckItemSetting, type CheckItemSettings } from '../api/client'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { KpivLevelBadge } from '../components/KpivLevelBadge'
import { LEVEL3_TITLE, Level3Tabs } from '../components/Level3Tabs'
import { LoadError } from '../components/LoadError'

const BLOCKS: Record<CheckItemKind, { title: string; note: string; name: string }> = {
  level3: {
    title: 'Level 3 高風險項目點檢',
    note: '以站別的 KPOV 為單位，設定要點檢的 KPIV(x) 內容。',
    name: 'KPOV',
  },
  param: {
    title: '設備參數 4、5 級點檢',
    note: '人工修改、沒有系統留痕的設備參數（例：塗覆速度、出膠路徑）。',
    name: '參數',
  },
}

const field =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 disabled:bg-slate-50 disabled:text-slate-500'
const primary =
  'rounded-md bg-[#0086DB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0074bf] disabled:cursor-not-allowed disabled:opacity-50'
const secondary = 'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** 點檢項目設定：Level 3 高風險項目與設備參數 4、5 級分兩塊維護，拍照點檢與看板合在一起 */
export default function CheckItemsPage() {
  const [data, setData] = useState<CheckItemSettings | null>(null)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [editing, setEditing] = useState<{ kind: CheckItemKind; item: CheckItemSetting | null } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.checkItemSettings().then(
      (d) => {
        setData(d)
        setLoadError('')
      },
      (err) => setLoadError(message(err, '載入失敗')),
    )
  }, [retry])

  async function toggle(item: CheckItemSetting) {
    if (
      item.active &&
      !window.confirm(`停用「${item.checkContent}」？\n停用後不用點檢，也不算漏點檢；之前的紀錄會保留，隨時可以再啟用。`)
    )
      return
    setBusy(true)
    setNotice(null)
    try {
      setData(await api.setCheckItemActive(item.id, !item.active))
      setNotice({ ok: true, text: `已${item.active ? '停用' : '啟用'}「${item.checkContent}」` })
    } catch (err) {
      setNotice({ ok: false, text: message(err, '儲存失敗') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppShell title={LEVEL3_TITLE}>
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
        <Level3Tabs />
        {loadError && <LoadError message={loadError} onRetry={() => setRetry((n) => n + 1)} />}
        {notice && (
          <div
            role={notice.ok ? 'status' : 'alert'}
            className={`rounded-md border px-4 py-3 text-sm ${
              notice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {notice.text}
          </div>
        )}
        {!data && !loadError && <div className="py-12 text-center text-sm text-slate-500">載入中…</div>}
        {data && (
          <>
            <p className="text-sm text-slate-600">
              兩塊分開設定，拍照點檢、點檢看板與總覽會合在一起。重新匯入 Excel 時以這裡為準，只補上這裡沒有的項目。
              {!data.editable && ' 只有這個廠的管理者可以修改。'}
            </p>
            {(['level3', 'param'] as const).map((kind) => (
              <Block
                key={kind}
                kind={kind}
                data={data}
                busy={busy}
                onAdd={() => setEditing({ kind, item: null })}
                onEdit={(item) => setEditing({ kind, item })}
                onToggle={(item) => void toggle(item)}
              />
            ))}
          </>
        )}
      </main>
      {data && editing && (
        <ItemForm
          key={editing.item?.id ?? 'new'}
          data={data}
          kind={editing.kind}
          item={editing.item}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setData(next)
            setEditing(null)
            setNotice({ ok: true, text: editing.item ? '已儲存修改' : '已新增點檢項目' })
          }}
        />
      )}
    </AppShell>
  )
}

function Block({
  kind,
  data,
  busy,
  onAdd,
  onEdit,
  onToggle,
}: {
  kind: CheckItemKind
  data: CheckItemSettings
  busy: boolean
  onAdd: () => void
  onEdit: (item: CheckItemSetting) => void
  onToggle: (item: CheckItemSetting) => void
}) {
  const { title, note, name } = BLOCKS[kind]
  const { blank, off: locked } = useBlank()
  const all = data.items.filter((i) => i.kind === kind)
  const rows = [...all.filter((i) => i.active), ...all.filter((i) => !i.active)]
  const off = all.filter((i) => !i.active).length
  const withModels = data.models.length > 0
  const heads = ['站別', name, '點檢內容', '點檢頻率', '適用班別', ...(withModels ? ['適用機種'] : []), ...(data.editable ? [''] : [])]
  return (
    <section aria-label={title} className="rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-3">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <span className="text-sm text-slate-600">
          {all.length - off} 項{off > 0 && `，停用 ${off} 項`}
        </span>
        <span className="text-sm text-slate-500">{note}</span>
        {data.editable && (
          <button type="button" className={`${primary} ml-auto`} {...locked} onClick={onAdd}>
            新增項目
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">{blank ? NO_DATA : `這條線還沒有${title}項目`}</p>
      ) : (
        <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={`${title}清單`}>
          <table className="w-full min-w-[60rem] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr>
                {heads.map((h) => (
                  <th key={h} scope="col" className="whitespace-nowrap px-3 py-2.5 font-medium">
                    {h || <span className="sr-only">操作</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((i) => (
                <tr key={i.id} className={`align-top ${i.active ? 'text-slate-800' : 'bg-slate-50 text-slate-500'}`}>
                  <td className="px-3 py-3">
                    <span className="block font-medium">{i.station ?? '—'}</span>
                    <span className="font-mono text-xs text-slate-500">{i.equipmentCode ?? '未對應設備，無法拍照點檢'}</span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="block">{i.kpovName ?? '—'}</span>
                    {i.kpovNo && <span className="font-mono text-xs text-slate-500">{i.kpovNo}</span>}
                  </td>
                  <td className="max-w-[22rem] px-3 py-3">
                    <span className="block">{i.checkContent}</span>
                    {i.grade && <KpivLevelBadge value={i.grade} />}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">{i.frequency ?? '每 2 小時'}</td>
                  <td className="px-3 py-3">{i.shifts.join('、') || '全部'}</td>
                  {withModels && <td className="px-3 py-3 tabular-nums">{i.models.join('、') || '全部'}</td>}
                  {data.editable && (
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {i.active ? (
                        <button type="button" className={secondary} disabled={busy} onClick={() => onEdit(i)}>
                          修改
                        </button>
                      ) : (
                        <span className="text-sm">已停用</span>
                      )}{' '}
                      <button type="button" className={secondary} disabled={busy} onClick={() => onToggle(i)}>
                        {i.active ? '停用' : '啟用'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** 選項加上項目目前的值（Excel 原文不在選單裡時也要看得到） */
const withCurrent = (options: string[], current: string) => (!current || options.includes(current) ? options : [current, ...options])

function ItemForm({
  data,
  kind,
  item,
  onClose,
  onSaved,
}: {
  data: CheckItemSettings
  kind: CheckItemKind
  item: CheckItemSetting | null
  onClose: () => void
  onSaved: (next: CheckItemSettings) => void
}) {
  const [form, setForm] = useState<CheckItemIn>({
    kind,
    equipmentCode: item?.equipmentCode ?? '',
    kpovNo: item?.kpovNo ?? null,
    paramName: kind === 'param' ? (item?.kpovName ?? '') : '',
    checkContent: item?.checkContent ?? '',
    grade: item?.grade ?? (kind === 'param' ? data.grades.param[0] : ''),
    frequency: item?.frequency ?? data.frequencies[0],
    shifts: item?.shifts ?? [],
    models: item?.models ?? [],
    updatedAt: item?.updatedAt ?? null,
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<CheckItemIn>) => setForm((f) => ({ ...f, ...patch }))

  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])

  const station = data.stations.find((s) => s.equipmentCode === form.equipmentCode)
  const kpovs = station?.kpovs ?? []
  const orphan = item?.equipmentCode && !data.stations.some((s) => s.equipmentCode === item.equipmentCode)
  const { title } = BLOCKS[kind]

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSaved(await api.saveCheckItem(item?.id ?? null, form))
    } catch (err) {
      setError(message(err, '儲存失敗'))
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:items-center">
      <form
        role="dialog"
        aria-modal="true"
        aria-label={`${item ? '修改' : '新增'}${title}`}
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-2xl space-y-4 rounded-lg bg-white p-5 shadow-2xl"
      >
        <h2 className="text-lg font-semibold text-slate-900">
          {item ? '修改' : '新增'}・{title}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Labeled label="站別">
            <select
              autoFocus
              required
              className={field}
              value={form.equipmentCode}
              onChange={(e) => set({ equipmentCode: e.target.value, kpovNo: null })}
            >
              <option value="">請選擇</option>
              {orphan && <option value={item.equipmentCode!}>{item.station}</option>}
              {data.stations.map((s) => (
                <option key={s.equipmentCode} value={s.equipmentCode}>
                  {s.name}（{s.equipmentCode}）
                </option>
              ))}
            </select>
          </Labeled>
          {kind === 'level3' ? (
            <Labeled label="KPOV">
              <select
                required
                className={field}
                value={form.kpovNo ?? ''}
                disabled={!form.equipmentCode}
                onChange={(e) => set({ kpovNo: e.target.value || null })}
              >
                <option value="">{form.equipmentCode ? '請選擇' : '請先選站別'}</option>
                {form.kpovNo && !kpovs.some((k) => k.kpovNo === form.kpovNo) && (
                  <option value={form.kpovNo}>
                    {form.kpovNo} {item?.kpovName}
                  </option>
                )}
                {kpovs.map((k) => (
                  <option key={k.kpovNo} value={k.kpovNo}>
                    {k.kpovNo} {k.kpovName}
                    {k.level !== null && `（目前 Level ${k.level}）`}
                  </option>
                ))}
              </select>
            </Labeled>
          ) : (
            <Labeled label="參數名稱">
              <input
                required
                maxLength={100}
                className={field}
                value={form.paramName}
                placeholder="例：塗覆速度"
                onChange={(e) => set({ paramName: e.target.value })}
              />
            </Labeled>
          )}
        </div>
        <Labeled label="點檢內容">
          <textarea
            required
            rows={2}
            maxLength={500}
            className={field}
            value={form.checkContent}
            onChange={(e) => set({ checkContent: e.target.value })}
          />
        </Labeled>
        <div className="grid gap-4 sm:grid-cols-2">
          <Labeled label={kind === 'level3' ? 'KPIV(x) 管控等級' : '設備參數等級'}>
            <select required className={field} value={form.grade} onChange={(e) => set({ grade: e.target.value })}>
              {!form.grade && <option value="">請選擇</option>}
              {withCurrent(data.grades[kind], item?.grade ?? '').map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="點檢頻率">
            <select required className={field} value={form.frequency} onChange={(e) => set({ frequency: e.target.value })}>
              {withCurrent(data.frequencies, item?.frequency ?? '').map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </Labeled>
          <Checks label="適用班別" options={withCurrentAll(data.shifts, item?.shifts)} value={form.shifts} onChange={(shifts) => set({ shifts })} />
          {data.models.length > 0 && (
            <Checks label="適用機種" options={withCurrentAll(data.models, item?.models)} value={form.models} onChange={(models) => set({ models })} />
          )}
        </div>
        {item && <p className="text-sm text-slate-500">之前的點檢紀錄會保留；改頻率、班別或機種，從目前這一班開始生效。</p>}
        {error && (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondary} onClick={onClose}>
            取消
          </button>
          <button type="submit" className={primary} disabled={busy}>
            {busy ? '儲存中…' : '儲存'}
          </button>
        </div>
      </form>
    </div>
  )
}

const withCurrentAll = (options: string[], current: string[] = []) => [...options, ...current.filter((c) => !options.includes(c))]

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  )
}

/** 複選；都不勾＝全部適用 */
function Checks({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value: string[]
  onChange: (next: string[]) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-700">
        {label} <span className="font-normal text-slate-500">（不勾＝全部）</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o}
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-base ${
              value.includes(o) ? 'border-[#0086DB] bg-sky-50 text-[#0067A9]' : 'border-slate-300 text-slate-700'
            }`}
          >
            <input
              type="checkbox"
              checked={value.includes(o)}
              onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((v) => v !== o))}
            />
            {o}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
