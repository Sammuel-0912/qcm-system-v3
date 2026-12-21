import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { api, type ExecChild, type ExecMetrics, type ExecPeriod, type ExecSummary } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { AppShell } from '../components/AppShell'
import { LEVEL_COLORS, LEVEL_STROKES } from '../constants'

const PERIODS: { value: ExecPeriod; label: string; prev: string }[] = [
  { value: 1, label: '月', prev: '上月' },
  { value: 3, label: '季', prev: '上季' },
  { value: 12, label: '年', prev: '去年同期' },
]
const BAD = '#DC2626'
const BLUE = '#0086DB'

const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(digits)}%`)

/** 比上期：higherIsBad＝數字變大是變差（紅）；null＝中性 */
function Delta({ cur, prev, unit = '', ratio = false, higherIsBad }: {
  cur: number | null
  prev: number | null
  unit?: string
  ratio?: boolean
  higherIsBad: boolean | null
}) {
  if (cur === null || prev === null) return <span className="text-slate-400">—</span>
  const diff = cur - prev
  if (Math.abs(diff) < 1e-9) return <span className="text-slate-400">持平</span>
  const worse = higherIsBad === null ? null : higherIsBad ? diff > 0 : diff < 0
  const color = worse === null ? 'text-slate-500' : worse ? 'text-red-600' : 'text-green-600'
  const text = ratio ? `${Math.abs(diff * 100).toFixed(1)} 個百分點` : `${Math.abs(diff)}${unit}`
  return (
    <span className={color}>
      {diff > 0 ? '▲' : '▼'} {text}
    </span>
  )
}

function Card({ title, value, sub, delta, alert }: { title: string; value: string; sub?: string; delta: React.ReactNode; alert?: boolean }) {
  return (
    <div className={`rounded-xl border bg-white p-4 shadow-sm ${alert ? 'border-red-300' : 'border-slate-200'}`}>
      <h3 className="text-xs font-medium text-slate-500">{title}</h3>
      <div className={`mt-1 text-2xl font-bold ${alert ? 'text-red-600' : 'text-slate-900'}`}>{value}</div>
      <div className="h-4 text-xs text-slate-500">{sub}</div>
      <div className="mt-1 text-xs">{delta}</div>
    </div>
  )
}

type SortKey = 'key' | 'kpovTotal' | 'l3' | 'risk' | 'newHigh' | 'improved' | 'improveRate' | 'd8Overdue'
const SORTERS: Record<SortKey, (m: ExecMetrics) => number> = {
  key: () => 0,
  kpovTotal: (m) => m.kpovTotal,
  l3: (m) => m.levels[3],
  risk: (m) => m.risk ?? -1,
  newHigh: (m) => m.newHigh,
  improved: (m) => m.improved,
  improveRate: (m) => m.improveRate ?? -1,
  d8Overdue: (m) => m.d8Overdue,
}

/**
 * 管理層看板（v2.39，spec §44）：全公司 → 廠區 → 產品廠 → 線別。
 * 指標卡比上期、各單位 Level 分布（100% 堆疊柱＋目標線）、近 12 個月趨勢、排名表；
 * 線別是最後一層，細節連到原有頁面。
 */
export default function ExecBoardPage() {
  const navigate = useNavigate()
  const { datasets, selectDataset } = useAuth()
  const [path, setPath] = useState<string[]>([])
  const [period, setPeriod] = useState<ExecPeriod>(1)
  const [data, setData] = useState<ExecSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'risk', dir: -1 })

  useEffect(() => {
    let alive = true
    setError(null)
    api
      .execSummary(path.join('/'), period)
      .then((d) => {
        if (!alive) return
        setData(d)
        setSelected((s) => (s && d.children.some((c) => c.key === s && !c.off) ? s : null))
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : '載入失敗'))
    return () => {
      alive = false
    }
  }, [path, period])

  const prevLabel = PERIODS.find((p) => p.value === period)!.prev
  const live = useMemo(() => (data ? data.children.filter((c) => !c.off && c.current) : []), [data])
  const ranked = useMemo(() => {
    const rows = data ? [...data.children] : []
    return rows.sort((a, b) => {
      if (a.off !== b.off) return a.off ? 1 : -1
      if (sort.key === 'key' || !a.current || !b.current) return a.key.localeCompare(b.key) * (sort.key === 'key' ? sort.dir : 1)
      return (SORTERS[sort.key](a.current) - SORTERS[sort.key](b.current)) * sort.dir
    })
  }, [data, sort])

  const drill = (key: string) => {
    setSelected(null)
    setPath((p) => [...p, key])
  }
  const openLine = (to: string) => {
    if (data?.dataset && datasets.some((d) => d.key === data.dataset)) selectDataset(data.dataset)
    navigate(to)
  }

  const periodToggle = (
    <div role="radiogroup" aria-label="期間" className="inline-flex shrink-0 overflow-hidden rounded-md border border-slate-300">
      {PERIODS.map((p) => (
        <button
          key={p.value}
          role="radio"
          aria-checked={period === p.value}
          onClick={() => setPeriod(p.value)}
          className={`px-3 py-1.5 text-sm ${period === p.value ? 'bg-[#0086DB] text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
        >
          {p.label}
        </button>
      ))}
    </div>
  )

  const crumbs = ['全公司', ...path]
  const crumbLevel = ['', '廠區', '產品廠', '線別']
  const cur = data?.current
  const prev = data?.previous
  const target = data?.target ?? 0.2

  const barRows = [...live]
    .sort((a, b) => (b.current!.risk ?? -1) - (a.current!.risk ?? -1))
    .map((c) => {
      const m = c.current!
      const rated = m.rated || 1
      return { key: c.key, risk: m.risk, l0: m.levels[0] / rated, l1: m.levels[1] / rated, l2: m.levels[2] / rated, l3: m.levels[3] / rated, raw: m.levels }
    })
  const trendKey = selected ?? null
  const trendPoints = data ? (trendKey ? data.trend.children[trendKey] ?? [] : data.trend.total) : []
  const trendRows = data ? data.trend.months.map((m, i) => ({ month: m.slice(2).replace('-', '/'), ...trendPoints[i] })) : []
  const trendTitle = trendKey ?? (path.length ? crumbs[crumbs.length - 1] : '全公司（合計）')

  return (
    <AppShell title="管理層看板" hideDataset>
      <main className="mx-auto max-w-7xl space-y-4 px-6 py-6">
        <nav aria-label="層級" className="flex flex-wrap items-center gap-1.5 text-sm">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-slate-300">›</span>}
              <button
                onClick={() => {
                  setSelected(null)
                  setPath(path.slice(0, i))
                }}
                aria-current={i === crumbs.length - 1 ? 'page' : undefined}
                className={`rounded px-1.5 py-0.5 ${i === crumbs.length - 1 ? 'font-semibold text-slate-900' : 'text-[#0086DB] hover:bg-sky-50'}`}
              >
                {c}
                {i > 0 && <small className="ml-1 font-normal text-slate-400">{crumbLevel[i]}</small>}
              </button>
            </span>
          ))}
          <span className="ml-auto flex items-center gap-3">
            {data && (
              <span className="hidden text-xs text-slate-400 sm:inline">
                {data.range.start} ～ {data.asOf}・{data.lineCount} 條線
              </span>
            )}
            {periodToggle}
          </span>
        </nav>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!data && !error && <p className="py-10 text-center text-sm text-slate-500">載入中…</p>}

        {data && cur && prev && (
          <>
            <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <Card title="KPOV 總項數" value={cur.kpovTotal.toLocaleString()} delta={<>比{prevLabel} <Delta cur={cur.kpovTotal} prev={prev.kpovTotal} unit=" 項" higherIsBad={null} /></>} />
              <Card
                title="風險佔比（Level 2＋3）"
                value={pct(cur.risk)}
                sub={`目標 ≤ ${pct(target, 0)}`}
                alert={cur.risk !== null && cur.risk > target}
                delta={<>比{prevLabel} <Delta cur={cur.risk} prev={prev.risk} ratio higherIsBad /></>}
              />
              <Card title="Level 3 項數" value={String(cur.levels[3])} delta={<>比{prevLabel} <Delta cur={cur.levels[3]} prev={prev.levels[3]} unit=" 項" higherIsBad /></>} />
              <Card title="本期新增高風險" value={String(cur.newHigh)} delta={<>比{prevLabel} <Delta cur={cur.newHigh} prev={prev.newHigh} unit=" 項" higherIsBad /></>} />
              <Card
                title="已改善"
                value={String(cur.improved)}
                sub={`改善率 ${pct(cur.improveRate, 0)}`}
                delta={<>比{prevLabel} <Delta cur={cur.improved} prev={prev.improved} unit=" 項" higherIsBad={false} /></>}
              />
              <Card
                title="8D 完成率"
                value={pct(cur.d8Rate, 0)}
                sub={`逾期 ${cur.d8Overdue} 筆`}
                alert={cur.d8Overdue > 0 && (cur.d8Rate ?? 1) < 0.8}
                delta={<>比{prevLabel} <Delta cur={cur.d8Rate} prev={prev.d8Rate} ratio higherIsBad={false} /></>}
              />
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
              {data.level === 'line' ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h2 className="font-semibold text-slate-800">{path.join(' / ')} 的等級分布</h2>
                  <p className="mb-3 text-xs text-slate-500">線別是管理層看板的最後一層，站別與設備的細節請到原有頁面看。</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {cur.levels.map((v, i) => (
                      <div key={i} className="rounded-lg border p-3" style={{ background: LEVEL_COLORS[i], borderColor: LEVEL_STROKES[i] }}>
                        <span className="text-xs text-slate-600">Level {i}</span>
                        <b className="block text-2xl text-slate-900">{v}</b>
                        <small className="text-xs">
                          比{prevLabel} <Delta cur={v} prev={prev.levels[i]} unit=" 項" higherIsBad={i >= 2 ? true : null} />
                        </small>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex h-7 overflow-hidden rounded-md text-xs">
                    {cur.levels.map((v, i) =>
                      v ? (
                        <div key={i} title={`Level ${i}：${v} 項`} className="flex items-center justify-center overflow-hidden whitespace-nowrap text-slate-700" style={{ width: `${(v / (cur.rated || 1)) * 100}%`, background: LEVEL_COLORS[i] }}>
                          L{i} {v}
                        </div>
                      ) : null,
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 text-sm">
                    {[
                      ['/quality', '到總覽'],
                      ['/process', '到製程風險管理'],
                      ['/level3', '到 Level 3 管理'],
                    ].map(([to, label]) => (
                      <button key={to} onClick={() => openLine(to)} className="rounded-md border border-slate-300 px-3 py-1.5 text-slate-700 hover:border-[#0086DB] hover:text-[#0086DB]">
                        {label} ›
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h2 className="font-semibold text-slate-800">各{data.childLevelLabel}等級分布比較</h2>
                  <p className="mb-2 text-xs text-slate-500">依風險佔比由高到低；點柱子看右邊趨勢，按排名表的「往下看」或雙擊柱子進入下一層。紅色虛線為目標 {pct(target, 0)}。</p>
                  {barRows.length === 0 ? (
                    <p className="py-10 text-center text-sm text-slate-400">這一層還沒有導入的資料</p>
                  ) : (
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={barRows} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barCategoryGap="25%" maxBarSize={110}>
                          <CartesianGrid vertical={false} stroke="#EEF2F6" />
                          <XAxis dataKey="key" tick={{ fontSize: 12 }} />
                          <YAxis domain={[0, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11 }} />
                          <Tooltip
                            formatter={(v: number, name: string, item) => {
                              const lv = Number(String(name).slice(-1))
                              return [`${item.payload.raw[lv]} 項（${pct(v)}）`, `Level ${lv}`]
                            }}
                          />
                          {[3, 2, 1, 0].map((lv) => (
                            <Bar isAnimationActive={false}
                              key={lv}
                              dataKey={`l${lv}`}
                              name={`Level ${lv}`}
                              stackId="a"
                              fill={LEVEL_COLORS[lv]}
                              stroke={LEVEL_STROKES[lv]}
                              strokeWidth={0.5}
                              cursor="pointer"
                              onClick={(d: { key: string }) => setSelected((s) => (s === d.key ? null : d.key))}
                              onDoubleClick={(d: { key: string }) => drill(d.key)}
                            >
                              {barRows.map((r) => (
                                <Cell key={r.key} fillOpacity={selected && selected !== r.key ? 0.35 : 1} />
                              ))}
                            </Bar>
                          ))}
                          <ReferenceLine y={target} stroke={BAD} strokeDasharray="5 4" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h2 className="font-semibold text-slate-800">{trendTitle} 近 12 個月趨勢</h2>
                <p className="mb-2 text-xs text-slate-500">
                  {selected ? (
                    <>
                      再點一次同一根柱子或
                      <button onClick={() => setSelected(null)} className="mx-1 text-[#0086DB] underline">
                        取消選取
                      </button>
                      回到合計
                    </>
                  ) : data.level === 'line' ? (
                    '這條線自己的趨勢'
                  ) : (
                    '點左邊柱子或排名表的一列，可換成單一單位'
                  )}
                </p>
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trendRows} margin={{ top: 6, right: 8, left: -8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#EEF2F6" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11 }} domain={[0, (max: number) => Math.max(max, target) * 1.15]} />
                      <Tooltip formatter={(v: number) => [pct(v), '風險佔比']} />
                      <ReferenceLine y={target} stroke={BAD} strokeDasharray="5 4" />
                      <Line isAnimationActive={false} type="monotone" dataKey="risk" name="風險佔比" stroke={BLUE} strokeWidth={2} dot={{ r: 2 }} connectNulls />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-2 h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendRows} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="#EEF2F6" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar isAnimationActive={false} dataKey="newHigh" name="新增高風險" fill={LEVEL_COLORS[3]} stroke={LEVEL_STROKES[3]} />
                      <Bar isAnimationActive={false} dataKey="improved" name="已改善" fill={LEVEL_COLORS[0]} stroke={LEVEL_STROKES[0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            {data.level !== 'line' && (
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <h2 className="font-semibold text-slate-800">{data.childLevelLabel}排名</h2>
                <p className="mb-2 text-xs text-slate-500">
                  點欄位名稱排序；紅字代表風險佔比超過目標、改善率低於這一層的八成，或 8D 有逾期。點一列等於點柱子。
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[44rem] text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                        {(
                          [
                            ['key', data.childLevelLabel ?? ''],
                            ['kpovTotal', 'KPOV 數'],
                            ['l3', 'Level 3'],
                            ['risk', '風險佔比'],
                            ['newHigh', '新增高風險'],
                            ['improved', '已改善'],
                            ['improveRate', '改善率'],
                            ['d8Overdue', '8D 逾期'],
                          ] as [SortKey, string][]
                        ).map(([k, label]) => (
                          <th key={k} className="py-2 pr-3 font-medium">
                            <button
                              onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? ((-s.dir) as 1 | -1) : k === 'key' ? 1 : -1 }))}
                              className={sort.key === k ? 'font-semibold text-slate-900' : 'hover:text-slate-800'}
                            >
                              {label}
                              {sort.key === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
                            </button>
                          </th>
                        ))}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {ranked.map((c: ExecChild) =>
                        c.off || !c.current ? (
                          <tr key={c.key} className="border-b border-slate-100 text-slate-400">
                            <td className="py-2 pr-3 font-semibold">{c.key}</td>
                            <td colSpan={8} className="py-2 text-xs">尚未導入系統</td>
                          </tr>
                        ) : (
                          <tr
                            key={c.key}
                            onClick={() => setSelected((s) => (s === c.key ? null : c.key))}
                            className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${selected === c.key ? 'bg-sky-50' : ''}`}
                          >
                            <td className="py-2 pr-3 font-semibold">{c.key}</td>
                            <td className="py-2 pr-3">{c.current.kpovTotal}</td>
                            <td className="py-2 pr-3">{c.current.levels[3]}</td>
                            <td className={`py-2 pr-3 ${c.current.risk !== null && c.current.risk > target ? 'font-semibold text-red-600' : ''}`}>{pct(c.current.risk)}</td>
                            <td className="py-2 pr-3">{c.current.newHigh}</td>
                            <td className="py-2 pr-3">{c.current.improved}</td>
                            <td
                              className={`py-2 pr-3 ${
                                c.current.improveRate !== null && cur.improveRate !== null && c.current.improveRate < cur.improveRate * 0.8
                                  ? 'font-semibold text-red-600'
                                  : ''
                              }`}
                            >
                              {pct(c.current.improveRate, 0)}
                            </td>
                            <td className={`py-2 pr-3 ${c.current.d8Overdue > 0 ? 'font-semibold text-red-600' : ''}`}>{c.current.d8Overdue}</td>
                            <td className="py-2 text-right">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  drill(c.key)
                                }}
                                className="whitespace-nowrap rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:border-[#0086DB] hover:text-[#0086DB]"
                              >
                                往下看 ›
                              </button>
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
              <summary className="cursor-pointer font-semibold text-slate-800">指標算法</summary>
              <dl className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-[8rem_1fr]">
                <dt className="font-medium">風險佔比</dt>
                <dd>期末 Level 2＋Level 3 項數 ÷ 已評等級的 KPOV 項數；Level 與總覽同一套算法。目標 ≤ {pct(target, 0)}。</dd>
                <dt className="font-medium">新增高風險</dt>
                <dd>期間內生效、使 KPOV×設備從 Level 0／1 變成 Level 2／3 的等級異動數。</dd>
                <dt className="font-medium">已改善</dt>
                <dd>期間內從 Level 2／3 降到 Level 0／1 的數量；改善率＝已改善 ÷（期初高風險＋新增高風險）。</dd>
                <dt className="font-medium">8D 完成率</dt>
                <dd>期間內預計完成（且已到期）的 8D 中，已填實際完成時間的比例；逾期＝其中已過預計完成日但還沒完成的筆數。</dd>
                <dt className="font-medium">比上期</dt>
                <dd>月比上個月、季比上一季、年比去年同期。紅色代表變差、綠色代表變好。</dd>
              </dl>
              <p className="mt-2 text-xs text-slate-400">
                期間依廠區當地日期，從當月（季、年）第一天到今天；尚未導入的廠區不計入。需要看站別、設備細節請到
                <Link to="/quality" className="mx-1 text-[#0086DB] underline">
                  製程線別品控力
                </Link>
                。
              </p>
            </details>
          </>
        )}
      </main>
    </AppShell>
  )
}
