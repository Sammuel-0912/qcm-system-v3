import { useCallback, useEffect, useRef, useState } from 'react'

import { api, type Level3Item, type Level3List, type Level3Photo } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { LEVEL3_TITLE, Level3Tabs } from '../components/Level3Tabs'
import { LoadError } from '../components/LoadError'
import { KpivDeviceTag, KpivParamList } from '../components/KpivParamLevel'
import { LevelChange } from '../components/LevelChip'
import { PhotoThumbnail, PhotoViewer } from '../components/Photo'
import { formatLocalDateTime } from '../utils/datetime'
import { shrinkImage } from '../utils/image'

const COLUMNS = ['站別', '設備ID', 'KPOV 編號', 'KPOV 名稱', 'Level（基準→現況）', '設備參數管理（KPIV）', '最近一次等級變化', '不良圖片']
const keyOf = (item: Level3Item) => `${item.equipmentCode}|${item.kpovNo}`
const textOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

type PhotoCellProps = {
  item: Level3Item
  /** 這份清單所屬的線別：上傳途中切換線別，也不會存到別條線 */
  dataset: string
  onChanged: (photo: Level3Photo | null) => void
  onFailed: (message: string) => void
  onOpen: () => void
}

/** 不良圖片：每項一張。更換與刪除都要再確認一次，因為舊照片無法復原 */
function PhotoCell({ item, dataset, onChanged, onFailed, onOpen }: PhotoCellProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<File | 'delete' | null>(null)
  const { photo, equipmentCode, kpovNo } = item
  const { canWrite } = useAuth()

  // 管理層只能看（v2.39）：只顯示照片，不能上傳、更換、刪除
  if (!canWrite) {
    return photo ? (
      <PhotoThumbnail key={photo.url} url={photo.url} alt={`${item.station} ${kpovNo} 不良圖片`} onOpen={onOpen} />
    ) : (
      <span className="text-xs text-slate-400">—</span>
    )
  }
  if (!equipmentCode || !kpovNo) {
    return <span className="text-xs text-slate-400">缺設備ID或 KPOV 編號，無法上傳</span>
  }

  async function run(work: () => Promise<Level3Photo | null>, fallback: string) {
    setConfirming(null)
    setBusy(true)
    try {
      onChanged(await work())
    } catch (err) {
      onFailed(`${item.station} ${kpovNo}：${textOf(err, fallback)}`)
    } finally {
      setBusy(false)
    }
  }

  const upload = (file: File) =>
    run(
      async () =>
        api.uploadLevel3Photo({
          dataset,
          equipmentCode,
          kpovNo,
          replaces: photo?.url,
          file: await shrinkImage(file),
        }),
      '上傳失敗，請再試一次',
    )
  const remove = (target: Level3Photo) =>
    run(async () => {
      await api.deleteLevel3Photo(dataset, target)
      return null
    }, '刪除失敗，請再試一次')

  const pick = () => inputRef.current?.click()
  const name = `${item.station} ${kpovNo}`

  return (
    <div className="flex min-w-[15rem] items-center gap-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label={`選擇 ${name} 的不良圖片`}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // 同一個檔案可以再選一次
          if (!file) return
          if (photo) setConfirming(file)
          else void upload(file)
        }}
      />
      {photo && <PhotoThumbnail key={photo.url} url={photo.url} alt={`${name} 不良圖片`} onOpen={onOpen} />}
      {busy ? (
        <span role="status" className="text-xs text-slate-500">
          處理中…
        </span>
      ) : confirming && photo ? (
        <div className="text-xs">
          <p className="mb-1 text-slate-700">
            {confirming === 'delete' ? '確定刪除這張照片？' : '用新照片取代？'}
            <span className="text-slate-500">舊照片無法復原</span>
          </p>
          <button
            type="button"
            autoFocus
            onClick={() => void (confirming === 'delete' ? remove(photo) : upload(confirming))}
            className="rounded bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700"
          >
            {confirming === 'delete' ? '刪除' : '取代'}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(null)}
            className="ml-2 rounded border border-slate-300 px-2.5 py-1 text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
        </div>
      ) : photo ? (
        <div className="text-xs">
          <div className="flex gap-3">
            <button type="button" onClick={pick} aria-label={`更換 ${name} 的不良圖片`} className="text-sky-700 hover:underline">
              更換
            </button>
            <button
              type="button"
              onClick={() => setConfirming('delete')}
              aria-label={`刪除 ${name} 的不良圖片`}
              className="text-red-700 hover:underline"
            >
              刪除
            </button>
          </div>
          <p className="mt-1 whitespace-nowrap text-slate-500">
            {photo.uploadedBy}・{formatLocalDateTime(photo.uploadedAt).slice(0, 16)}
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={pick}
          aria-label={`上傳 ${name} 的不良圖片`}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          上傳照片
        </button>
      )}
    </div>
  )
}

