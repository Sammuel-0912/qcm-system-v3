import { useCallback, useEffect, useRef, useState } from 'react'

import { api, type QcResult, type QcView } from '../api/client'
import { AppShell } from '../components/AppShell'
import { EquipLibImport, FilterSelect, Pager } from '../components/EquipLibImport'
import { LoadError } from '../components/LoadError'
import { LevelChip } from '../components/LevelChip'
import { LEVEL_COLORS } from '../constants'

const PAGE_SIZE = 50
const RESULTS: { key: QcResult; label: string; tone: string }[] = [
  { key: 'mismatch', label: '不一致', tone: 'border-red-300 bg-red-50 text-red-700' },
  { key: 'match', label: '一致', tone: 'border-emerald-300 bg-emerald-50 text-emerald-700' },
  { key: 'unreadable', label: '填寫看不懂', tone: 'border-amber-300 bg-amber-50 text-amber-800' },
  { key: 'unfilled', label: '未填', tone: 'border-slate-300 bg-slate-50 text-slate-700' },
  { key: 'unrated', label: '算不出', tone: 'border-slate-300 bg-slate-50 text-slate-700' },
]
const RESULT_OF = Object.fromEntries(RESULTS.map((r) => [r.key, r])) as Record<QcResult, (typeof RESULTS)[number]>
const LEVEL_RULE = [
  { level: 0, text: '小y ≤ 5、大Y ≤ 5' },
  { level: 1, text: '小y ≤ 5、大Y ≥ 6' },
  { level: 2, text: '小y ≥ 6、大Y ≤ 5' },
  { level: 3, text: '小y ≥ 6、大Y ≥ 6' },
]

type Filters = { line: string; unit: string; device: string; level: string; result: string }
const EMPTY: Filters = { line: '', unit: '', device: '', level: '', result: '' }

