import { useCallback, useEffect, useRef, useState } from 'react'

import { api, type KpivGradeView } from '../api/client'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { LEVEL3_TITLE, Level3Tabs } from '../components/Level3Tabs'
import { EquipLibImport, FilterSelect, Pager } from '../components/EquipLibImport'
import { LoadError } from '../components/LoadError'
import { KpivParamTag } from '../components/KpivParamLevel'

const PAGE_SIZE = 50
// 盤查表「定義」頁（同 spec §39 REQ-KPIV-01）
const GRADES = [
  { grade: 1, risk: '低風險', text: '系統自動設定＋系統自動修改', trace: '可追溯' },
  { grade: 2, risk: '低風險', text: '人工發起＋系統執行修改', trace: '可追溯' },
  { grade: 3, risk: '中風險', text: '人工修改＋系統自動留痕', trace: '可追溯，需確認日誌不可篡改' },
  { grade: 4, risk: '高風險', text: '人工修改＋無系統留痕', trace: '紙質追溯' },
  { grade: 5, risk: '極高風險', text: '人工修改＋無任何記錄', trace: '無法追溯' },
]
const RISK: Record<number, string> = Object.fromEntries(GRADES.map((g) => [g.grade, g.risk]))
const CARD_TONES: Record<number, string> = {
  1: 'bg-[#BFFFDA] border-emerald-300 text-emerald-900',
  2: 'bg-[#C5E8FF] border-sky-300 text-sky-900',
  3: 'bg-[#F3EA96] border-yellow-400 text-yellow-900',
  4: 'bg-[#FFCCFF] border-fuchsia-300 text-fuchsia-900',
  5: 'bg-[#FFCCFF] border-fuchsia-300 text-fuchsia-900',
}

type Filters = { productFactory: string; spu: string; line: string; grade: string }
const EMPTY: Filters = { productFactory: '', spu: '', line: '', grade: '' }

