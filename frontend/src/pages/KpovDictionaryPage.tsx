import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { api, type KpovMasterInfo, type KpovMasterItem, type KpovMasterSearch } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { LoadError } from '../components/LoadError'
import { LevelChange, LevelChip } from '../components/LevelChip'
import { Pager } from '../components/ListToolbar'

const PAGE_SIZE = 50
const COLUMNS = ['KPOV 編號', '名稱', '分类', '製程單元', '製程類別', '屬性', '這條線的使用狀況', '']
const num = (n: number) => n.toLocaleString('en-US')

/** 這條線用到幾筆，以及各現況 Level 的筆數 */
function UsageSummary({ item }: { item: KpovMasterItem }) {
  if (item.usage === null) return <span className="text-slate-400">沒有線別資料</span>
  if (item.usage.length === 0) return <span className="text-slate-400">沒有用到</span>
  const counts = new Map<number, number>()
  for (const { levelCurrent: level } of item.usage) if (level !== null) counts.set(level, (counts.get(level) ?? 0) + 1)
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="whitespace-nowrap">用到 {item.usage.length} 筆</span>
      {[...counts]
        .sort(([a], [b]) => a - b)
        .map(([level, n]) => (
          <span key={level} className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-600">
            <LevelChip level={level} />×{n}
          </span>
        ))}
    </span>
  )
}

