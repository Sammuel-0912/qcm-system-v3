import { useEffect, useState } from 'react'

import { api, type KpivOverview } from '../api/client'
import { KpivDeviceTag, KpivParamList, KpivParamTag } from './KpivParamLevel'

type Tab = 'items' | 'params'
type Filter = 'all' | '5' | '4' | '3' | 'low' | 'unknown' | 'none'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: '5', label: '5級 極高風險' },
  { key: '4', label: '4級 高風險' },
  { key: '3', label: '3級 中風險' },
  { key: 'low', label: '1–2級 低風險' },
  { key: 'unknown', label: '未判定' },
  { key: 'none', label: '未盤查' },
]

function filterOf(level: number | null, audited = true): Filter {
  if (!audited) return 'none'
  if (level === null) return 'unknown'
  return level <= 2 ? 'low' : (String(level) as Filter)
}

const TH = 'whitespace-nowrap py-2 pr-3 font-medium'

/** 設備參數（KPIV）管理等級（v2.34，spec §39）：Level 3 點檢項目用的設備屬於幾級，以及整線盤查表 */
export function KpivParamPanel({ reloadKey }: { reloadKey: number }) {
  const [data, setData] = useState<KpivOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('items')
  const [filter, setFilter] = useState<Filter>('all')
  const [showHelp, setShowHelp] = useState(false)

  useEffect(() => {
    let stale = false
    api
      .kpivParams()
      .then((result) => {
        if (stale) return
        setData(result)
        setError(null)
      })
      .catch((err) => {
        if (!stale) setError(err instanceof Error ? err.message : '設備參數管理等級載入失敗')
      })
    return () => {
      stale = true
    }
  }, [reloadKey])

  const risk = (level: number | null) => data?.definitions.find((d) => d.level === level)?.risk ?? ''
  const items = data?.items ?? []
  const params = data?.params ?? []
  const kinds =
    tab === 'items' ? items.map((i) => filterOf(i.level, i.audited)) : params.map((p) => filterOf(p.level))
  const count = (key: Filter) => (key === 'all' ? kinds.length : kinds.filter((k) => k === key).length)
  const matches = (key: Filter) => filter === 'all' || filter === key
  const shownItems = items.filter((i) => matches(filterOf(i.level, i.audited)))
  const shownParams = params.filter((p) => matches(filterOf(p.level)))
  // 整線盤查表裡沒有「未盤查」；「未判定」有資料才出現
  const filters = FILTERS.filter(
    (f) => (f.key !== 'none' || tab === 'items') && (f.key !== 'unknown' || count('unknown') > 0 || filter === 'unknown'),
  )
  const empty = <p className="py-8 text-center text-sm text-slate-500">沒有符合的資料</p>

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-800">設備參數管理等級（KPIV）</h2>
        {data && (
          <button
            type="button"
            aria-expanded={showHelp}
            onClick={() => setShowHelp((v) => !v)}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
          >
            {showHelp ? '收起說明' : '等級說明'}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {data && showHelp && (
        <div className="mb-4 overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full min-w-[44rem] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {['等級', '定義', '說明', '追溯', '風險判定'].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {data.definitions.map((d) => (
                <tr key={d.level}>
                  <td className="px-3 py-2">
                    <KpivParamTag level={d.level} text={`${d.level}級`} />
                  </td>
                  <td className="px-3 py-2">{d.definition}</td>
                  <td className="px-3 py-2">{d.description}</td>
                  <td className="px-3 py-2">{d.trace}</td>
                  <td className="whitespace-nowrap px-3 py-2">{d.risk}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!data ? (
        !error && <p className="py-8 text-center text-sm text-slate-500">載入中…</p>
      ) : params.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">
          這條線還沒有盤查資料，請匯入含「KPIV 參數管理」分頁的數據庫
        </p>
      ) : (
        <>
          <div className="mb-3 flex gap-5 border-b border-slate-200" role="group" aria-label="顯示範圍">
            {(
              [
                ['items', `Level 3 點檢項目 ${items.length}`],
                ['params', `整線盤查表 ${params.length}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                onClick={() => {
                  setTab(key)
                  setFilter('all')
                }}
                className={`-mb-px border-b-2 pb-2 text-sm ${
                  tab === key
                    ? 'border-[#0086DB] font-semibold text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="依等級篩選">
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-md border px-2.5 py-1 text-xs ${
                  filter === f.key
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {f.label} <b className="tabular-nums">{count(f.key)}</b>
              </button>
            ))}
          </div>

          {tab === 'items' ? (
            shownItems.length === 0 ? (
              empty
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[52rem] text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th scope="col" className={TH}>站別</th>
                      <th scope="col" className={TH}>最高等級</th>
                      <th scope="col" className={TH}>設備參數</th>
                      <th scope="col" className={TH}>KPOV</th>
                      <th scope="col" className={TH}>點檢內容</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownItems.map((i) => (
                      <tr key={`${i.equipmentCode ?? i.station}|${i.kpovNo}`} className="border-b border-slate-100 align-top last:border-0">
                        <td className="py-2 pr-3">
                          <span className="block text-slate-800">{i.station ?? '—'}</span>
                          <span className="font-mono text-xs text-slate-500">{i.equipmentCode ?? '未對應設備'}</span>
                        </td>
                        <td className="py-2 pr-3">
                          <KpivDeviceTag device={i} />
                        </td>
                        <td className="py-2 pr-3">
                          <KpivParamList params={i.params} />
                        </td>
                        <td className="py-2 pr-3">
                          <span className="block text-slate-800">{i.kpovName ?? '—'}</span>
                          <span className="font-mono text-xs text-slate-500">{i.kpovNo}</span>
                        </td>
                        <td className="py-2 text-xs text-slate-700">
                          {i.checkContents.map((c) => (
                            <p key={c} className="mb-0.5">
                              {c}
                            </p>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : shownParams.length === 0 ? (
            empty
          ) : (
            <div className="max-h-[26rem] overflow-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead className="sticky top-0 bg-white text-xs text-slate-500">
                  <tr className="border-b border-slate-200">
                    <th scope="col" className={TH}>站別</th>
                    <th scope="col" className={TH}>設備名稱</th>
                    <th scope="col" className={TH}>設備參數</th>
                    <th scope="col" className={TH}>等級</th>
                    <th scope="col" className={TH}>備註</th>
                  </tr>
                </thead>
                <tbody>
                  {shownParams.map((p) => (
                    <tr key={p.id} className="border-b border-slate-100 align-top last:border-0">
                      <td className="py-2 pr-3">
                        <span className="whitespace-pre-line text-slate-800">{p.station ?? '—'}</span>
                        {p.equipmentCode && (
                          <span className="ml-1.5 font-mono text-xs text-slate-500">{p.equipmentCode}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-slate-700">{p.equipmentName ?? '—'}</td>
                      <td className="py-2 pr-3 text-slate-800">{p.param}</td>
                      <td className="py-2 pr-3">
                        <KpivParamTag level={p.level} text={p.level === null ? '未判定' : `${p.level}級 ${risk(p.level)}`} />
                        {p.level === null && p.levelSource && (
                          <span className="ml-1.5 text-xs text-slate-500">原文：{p.levelSource}</span>
                        )}
                      </td>
                      <td className="py-2 text-xs text-slate-600">{p.remark ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
