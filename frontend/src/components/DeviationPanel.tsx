import type { ReactNode } from 'react'
import type { ChangeKind, ChangeWindow, LevelChangeItem, LevelChangesResponse, LevelCounts } from '../api/client'
import { LevelBubbleChart } from './LevelBubbleChart'
import { LevelChange } from './LevelChip'
import { MeasureTable } from './MeasureTable'

type Props = {
  data: LevelChangesResponse | null
  /** 期間由上方篩選列的天／週／月／年決定，這裡只顯示說明 */
  window: ChangeWindow
  kind: ChangeKind
  onKindChange: (kind: ChangeKind) => void
  onPageChange: (page: number) => void
  /** 點列開明細側欄（8D 明細／等級歷程） */
  onOpen: (row: LevelChangeItem) => void
  /** 氣泡圖用：現在與期間第一天的各 Level KPOV 數（象限圖同一份） */
  levels: { now: LevelCounts; start: LevelCounts | null } | null
  /** 沒有高風險時改列出的已改善清單（kind 為 escalated 且高風險 0 筆時才會給，第 1 頁） */
  improved: LevelChangesResponse | null
  /** 面板最下方的附加區塊（Level 3 待處理） */
  footer?: ReactNode
}

/** 沒有高風險時，已改善清單只先列幾筆，其餘點「看全部」切到完整表格 */
const IMPROVED_PREVIEW = 3

const WINDOW_HINT: Record<ChangeWindow, string> = {
  day: '近 1 天',
  week: '近 7 天',
  month: '近 30 天',
  year: '近 365 天',
}

export function DeviationPanel({
  data,
  window,
  kind,
  onKindChange,
  onPageChange,
  onOpen,
  levels,
  improved,
  footer,
}: Props) {
  const windowHint = WINDOW_HINT[window]
  // 選「高風險」但期間內一筆都沒有：放大氣泡圖，下面改列已改善清單，避免只剩一句空白說明
  const noEscalated = kind === 'escalated' && data !== null && data.counts.escalated === 0
  const cards: { value: ChangeKind; label: string; tone: string; active: string }[] = [
    {
      value: 'escalated',
      label: '高風險',
      tone: 'border-red-200 bg-red-50 text-red-700',
      active: 'ring-2 ring-red-500',
    },
    {
      value: 'improved',
      label: '已改善',
      tone: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      active: 'ring-2 ring-emerald-500',
    },
  ]

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-semibold text-slate-800">等級異動總覽</h2>
        <span className="text-sm text-slate-500">{windowHint}</span>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3">
        {cards.map((card) => (
          <button
            key={card.value}
            type="button"
            aria-pressed={kind === card.value}
            onClick={() => onKindChange(card.value)}
            className={`rounded-lg border p-3 text-left transition hover:brightness-95 ${card.tone} ${
              kind === card.value ? card.active : ''
            }`}
          >
            <div className="text-2xl font-bold">{data ? data.counts[card.value] : '—'}</div>
            <div className="text-xs underline underline-offset-2">
              {card.label}
              <span className="ml-1 opacity-70">· {windowHint}</span>
            </div>
          </button>
        ))}
      </div>

      {levels && (
        <div className="mb-3">
          <LevelBubbleChart now={levels.now} start={levels.start} startLabel={windowHint} compact={!noEscalated} />
        </div>
      )}

      {noEscalated ? (
        <div className="mb-3 rounded-lg border border-slate-200 p-4">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
            <h3 className="text-sm font-semibold text-slate-800">{windowHint}已改善</h3>
            <span className="text-xs text-slate-500">{windowHint}沒有高風險的項目</span>
          </div>
          {!improved ? (
            <p className="py-3 text-sm text-slate-500">載入中…</p>
          ) : improved.items.length === 0 ? (
            <p className="py-3 text-sm text-slate-500">{windowHint}也沒有改善的項目。</p>
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {improved.items.slice(0, IMPROVED_PREVIEW).map((row, n) => {
                  const openable = row.repairId !== null || row.complaintId !== null
                  const body = (
                    <>
                      <span className="min-w-0">
                        <span className="block truncate">{row.station ?? '—'}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {[row.kpovNo, row.kpovName].filter(Boolean).join(' ') || '—'}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-0.5">
                        <LevelChange before={row.levelChanged?.before ?? null} after={row.levelChanged?.after ?? null} />
                        <span className="text-xs tabular-nums text-slate-500">{row.effectiveAt.slice(0, 10)}</span>
                      </span>
                    </>
                  )
                  const cls = 'flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm text-slate-700'
                  return (
                    <li key={`${row.kpovNo}-${row.effectiveAt}-${n}`}>
                      {openable ? (
                        <button type="button" onClick={() => onOpen(row)} className={`${cls} hover:bg-slate-50`}>
                          {body}
                        </button>
                      ) : (
                        <div className={cls}>{body}</div>
                      )}
                    </li>
                  )
                })}
              </ul>
              {improved.total > IMPROVED_PREVIEW && (
                <button
                  type="button"
                  onClick={() => onKindChange('improved')}
                  className="mt-1 min-h-9 text-xs text-sky-700 underline-offset-2 hover:underline"
                >
                  看全部 {improved.total} 項已改善 →
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="mb-3">
          <MeasureTable
            data={data}
            onPageChange={onPageChange}
            onOpen={onOpen}
            emptyText={`${windowHint}沒有${kind === 'escalated' ? '高風險' : '改善'}的項目。`}
          />
        </div>
      )}

      {footer}
    </div>
  )
}
