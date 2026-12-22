import { useNavigate } from 'react-router-dom'

import type { AttentionKey, ModuleKpis } from '../api/client'
import { useAuth } from '../auth/AuthContext'

const TOP_LINES = 3

const ITEMS: Record<AttentionKey, { title: string; sub: string; unit: string; to: string; readTo?: string }> = {
  level3New: { title: '新增 Level 3', sub: '近 30 天', unit: '項', to: '/level3' },
  checkWarn: { title: '點檢異常', sub: '本班', unit: '次', to: '/ar/dashboard?status=warn' },
  // 漏點檢：能點檢的人到拍照點檢（看得到哪個時段沒點），只能看的角色到看板
  checkMissed: { title: '漏點檢', sub: '本班', unit: '次', to: '/ar/photo', readTo: '/ar/dashboard' },
  overdue: { title: '8D 逾期', sub: '製程維修，超過預計完成日還沒完成', unit: '件', to: '/process?due=overdue_open' },
}

/** 今日需要關注（v2.41，spec §46）：點線別直接切到那條線的對應頁面 */
export function AttentionPanel({ attention }: { attention: ModuleKpis['attention'] }) {
  const { canWrite, selectDataset } = useAuth()
  const navigate = useNavigate()
  const open = (key: AttentionKey, dataset: string) => {
    selectDataset(dataset)
    navigate(canWrite ? ITEMS[key].to : (ITEMS[key].readTo ?? ITEMS[key].to))
  }
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="attention-title">
      <h2 id="attention-title" className="mb-2 text-xl font-bold">
        今日需要關注
      </h2>
      <ul>
        {attention.map((a) => {
          const item = ITEMS[a.key]
          const more = a.lines.length - TOP_LINES
          return (
            <li key={a.key} className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-4 border-t border-slate-200 py-3">
              <b className={`text-right text-3xl leading-none tabular-nums ${a.total ? 'text-red-700' : 'text-emerald-700'}`}>
                {a.total}
              </b>
              <div>
                <p className="font-semibold">
                  {item.title}
                  <span className="ml-2 text-sm font-normal text-slate-500">{item.sub}</span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                  {a.lines.slice(0, TOP_LINES).map((l) => (
                    <button
                      key={l.dataset}
                      type="button"
                      onClick={() => open(a.key, l.dataset)}
                      title={`看 ${l.dataset} 的${item.title}`}
                      className="whitespace-nowrap rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[#0067A9] hover:border-[#0086DB] hover:bg-sky-100"
                    >
                      {l.dataset}：{l.count} {item.unit} ›
                    </button>
                  ))}
                  {more > 0 && <span className="text-slate-500">還有 {more} 條</span>}
                  {a.total === 0 && <span className="text-slate-500">沒有</span>}
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** 各線資料更新時間（v2.41）：最久沒更新的在前，超過 staleDays 天標紅 */
export function UpdatesPanel({ updates, staleDays }: Pick<ModuleKpis, 'updates' | 'staleDays'>) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="updates-title">
      <h2 id="updates-title" className="mb-2 text-xl font-bold">
        各線資料更新時間
      </h2>
      {updates.length === 0 ? (
        <p className="border-t border-slate-200 py-4 text-sm text-slate-500">還沒有匯入任何線別的資料</p>
      ) : (
        <ul className="max-h-[22rem] overflow-y-auto" tabIndex={updates.length > 7 ? 0 : undefined}>
          {updates.map((u) => (
            <li key={u.dataset} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-slate-200 py-2.5">
              <span className="font-semibold">{u.dataset}</span>
              <span className={`whitespace-nowrap tabular-nums ${u.stale ? 'font-bold text-red-700' : ''}`}>
                {u.date.replace(/-/g, '/')}
                <span className={`ml-2 text-sm font-normal ${u.stale ? 'text-red-700' : 'text-slate-500'}`}>
                  {u.days === 0 ? '今天' : `${u.days} 天前`}
                  {u.stale && '，該更新了'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-sm text-slate-500">超過 {staleDays} 天沒匯入 Excel 會標紅</p>
    </section>
  )
}