/** Level 3 管理（v2.33，spec §38）：這條線現況為 Level 3 的 KPOV，每項可放一張不良圖片。 */
export default function Level3Page() {
  const { blank } = useBlank()
  const [data, setData] = useState<Level3List | null>(null)
  // 各列分開記錯誤（'' 為清單載入）：一列上傳成功，不會清掉另一列的錯誤訊息
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [viewing, setViewing] = useState<string | null>(null)
  const latest = useRef(0)

  /** 只採用最後一次查詢的結果；quiet：背景更新，失敗時保留原本的訊息 */
  const load = useCallback((quiet = false) => {
    const id = ++latest.current
    api
      .level3()
      .then((result) => {
        if (id !== latest.current) return
        setData(result)
        setErrors((prev) => ({ ...prev, '': '' }))
      })
      .catch((err) => {
        if (id === latest.current && !quiet) setErrors((prev) => ({ ...prev, '': textOf(err, 'Level 3 清單載入失敗') }))
      })
  }, [])

  useEffect(() => {
    load()
    return () => {
      latest.current++ // 離開頁面後不再採用晚到的結果
    }
  }, [load])

  function setPhoto(key: string, photo: Level3Photo | null) {
    setErrors((prev) => ({ ...prev, [key]: '' }))
    setData((prev) => prev && { ...prev, items: prev.items.map((i) => (keyOf(i) === key ? { ...i, photo } : i)) })
    load(true) // 重新查一次：更早送出的查詢不含這次變更，不可蓋回來
  }

  const items = data?.items ?? []
  const messages = Object.entries(errors).filter(([, text]) => text)
  const shown = viewing ? items.find((i) => keyOf(i) === viewing && i.photo) : undefined

  return (
    <AppShell
      title={LEVEL3_TITLE}
      actions={
        items.length > 0 ? (
          <a
            href={api.level3ExportUrl()}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            匯出 Excel
          </a>
        ) : undefined
      }
    >
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
        <Level3Tabs />
        {messages.map(([key, text]) =>
          key === '' ? (
            <LoadError key={key} message={text} onRetry={() => load()} />
          ) : (
            <div key={key} role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {text}
            </div>
          ),
        )}
        {!data ? (
          messages.length === 0 && <div className="py-12 text-center text-sm text-slate-500">載入中…</div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-sm text-slate-600">
            {blank ? NO_DATA : '這條線目前沒有 Level 3 項目'}
          </div>
        ) : (
          <section className="rounded-lg border border-slate-200 bg-white">
            <p className="border-b border-slate-200 px-4 py-3 text-sm text-slate-600">
              共 <b className="text-slate-900">{items.length}</b> 項，已上傳照片{' '}
              <b className="text-slate-900">{items.filter((i) => i.photo).length}</b> 項
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    {COLUMNS.map((h) => (
                      <th key={h} scope="col" className="whitespace-nowrap px-3 py-2.5 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <tr key={keyOf(item)} className="h-[4.5rem]">
                      <td className="min-w-[8rem] px-3 py-2 font-medium text-slate-800">{item.station}</td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600">{item.equipmentCode ?? '—'}</td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600">{item.kpovNo ?? '—'}</td>
                      <td className="min-w-[9rem] px-3 py-2 text-slate-800">{item.kpovName}</td>
                      <td className="px-3 py-2">
                        <LevelChange before={item.levelBaseline} after={item.levelCurrent} />
                      </td>
                      <td className="min-w-[8.5rem] px-3 py-2">
                        {data.hasKpiv ? (
                          <>
                            <span className="mb-1 block">
                              <KpivDeviceTag device={item.kpiv} />
                            </span>
                            <KpivParamList params={item.kpiv.params} />
                          </>
                        ) : (
                          <span className="text-xs text-slate-500">尚無盤查資料</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {item.lastChange ? (
                          <>
                            <span className="mb-1 block text-slate-600">
                              <span className="tabular-nums">{item.lastChange.date}</span> {item.lastChange.label}
                            </span>
                            <LevelChange before={item.lastChange.before} after={item.lastChange.after} />
                          </>
                        ) : (
                          <span className="text-slate-400">未變化過</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {/* 窄螢幕滑到最右邊時看不到前面的欄位，在這裡再標一次，避免傳錯項目 */}
                        <p className="mb-1 whitespace-nowrap text-xs text-slate-500 min-[1440px]:hidden">
                          {item.station} {item.kpovNo}
                        </p>
                        <PhotoCell
                          item={item}
                          dataset={data.dataset}
                          onChanged={(photo) => setPhoto(keyOf(item), photo)}
                          onFailed={(message) => {
                            setErrors((prev) => ({ ...prev, [keyOf(item)]: message }))
                            load(true) // 可能是別人剛更新過，換成最新內容
                          }}
                          onOpen={() => setViewing(keyOf(item))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {shown?.photo && (
        <PhotoViewer
          url={shown.photo.url}
          alt={`${shown.station} ${shown.kpovNo} 不良圖片`}
          label="不良圖片"
          onClose={() => setViewing(null)}
        >
          <p className="font-semibold text-slate-800">
            {shown.station}
            <span className="ml-2 font-normal text-slate-600">
              {shown.kpovNo} {shown.kpovName}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {shown.equipmentCode}・{shown.photo.uploadedBy} 於 {formatLocalDateTime(shown.photo.uploadedAt)} 上傳
          </p>
        </PhotoViewer>
      )}
    </AppShell>
  )
}