/** v2.65 起沒有入口（spec §69），保留供日後恢復。品控力模組（v2.36，spec §41）：以偵測度重算品控力等級，檢查盤點表填的對不對 */
export default function EquipQcPage() {
  const [filters, setFilters] = useState<Filters>(EMPTY)
  const [data, setData] = useState<QcView | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const latest = useRef(0)

  const load = useCallback(() => {
    const id = ++latest.current
    api
      .equipQc(filters)
      .then((res) => {
        if (id !== latest.current) return
        setData(res)
        setError('')
      })
      .catch((err) => id === latest.current && setError(err instanceof Error ? err.message : '載入失敗'))
  }, [filters])

  useEffect(() => {
    load()
  }, [load])

  function change(patch: Partial<Filters>) {
    setFilters((f) => {
      const next = { ...f, ...patch }
      if (patch.line !== undefined && patch.line !== f.line) {
        next.unit = ''
        next.device = ''
      }
      return next
    })
    setPage(1)
  }

  const stats = data?.stats
  const rows = data?.rows ?? []
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const filtered = Object.values(filters).some(Boolean)

  return (
    <AppShell title="品控力模組">
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
        {error && <LoadError message={error} onRetry={load} />}
        {data && (
          <EquipLibImport
            kind="qc"
            fileLabel="設備庫盤點"
            plant={data.plant}
            canImport={data.canImport}
            version={data.version}
            history={data.history}
            onImported={load}
          />
        )}

        {stats && data?.options && (
          <>
            {/* 載入失敗時只留篩選列：台數與表格是舊條件的 */}
            <section className={error ? 'hidden' : 'rounded-lg border border-slate-200 bg-white p-4'}>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-base font-semibold text-slate-800">系統算出的品控力等級</h2>
                <span className="text-sm text-slate-500">
                  {stats.devices} 台設備、{stats.rows} 項 KPOV・依小y／大Y 偵測度重算，不採用盤點表填的等級
                </span>
              </div>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {LEVEL_RULE.map(({ level, text }) => {
                    const active = filters.level === String(level)
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={active}
                        onClick={() => change({ level: active ? '' : String(level) })}
                        className={`rounded-lg border border-black/10 px-3 py-2 text-left text-slate-800 ${
                          active ? 'ring-4 ring-sky-300' : 'hover:brightness-95'
                        }`}
                        style={{ backgroundColor: LEVEL_COLORS[level] }}
                      >
                        <div className="text-sm font-medium">Level {level}</div>
                        <div className="text-2xl font-semibold tabular-nums">{stats.levels[String(level)] ?? 0}</div>
                        <div className="whitespace-nowrap text-xs text-slate-600">{text}</div>
                      </button>
                    )
                  })}
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-500">
                偵測度分數越小偵測能力越強，≤ 5 為「高」、≥ 6 為「低」；兩軸組合決定 Level（與總覽象限圖同一套算法）。
                比對時「Level1」「level 1」「L1」視為相同寫法。
              </p>
            </section>

            <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-end gap-3">
                <FilterSelect label="線別" value={filters.line} options={data.options.lines} onChange={(v) => change({ line: v })} />
                <FilterSelect label="製程單元" value={filters.unit} options={data.options.units} onChange={(v) => change({ unit: v })} />
                <FilterSelect label="設備編號" value={filters.device} options={data.options.devices} onChange={(v) => change({ device: v })} />
                <FilterSelect
                  label="系統算出 Level"
                  value={filters.level}
                  options={LEVEL_RULE.map(({ level }) => ({ value: String(level), label: `Level ${level}` }))}
                  onChange={(v) => change({ level: v })}
                />
                <FilterSelect
                  label="比對結果"
                  value={filters.result}
                  options={RESULTS.map((r) => ({ value: r.key, label: r.label }))}
                  onChange={(v) => change({ result: v })}
                />
                {filtered && (
                  <button
                    type="button"
                    onClick={() => change(EMPTY)}
                    className="min-h-9 rounded-md px-3 text-sm text-sky-700 hover:bg-sky-50"
                  >
                    清除篩選
                  </button>
                )}
                {!error && <span className="ml-auto text-sm text-slate-500">{rows.length} 項・不一致排最前面</span>}
              </div>

              <div className={error ? 'hidden' : 'overflow-x-auto'}>
                <table className="w-full min-w-[1040px] text-left text-sm">
                  <thead className="bg-[#1F5C7A] text-white">
                    <tr>
                      {['線別', '設備編號', '設備型號', '製程單元', 'KPOV 編號', 'KPOV', '小y', '大Y', '系統算出', '盤點表填寫', '比對結果'].map((h) => (
                        <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => {
                      const res = RESULT_OF[r.result]
                      return (
                        <tr key={r.rowNo} className={`border-b border-slate-100 ${r.result === 'mismatch' ? 'bg-red-50/60' : ''}`}>
                          <td className="whitespace-nowrap px-3 py-2">{r.line}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.deviceNo}</td>
                          <td className="px-3 py-2">
                            <div className="font-mono text-xs">{r.model}</div>
                            <div className="text-xs text-slate-500">{r.modelDesc}</div>
                          </td>
                          <td className="px-3 py-2">{r.processUnit}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.kpovNo}</td>
                          <td className="px-3 py-2">{r.kpov}</td>
                          <td className="px-3 py-2 tabular-nums">{r.smallY ?? <span className="text-amber-700">{r.smallYRaw ?? '空白'}</span>}</td>
                          <td className="px-3 py-2 tabular-nums">{r.bigY ?? <span className="text-amber-700">{r.bigYRaw ?? '空白'}</span>}</td>
                          <td className="px-3 py-2">
                            <LevelChip level={r.computedLevel} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">{r.filledLevel ?? <span className="text-slate-400">—</span>}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium ${res.tone}`}>
                              {res.label}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={11} className="px-3 py-8 text-center text-slate-500">
                          沒有符合條件的項目
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {!error && <Pager page={page} total={rows.length} size={PAGE_SIZE} onPage={setPage} />}
            </section>
          </>
        )}
      </main>
    </AppShell>
  )
}
