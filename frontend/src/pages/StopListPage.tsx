import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { api, type StopItem, type StopItemIn, type StopList } from '../api/client'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { PhotoThumbnail, PhotoViewer } from '../components/Photo'
import { LEVEL_COLORS } from '../constants'
import { shrinkImage } from '../utils/image'

const TITLE = '1pcs停線清單'
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PHOTO_MAX_BYTES = 10 * 1024 * 1024

const field = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900'
const primary =
  'rounded-md bg-[#0086DB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0074bf] disabled:cursor-not-allowed disabled:opacity-50'
const secondary = 'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50'

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** 1pcs 停線清單：出現 1pcs 不良就要停線的項目，由該廠管理者在頁面上維護 */
export default function StopListPage() {
  const { blank, off } = useBlank()
  const [data, setData] = useState<StopList | null>(null)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [editing, setEditing] = useState<{ item: StopItem | null } | null>(null)
  const [viewing, setViewing] = useState<StopItem | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.stopList().then(
      (d) => {
        setData(d)
        setLoadError('')
      },
      (err) => setLoadError(message(err, '載入失敗')),
    )
  }, [retry])

  async function remove(item: StopItem) {
    if (!window.confirm(`從清單刪除「${item.station}・${item.kpovName}」？\n刪除後無法在頁面上復原。`)) return
    setBusy(true)
    setNotice(null)
    try {
      setData(await api.deleteStopItem(item.id))
      setNotice({ ok: true, text: `已刪除「${item.station}・${item.kpovName}」` })
    } catch (err) {
      setNotice({ ok: false, text: message(err, '刪除失敗') })
    } finally {
      setBusy(false)
    }
  }

  const heads = ['序號', '線別', '站別', 'SPU 製程單元', 'KPOV', 'KPOV 編號', 'Level 等級', '原因', '圖片']
  return (
    <AppShell title={TITLE}>
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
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
          <section aria-label={TITLE} className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-3">
              <h2 className="text-base font-semibold text-slate-900">出現 1pcs 不良即停線的項目</h2>
              <span className="text-sm text-slate-600">{data.items.length} 項</span>
              {data.editable && (
                <button type="button" className={`${primary} ml-auto`} {...off} onClick={() => setEditing({ item: null })}>
                  新增項目
                </button>
              )}
            </div>
            {data.items.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">{blank ? NO_DATA : '這條線還沒有 1pcs 停線項目'}</p>
            ) : (
              <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="清單內容">
                <table className="w-full min-w-[64rem] text-left text-base">
                  <thead className="bg-slate-50 text-sm text-slate-600">
                    <tr>
                      {heads.map((h) => (
                        <th
                          key={h}
                          scope="col"
                          className={`whitespace-nowrap px-2 py-2.5 font-medium ${
                            ['序號', '線別', 'KPOV 編號', 'Level 等級', '圖片'].includes(h) ? 'text-center' : ''
                          }`}
                        >
                          {h}
                        </th>
                      ))}
                      {data.editable && (
                        <th scope="col">
                          <span className="sr-only">操作</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800">
                    {data.items.map((i, n) => (
                      <tr key={i.id}>
                        <td className="px-2 py-2 text-center tabular-nums">{n + 1}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-center">{data.line}</td>
                        <td className="min-w-[9rem] px-2 py-2 font-medium">{i.station}</td>
                        <td className="px-2 py-2">{i.processUnit ?? '—'}</td>
                        <td className="min-w-[8.5rem] px-2 py-2">{i.kpovName}</td>
                        <td className="px-2 py-2 text-center font-mono text-sm">{i.kpovNo ?? '—'}</td>
                        <td className="px-2 py-2 text-center">
                          <span
                            className="inline-block whitespace-nowrap rounded px-2 py-0.5 text-sm font-semibold text-slate-800 ring-1 ring-black/10"
                            style={{ backgroundColor: LEVEL_COLORS[i.level] }}
                          >
                            Level {i.level}
                          </span>
                        </td>
                        <td className="min-w-[14rem] max-w-[26rem] whitespace-pre-line px-2 py-2">{i.reason}</td>
                        <td className="px-2 py-2">
                          <div className="flex justify-center">
                            {i.photoUrl ? (
                              <PhotoThumbnail
                                key={i.photoUrl}
                                url={i.photoUrl}
                                alt={`${i.station} ${i.kpovName} 圖片`}
                                size="h-20 w-32"
                                onOpen={() => setViewing(i)}
                              />
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                        </td>
                        {data.editable && (
                          <td className="whitespace-nowrap px-2 py-2">
                            <div className="flex flex-col items-center gap-1.5">
                              <button type="button" className={secondary} disabled={busy} onClick={() => setEditing({ item: i })}>
                                修改
                              </button>
                              <button type="button" className={secondary} disabled={busy} onClick={() => void remove(i)}>
                                刪除
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
      {viewing?.photoUrl && (
        <PhotoViewer url={viewing.photoUrl} alt={`${viewing.station} ${viewing.kpovName} 圖片`} label="停線項目圖片" onClose={() => setViewing(null)}>
          <p className="font-semibold text-slate-800">
            {viewing.station}・{viewing.kpovName}
          </p>
          <p className="mt-0.5 whitespace-pre-line text-slate-600">{viewing.reason}</p>
        </PhotoViewer>
      )}
      {data && editing && (
        <ItemForm
          data={data}
          item={editing.item}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setData(next)
            setEditing(null)
            setNotice({ ok: true, text: editing.item ? '已儲存修改' : '已新增項目' })
          }}
        />
      )}
    </AppShell>
  )
}

function ItemForm({
  data,
  item,
  onClose,
  onSaved,
}: {
  data: StopList
  item: StopItem | null
  onClose: () => void
  onSaved: (next: StopList) => void
}) {
  const [form, setForm] = useState({
    station: item?.station ?? '',
    processUnit: item?.processUnit ?? '',
    kpovNo: item?.kpovNo ?? '',
    kpovName: item?.kpovName ?? '',
    level: item ? String(item.level) : '',
    reason: item?.reason ?? '',
  })
  // 新選的圖；null＝沒有換
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null)
  const [removed, setRemoved] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const preview = picked?.url ?? (removed ? null : (item?.photoUrl ?? null))

  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.url)), [picked])

  async function pick(file: File) {
    setError('')
    if (!PHOTO_TYPES.includes(file.type)) return setError('只能上傳 jpg、png 或 webp 圖片')
    const small = await shrinkImage(file)
    if (small.size > PHOTO_MAX_BYTES) return setError('圖片超過 10 MB')
    setPicked({ file: small, url: URL.createObjectURL(small) })
    setRemoved(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const body: StopItemIn = {
      ...form,
      file: picked?.file ?? null,
      removePhoto: removed,
      updatedAt: item?.updatedAt ?? '',
    }
    try {
      onSaved(await api.saveStopItem(item?.id ?? null, body))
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
        aria-label={`${item ? '修改' : '新增'}停線項目`}
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-2xl space-y-4 rounded-lg bg-white p-5 shadow-2xl"
      >
        <h2 className="text-lg font-semibold text-slate-900">{item ? '修改' : '新增'}停線項目</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Labeled label="站別">
            <input autoFocus required maxLength={100} list="stop-stations" className={field} value={form.station} onChange={(e) => set({ station: e.target.value })} />
            <Options id="stop-stations" values={data.stations} />
          </Labeled>
          <Labeled label="SPU 製程單元">
            <input maxLength={100} list="stop-units" className={field} value={form.processUnit} onChange={(e) => set({ processUnit: e.target.value })} />
            <Options id="stop-units" values={data.processUnits} />
          </Labeled>
          <Labeled label="KPOV 編號">
            <input
              maxLength={64}
              list="stop-kpovs"
              className={field}
              value={form.kpovNo}
              placeholder="例：K00026"
              onChange={(e) => {
                const name = data.kpovs.find((k) => k.kpovNo === e.target.value.trim())?.kpovName
                set({ kpovNo: e.target.value, ...(name && { kpovName: name }) })
              }}
            />
            <datalist id="stop-kpovs">
              {data.kpovs.map((k) => (
                <option key={k.kpovNo} value={k.kpovNo}>
                  {k.kpovName}
                </option>
              ))}
            </datalist>
          </Labeled>
          <Labeled label="KPOV">
            <input required maxLength={200} className={field} value={form.kpovName} onChange={(e) => set({ kpovName: e.target.value })} />
          </Labeled>
          <Labeled label="Level 等級">
            <select required className={field} value={form.level} onChange={(e) => set({ level: e.target.value })}>
              <option value="">請選擇</option>
              {[3, 2, 1, 0].map((n) => (
                <option key={n} value={n}>
                  Level {n}
                </option>
              ))}
            </select>
          </Labeled>
        </div>
        <Labeled label="原因">
          <textarea required rows={3} maxLength={1000} className={field} value={form.reason} onChange={(e) => set({ reason: e.target.value })} />
        </Labeled>
        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">圖片</span>
          <div className="flex flex-wrap items-center gap-3">
            {preview ? (
              <img src={preview} alt="目前的圖片" className="h-28 max-w-full rounded border border-slate-200 bg-slate-100 object-contain" />
            ) : (
              <span className="text-sm text-slate-500">沒有圖片</span>
            )}
            <button type="button" className={secondary} disabled={busy} onClick={() => fileRef.current?.click()}>
              {preview ? '換圖片' : '選擇圖片'}
            </button>
            {preview && (
              <button
                type="button"
                className={secondary}
                disabled={busy}
                onClick={() => {
                  setPicked(null)
                  setRemoved(true)
                }}
              >
                移除圖片
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept={PHOTO_TYPES.join(',')}
              aria-label="選擇停線項目圖片"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = '' // 同一個檔案可以再選一次
                if (file) void pick(file)
              }}
            />
          </div>
        </div>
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

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  )
}

function Options({ id, values }: { id: string; values: string[] }) {
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  )
}