/** 設備參數等級設定（v2.36，spec §41；v2.65 與 Level 3 管理同一頁切換）：KPIV 參數管理分級盤查的 1～5 級 */
export default function EquipKpivPage() {
  const { blank } = useBlank()
  const [filters, setFilters] = useState<Filters>(EMPTY)
  const [data, setData] = useState<KpivGradeView | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [showDefs, setShowDefs] = useState(false)
  const latest = useRef(0)

  const load = useCallback(() => {
    const id = ++latest.current
    api
      .equipKpiv(filters)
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
      // 換產品廠時，SPU 與線別選項會變，清掉避免選到不存在的值
      if (patch.productFactory !== undefined && patch.productFactory !== f.productFactory) {
        next.spu = ''
        next.line = ''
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
    <AppShell title={LEVEL3_TITLE}>
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6">
        <Level3Tabs />
        {error && <LoadError message={error} onRetry={load} />}
        {data && (
          <EquipLibImport
            kind="kpiv"
            fileLabel="KPIV 參數管理分級盤查"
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
                <h2 className="text-base font-semibold text-slate-800">各等級設備台數</h2>
                <span className="text-sm text-slate-500">
                  共 {stats.devices} 台設備、{stats.params} 項參數・一台設備算在它所有參數中最高的一級
                </span>
                <button
                  type="button"
                  onClick={() => setShowDefs((v) => !v)}
                  aria-expanded={showDefs}
                  className="ml-auto min-h-9 rounded-md px-2 text-sm text-sky-700 hover:bg-sky-50"
                >
                  {showDefs ? '收起等級說明' : '等級說明'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {GRADES.map(({ grade, risk }) => {
                  const active = filters.grade === String(grade)
                  return (
                    <button
                      key={grade}
                      type="button"
                      aria-pressed={active}
                      onClick={() => change({ grade: active ? '' : String(grade) })}
                      className={`rounded-lg border px-3 py-2 text-left ${CARD_TONES[grade]} ${
                        active ? 'ring-4 ring-sky-300' : 'hover:brightness-95'
                      }`}
                    >
                      <div className="text-sm font-medium">
                        {grade}級・{risk}
                      </div>
                      <div className="text-2xl font-semibold tabular-nums">
                        {stats.grades[String(grade)] ?? 0}
                        <span className="ml-1 text-sm font-normal">台</span>
                      </div>
                    </button>
                  )
                })}
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
                  <div className="text-sm font-medium">合計</div>
                  <div className="text-2xl font-semibold tabular-nums">
                    {stats.devices}
                    <span className="ml-1 text-sm font-normal">台</span>
                  </div>
                  {stats.ungraded > 0 && <div className="text-xs text-amber-700">其中 {stats.ungraded} 台未判定</div>}
                </div>
              </div>
              {showDefs && (
                <table className="mt-3 w-full text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr>
                      <th className="py-1 pr-3 font-normal">等級</th>
                      <th className="py-1 pr-3 font-normal">定義</th>
                      <th className="py-1 pr-3 font-normal">追溯</th>
                      <th className="py-1 font-normal">風險判定</th>
                    </tr>
                  </thead>
                  <tbody>
                    {GRADES.map((g) => (
                      <tr key={g.grade} className="border-t border-slate-100">
                        <td className="py-1 pr-3">
                          <KpivParamTag level={g.grade} text={`${g.grade}級`} />
                        </td>
                        <td className="py-1 pr-3">{g.text}</td>
                        <td className="py-1 pr-3">{g.trace}</td>
                        <td className="py-1">{g.risk}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-end gap-3">
                <FilterSelect
                  label="產品廠"
                  value={filters.productFactory}
                  options={data.options.productFactories}
                  onChange={(v) => change({ productFactory: v })}
                />
                <FilterSelect label="SPU" value={filters.spu} options={data.options.spus} onChange={(v) => change({ spu: v })} />
                <FilterSelect label="線別" value={filters.line} options={data.options.lines} onChange={(v) => change({ line: v })} />
                <FilterSelect
                  label="設備最高等級"
                  value={filters.grade}
                  options={GRADES.map((g) => ({ value: String(g.grade), label: `${g.grade}級 ${g.risk}` }))}
                  onChange={(v) => change({ grade: v })}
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
                {!error && <span className="ml-auto text-sm text-slate-500">{rows.length} 項參數</span>}
              </div>
              <p className="text-xs text-slate-500">SPU 不分大小寫與簡繁合併（例：COATING／Coating、测试／測試）。</p>

              <div className={error ? 'hidden' : 'overflow-x-auto'}>
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead className="bg-[#1F5C7A] text-white">
                    <tr>
                      {['產品廠', '線別', 'SPU', '站別', '設備名稱', '設備編號', 'KPIV 參數', '風險等級', '設備最高等級', 'Remark'].map((h) => (
                        <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.rowNo} className="border-b border-slate-100 align-top">
                        <td className="px-3 py-2">{r.productFactory}</td>
                        <td className="whitespace-nowrap px-3 py-2">{r.line}</td>
                        <td className="px-3 py-2">{r.spu}</td>
                        <td className="px-3 py-2">{r.station}</td>
                        <td className="px-3 py-2">{r.deviceName}</td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.deviceNo ?? '—'}</td>
                        <td className="px-3 py-2">{r.param}</td>
                        <td className="px-3 py-2">
                          <KpivParamTag
                            level={r.grade}
                            text={r.grade === null ? '未判定' : `${r.grade}級 ${RISK[r.grade]}`}
                          />
                          {r.grade === null && r.gradeText && <div className="mt-1 text-xs text-slate-500">原文：{r.gradeText}</div>}
                        </td>
                        <td className="px-3 py-2">
                          <KpivParamTag level={r.deviceGrade} text={r.deviceGrade === null ? '未判定' : `${r.deviceGrade}級`} />
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600">{r.remark}</td>
                      </tr>
                    ))}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={10} className="px-3 py-8 text-center text-slate-500">
                          {blank ? NO_DATA : '沒有符合條件的參數'}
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
