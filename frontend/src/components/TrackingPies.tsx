import type { FilteredPaged, ListFilter } from '../api/client'
import { arc, SLICES } from './DueTracking'

type Slice = {
  key: string
  label: string
  value: number
  color: string
  active?: boolean
  onClick?: () => void
}

const R = 52
const STROKE = 22

function PieCard({ title, hint, center, centerLabel, slices }: { title: string; hint: string; center: string; centerLabel: string; slices: Slice[] }) {
  const shown = slices.filter((s) => s.value > 0)
  const total = shown.reduce((sum, s) => sum + s.value, 0)
  const picking = slices.some((s) => s.active)
  let angle = 0
  return (
    <section aria-label={title} className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-base font-semibold text-slate-900" title={hint}>
        {title}
      </h3>
      <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
        <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0" role="img" aria-label={`${title}圓餅圖`}>
          {total === 0 && <circle cx="70" cy="70" r={R} fill="none" stroke="#e2e8f0" strokeWidth={STROKE} />}
          {shown.map((s) => {
            const start = angle
            angle += (s.value / total) * Math.PI * 2
            const props = {
              fill: 'none',
              stroke: s.color,
              strokeWidth: STROKE,
              opacity: picking && !s.active ? 0.3 : 1,
              className: s.onClick ? 'cursor-pointer' : undefined,
              onClick: s.onClick,
            }
            const tip = <title>{`${s.label}：${s.value} 筆（${((s.value / total) * 100).toFixed(1)}%）`}</title>
            // 只有一塊時 arc 起訖重疊畫不出來，改畫整圈
            return shown.length === 1 ? (
              <circle key={s.key} cx="70" cy="70" r={R} {...props}>
                {tip}
              </circle>
            ) : (
              <path key={s.key} d={arc(70, 70, R, start, angle)} {...props}>
                {tip}
              </path>
            )
          })}
          <text x="70" y="72" textAnchor="middle" className="fill-slate-900 text-[21px] font-semibold tabular-nums">
            {center}
          </text>
          <text x="70" y="88" textAnchor="middle" className="fill-slate-600 text-[11px]">
            {centerLabel}
          </text>
        </svg>
        <ul className="w-full min-w-0 flex-1 text-sm">
          {slices.map((s) => {
            const row = (
              <>
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                <b className="tabular-nums">{s.value}</b>
              </>
            )
            const layout = 'flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-slate-800'
            return (
              <li key={s.key} title={s.label}>
                {s.onClick ? (
                  <button type="button" onClick={s.onClick} aria-pressed={!!s.active} className={`${layout} ${s.active ? 'bg-slate-200 font-medium' : 'hover:bg-slate-100'}`}>
                    {row}
                  </button>
                ) : (
                  <div className={layout}>{row}</div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

const KPOV_COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9']
const OTHER_COLOR = '#94a3b8'

/** 製程風險管理／客訴案件管理上方三個圓餅（v2.45，spec §50）：完成率（結案率）、逾期、KPOV 分布；點逾期或 KPOV 的一塊即篩選清單，再點一次取消。 */
export function TrackingPies({
  data,
  filter,
  onChange,
  rateText,
  countLabel,
}: {
  data: FilteredPaged<unknown>
  filter: ListFilter
  onChange: (next: ListFilter) => void
  rateText: { title: string; hint: string; done: string; open: string }
  /** 例：維修筆數、客訴筆數 */
  countLabel: string
}) {
  const { rate, dueStats, kpovStats } = data
  const top = kpovStats.slice(0, KPOV_COLORS.length)
  const rest = kpovStats.slice(KPOV_COLORS.length)
  const groups = top.map((k, i) => ({ ...k, color: KPOV_COLORS[i] }))
  if (rest.length) {
    groups.push({
      name: `其他 ${rest.length} 種`,
      count: rest.reduce((sum, k) => sum + k.count, 0),
      nos: rest.flatMap((k) => k.nos),
      color: OTHER_COLOR,
    })
  }
  const overdue = filter.due === 'overdue' || filter.due === 'overdue_open'

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <PieCard
        title={rateText.title}
        hint={rateText.hint}
        center={rate.total ? `${((rate.done / rate.total) * 100).toFixed(1)}%` : '—'}
        centerLabel={rateText.title}
        slices={[
          { key: 'done', label: rateText.done, value: rate.done, color: '#059669' },
          { key: 'open', label: rateText.open, value: rate.total - rate.done, color: '#cbd5e1' },
        ]}
      />
      <PieCard
        title="逾期"
        hint="實際完成晚於預計，或未完成且預計日已過；準時完成的不列入"
        center={String(dueStats.overdue)}
        centerLabel="逾期"
        slices={SLICES.map((s) => ({
          key: s.key,
          label: s.key === 'planned' ? '未到期' : s.label,
          value: dueStats[s.key],
          color: s.color,
          active: filter.due === s.key || (overdue && s.key !== 'planned'),
          onClick: () => onChange({ ...filter, due: filter.due === s.key ? '' : s.key }),
        }))}
      />
      <PieCard
        title="KPOV 分布"
        hint={`${countLabel}依 KPOV 名稱統計`}
        center={String(kpovStats.reduce((sum, k) => sum + k.count, 0))}
        centerLabel={countLabel}
        slices={groups.map((k) => {
          const active = k.nos.length > 0 && k.nos.every((no) => filter.kpovs.includes(no))
          return {
            key: k.name,
            label: k.name,
            value: k.count,
            color: k.color,
            active,
            onClick: k.nos.length ? () => onChange({ ...filter, kpovs: active ? [] : k.nos }) : undefined,
          }
        })}
      />
    </div>
  )
}