function Detail({ item, dataset }: { item: KpovMasterItem; dataset: string | null }) {
  const facts: [string, string | null][] = [
    ['製程單元（簡體）', item.processUnitCn],
    ['製程單元（英文）', item.processUnitEn],
    ['製程性質', item.processNature],
    ['屬性', item.attribute],
    ['屬性1', item.attribute1],
    ['SPU 流水號', item.spuSeq],
    ['SPU EDMS', item.spuEdms],
  ]
  return (
    <div className="space-y-3">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-1">
            <dt className="text-slate-500">{label}：</dt>
            <dd className="text-slate-800">{value || '—'}</dd>
          </div>
        ))}
      </dl>
      {item.usage && item.usage.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium text-slate-600">{dataset} 的使用狀況（Level：基準 → 現況）</div>
          <div className="max-h-72 overflow-auto rounded border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600">
                <tr>
                  {['站別', '設備ID', '這條線的名稱', '屬性1', 'Level'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-1.5 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {item.usage.map((u, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5">{u.station ?? '—'}</td>
                    <td className="px-3 py-1.5 font-mono">{u.equipmentCode ?? '—'}</td>
                    <td className="px-3 py-1.5">{u.kpovName ?? '—'}</td>
                    <td className="px-3 py-1.5">{u.attribute1 ?? '—'}</td>
                    <td className="px-3 py-1.5">
                      <LevelChange before={u.levelBaseline} after={u.levelCurrent} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * KPOV 字典（v2.32，spec §37）：查全公司 KPOV 總表，登入者都能用。
 * 條件放在網址，切換線別、重新整理或把連結傳給別人都保留同一個查詢。
 */
export default function KpovDictionaryPage() {
  const { isSuper } = useAuth()
  const { blank } = useBlank()
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') ?? '').slice(0, 100)
  const category = params.get('category') ?? ''
  const unit = params.get('unit') ?? ''
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1)

  const [text, setText] = useState(q)
  const [info, setInfo] = useState<KpovMasterInfo | null>(null)
  const [data, setData] = useState<KpovMasterSearch | null>(null)
  const [infoError, setInfoError] = useState<string | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<string | null>(null)

  /** 改條件就回到第一頁 */
  function update(next: Record<string, string>) {
    setParams((prev) => {
      const out = new URLSearchParams(prev)
      out.delete('page')
      for (const [key, value] of Object.entries(next)) {
        if (value) out.set(key, value)
        else out.delete(key)
      }
      return out
    })
  }

  // 網址的關鍵字變了（瀏覽器上一頁）就同步到輸入框
  useEffect(() => setText(q), [q])

  useEffect(() => {
    api
      .kpovMaster()
      .then((d) => {
        setInfo(d)
        setInfoError(null)
      })
      .catch((err) => setInfoError(err instanceof Error ? err.message : '篩選選項載入失敗'))
  }, [retry])

  useEffect(() => {
    let alive = true // 晚到的舊結果不蓋掉新的
    setLoading(true)
    setOpen(null)
    api
      .searchKpovMaster({
        q,
        processCategory: category,
        processUnit: unit,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      })
      .then((result) => {
        if (!alive) return
        setData(result)
        setSearchError(null)
      })
      .catch((err) => {
        if (!alive) return
        setData(null)
        setSearchError(err instanceof Error ? err.message : '搜尋失敗')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [q, category, unit, page, retry])

  // 沒選製程類別時列出全部製程單元；同名單元跨類別時筆數相加
  const units = useMemo(() => {
    const counts = new Map<string, number>()
    for (const group of info?.processCategories ?? []) {
      if (category && group.name !== category) continue
      for (const u of group.processUnits) if (u.name) counts.set(u.name, (counts.get(u.name) ?? 0) + u.count)
    }
    return [...counts]
  }, [info, category])

  const error = searchError ?? infoError
  const filtered = Boolean(q || category || unit)
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1
  const selectClass = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm'

  return (
    <AppShell title="KPOV 字典">
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
        {error && <LoadError message={error} onRetry={() => setRetry((k) => k + 1)} />}

        {info && info.version === null && !blank ? (
          <div className="rounded-lg border border-slate-200 bg-white py-12 text-center text-sm text-slate-600">
            還沒有匯入 KPOV 總表。
            {isSuper ? (
              <Link to="/admin/kpov-master" className="text-[#0086DB] hover:underline">
                前往匯入
              </Link>
            ) : (
              '請聯絡最高權限管理者匯入。'
            )}
          </div>
        ) : (
          <>
            <section className="rounded-lg border border-slate-200 bg-white p-4">
              <form
                role="search"
                className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]"
                onSubmit={(e) => {
                  e.preventDefault()
                  update({ q: text.trim() })
                }}
              >
                <div>
                  <label htmlFor="kpov-q" className="mb-1 block text-xs font-medium text-slate-500">
                    關鍵字
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="kpov-q"
                      type="search"
                      value={text}
                      maxLength={100}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="K00298 或 漏塗覆 自動線"
                      className="min-w-0 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="rounded-md bg-[#0086DB] px-4 py-2 text-sm font-medium text-white hover:bg-[#0074bf]"
                    >
                      搜尋
                    </button>
                  </div>
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-500">製程類別</span>
                  <select
                    value={category}
                    onChange={(e) => update({ q: text.trim(), category: e.target.value, unit: '' })}
                    className={selectClass}
                  >
                    <option value="">全部</option>
                    {info?.processCategories.map(
                      (c) =>
                        c.name && (
                          <option key={c.name} value={c.name}>
                            {c.name}（{c.count}）
                          </option>
                        ),
                    )}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-500">製程單元</span>
                  <select
                    value={unit}
                    onChange={(e) => update({ q: text.trim(), unit: e.target.value })}
                    className={selectClass}
                  >
                    <option value="">全部</option>
                    {units.map(([name, count]) => (
                      <option key={name} value={name}>
                        {name}（{count}）
                      </option>
                    ))}
                  </select>
                </label>
              </form>
              <p className="mt-2 text-xs text-slate-500">
                可查編號、名稱、分类、製程單元。多個關鍵字用空白分開，全部都要符合；簡體、繁體都查得到。
              </p>
            </section>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
              <span role="status">
                {loading ? '搜尋中…' : data ? `${filtered ? '找到' : '共'} ${num(data.total)} 筆` : ''}
              </span>
              {filtered && (
                <button
                  type="button"
                  className="text-[#0086DB] hover:underline"
                  onClick={() => {
                    setText('')
                    setParams({})
                  }}
                >
                  清除條件
                </button>
              )}
              {info?.version && <span className="ml-auto text-xs text-slate-500">總表版本 {info.version.label}</span>}
            </div>

            <div
              className={`overflow-x-auto rounded-lg border border-slate-200 bg-white ${loading && data ? 'opacity-60' : ''}`}
            >
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-700 text-xs text-white">
                  <tr>
                    {COLUMNS.map((h, i) => (
                      <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data?.items.map((item) => {
                    const expanded = open === item.kpovNo
                    return (
                      <Fragment key={item.kpovNo}>
                        <tr className="border-b border-slate-100">
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{item.kpovNo}</td>
                          <td className="min-w-[8rem] px-3 py-2 font-medium text-slate-800">{item.kpovName}</td>
                          <td className="min-w-[7rem] px-3 py-2">{item.category ?? '—'}</td>
                          <td className="min-w-[7rem] px-3 py-2">{item.processUnit ?? '—'}</td>
                          <td className="min-w-[7rem] px-3 py-2 text-xs text-slate-600">{item.processCategory ?? '—'}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-xs">{item.attribute1 ?? item.attribute ?? '—'}</td>
                          <td className="min-w-[10rem] px-3 py-2">
                            <UsageSummary item={item} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <button
                              type="button"
                              aria-expanded={expanded}
                              aria-label={`${item.kpovNo} ${expanded ? '收合' : '明細'}`}
                              onClick={() => setOpen(expanded ? null : item.kpovNo)}
                              className="text-xs text-[#0086DB] hover:underline"
                            >
                              {expanded ? '收合' : '明細'}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="border-b border-slate-100 bg-slate-50">
                            <td colSpan={COLUMNS.length} className="px-4 py-3">
                              <Detail item={item} dataset={data.dataset} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {(!data || data.items.length === 0) && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="py-10 text-center text-slate-400">
                        {loading ? '載入中…' : searchError ? '—' : blank ? NO_DATA : '找不到符合的 KPOV，試試減少關鍵字或清除條件'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {data && data.total > PAGE_SIZE && (
              <Pager data={{ ...data, pages }} onPageChange={(p) => update({ page: String(p) })} />
            )}
          </>
        )}
      </main>
    </AppShell>
  )
}
