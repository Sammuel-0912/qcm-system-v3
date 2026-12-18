import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type Level3List } from '../api/client'
import { KpivDeviceTag } from './KpivParamLevel'

/** 總覽只先列幾筆，其餘到 Level 3 管理頁看 */
const PREVIEW = 3

type Props = {
  /** 上方有篩選時提醒：這份清單是整個數據庫的 Level 3，不跟篩選 */
  filtered: boolean
  /** 重新整理時一起重抓 */
  reloadKey: number
}

/** 等級異動總覽下方：目前 Level 3 的項目與設備參數等級（KPIV），連到 Level 3 管理頁 */
export function Level3PendingList({ filtered, reloadKey }: Props) {
  const [data, setData] = useState<Level3List | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setFailed(false)
    api
      .level3()
      .then((d) => alive && setData(d))
      .catch(() => alive && (setData(null), setFailed(true)))
    return () => {
      alive = false
    }
  }, [reloadKey])

  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <h3 className="text-sm font-semibold text-slate-800">
          Level 3 待處理{data && <span className="ml-1 font-normal text-slate-500">{data.total} 項</span>}
        </h3>
        <Link to="/level3" className="text-xs text-sky-700 underline-offset-2 hover:underline">
          到 Level 3 管理 →
        </Link>
      </div>
      {filtered && <p className="mb-1 text-xs text-slate-500">這份清單是整個數據庫的 Level 3，不受上方篩選影響。</p>}
      {failed ? (
        <p className="py-3 text-sm text-slate-500">Level 3 清單載入失敗。</p>
      ) : !data ? (
        <p className="py-3 text-sm text-slate-500">載入中…</p>
      ) : data.items.length === 0 ? (
        <p className="py-3 text-sm text-slate-500">目前沒有 Level 3 的項目。</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {data.items.slice(0, PREVIEW).map((item, n) => (
            <li key={`${item.kpovNo ?? item.kpovName}-${n}`}>
              <Link
                to="/level3"
                className="flex min-h-11 items-center justify-between gap-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                <span className="min-w-0">
                  <span className="block truncate">{item.station}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {[item.kpovNo, item.kpovName].filter(Boolean).join(' ')}
                  </span>
                </span>
                {data.hasKpiv ? (
                  <KpivDeviceTag device={item.kpiv} />
                ) : (
                  <span className="whitespace-nowrap text-xs text-slate-500">尚無盤查資料</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data && data.items.length > PREVIEW && (
        <Link to="/level3" className="mt-1 inline-flex min-h-9 items-center text-xs text-sky-700 underline-offset-2 hover:underline">
          還有 {data.items.length - PREVIEW} 項，到 Level 3 管理看全部 →
        </Link>
      )}
    </div>
  )
}
