import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import { api, type FilteredPaged, type ListFilter, type RepairRow } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { NO_DATA, useBlank } from '../blank'
import { AppShell } from '../components/AppShell'
import { EMPTY_FILTER, ListFilterBar, DueBadge } from '../components/DueTracking'
import { LoadError } from '../components/LoadError'
import { LevelChange } from '../components/LevelChip'
import { Pager } from '../components/ListToolbar'
import { RecordCreateForm } from '../components/RecordCreateForm'
import { RecordDetailDrawer, type RecordTarget } from '../components/RecordDetailDrawer'
import { OriginTags, SourceBanner } from '../components/RecordSource'
import { TrackingPies } from '../components/TrackingPies'
import { NEW_MODEL_RISK } from '../modules'
import { recordDate, recordTime } from '../utils/datetime'

// 測試時間是實際時刻（UTC 儲存），要轉本地時間；不可直接截字串（spec REQ-CHK-07）
function stamp(value: string | null) {
  return value ? recordTime(value).slice(0, 16) : '—'
}

/**
 * 製程風險管理：修護報表的維修紀錄；點列開 8D 明細／等級歷程。
 * 上方為完成率、逾期、KPOV 分布三個圓餅，下方一列篩選（機種、站別、KPOV、完成期限；spec §17、§50）。
 */
export default function ProcessPage() {
  // 從模塊頁「8D 逾期」點進來時先篩出逾期且未完成（v2.41）
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<ListFilter>(() =>
    params.get('due') === 'overdue_open' ? { ...EMPTY_FILTER, due: 'overdue_open' } : EMPTY_FILTER,
  )
  const [page, setPage] = useState(1)
  const [data, setData] = useState<FilteredPaged<RepairRow> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<RecordTarget | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [creating, setCreating] = useState(false)
  // 管理層只能看（v2.39）：不顯示新增按鈕
  const { canWrite } = useAuth()
  const { blank, off } = useBlank()

  // 錯誤到下一次成功才清掉：失敗後舊條件的資料一直隱藏
  useEffect(() => {
    let alive = true // 晚到的舊回應不可蓋掉新條件的結果
    api
      .repairs(filter, page)
      .then((d) => {
        if (!alive) return
        setData(d)
        setError(null)
      })
      .catch((err) => alive && setError(err instanceof Error ? err.message : '載入失敗'))
    return () => {
      alive = false
    }
  }, [filter, page, reload])

  const changeFilter = (next: ListFilter) => {
    setFilter(next)
    setPage(1)
  }

  return (
    <AppShell
      title={blank ? NEW_MODEL_RISK : '製程風險管理'}
      actions={
        <>
          {!error && data && data.total > 0 && (
            <a
              href={api.recordsExportUrl('repair', filter)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              下載 Excel
            </a>
          )}
          {canWrite && (
            <button
              {...off}
              onClick={() => setCreating(true)}
              className="rounded-md bg-[#0086DB] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#0072BB] disabled:cursor-not-allowed disabled:opacity-50"
            >
              ＋ 新增維修紀錄
            </button>
          )}
        </>
      }
    >
      <main className="mx-auto max-w-7xl space-y-4 px-6 py-6">
        {!error && data && (
          <TrackingPies
            data={data}
            filter={filter}
            onChange={changeFilter}
            rateText={{ title: '完成率', hint: '已完成＝8D 有實際完成日期', done: '已完成', open: '未完成' }}
            countLabel="維修筆數"
          />
        )}
        <ListFilterBar value={filter} onChange={changeFilter} options={data?.options} groupLabel="機種" />
        <SourceBanner counts={error ? undefined : data?.sourceCounts} filter={filter} onChange={changeFilter} />
        {error && <LoadError message={error} onRetry={() => setReload((n) => n + 1)} />}
        {notice && (
          <div className="flex items-start justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="text-emerald-600 hover:text-emerald-900" aria-label="關閉提示">
              ✕
            </button>
          </div>
        )}

        <div className={error ? 'hidden' : 'overflow-x-auto rounded-lg border border-slate-200 bg-white'}>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-700 text-xs text-white">
              <tr>
                {['測試時間', '序號', '機種', '線別', '站別', '設備ID', 'KPOV', '產品不良描述', '緊急措施', '長期措施（改善措施）', '改善時間', 'Level 基準→現況'].map(
                  (h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setDetail({ repairId: r.id, kpovNo: r.kpovNo, equipmentCode: r.equipmentCode })}
                  title="點擊查看 8D 明細與等級歷程"
                  className="cursor-pointer border-b border-slate-100 align-top hover:bg-slate-50"
                >
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{stamp(r.testedAt)}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.serialNo}
                    <OriginTags origin={r.origin} pending={r.pending} />
                  </td>
                  <td className="px-3 py-2 text-xs">{r.productModel}</td>
                  <td className="px-3 py-2 text-xs">{r.line}</td>
                  <td className="px-3 py-2">{r.station}</td>
                  <td className="px-3 py-2 font-mono text-xs">{r.equipmentCode}</td>
                  <td className="px-3 py-2">
                    <span className="block">{r.kpovName ?? '—'}</span>
                    <span className="font-mono text-xs text-slate-400">{r.kpovNo}</span>
                  </td>
                  <td className="max-w-xs px-3 py-2 text-xs">{r.defectDesc}</td>
                  <td className="max-w-xs px-3 py-2 text-xs">
                    <span className="whitespace-pre-line">{r.emergencyMeasure ?? '—'}</span>
                    {r.emergencyMeasureAt && (
                      <span className="mt-0.5 block tabular-nums text-red-600">{recordDate(r.emergencyMeasureAt)}</span>
                    )}
                  </td>
                  <td className="max-w-xs px-3 py-2 text-xs">{r.improvement ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">
                    {recordDate(r.improvedAt) ?? '—'}
                    {r.improvePlanned && (
                      <span className="mt-0.5 block w-fit rounded border border-dashed border-emerald-400 px-1 text-[10px] text-emerald-700">
                        預計改善
                      </span>
                    )}
                    <DueBadge due={r.due} />
                  </td>
                  <td className="px-3 py-2">
                    <LevelChange before={r.levelBefore} after={r.levelAfter} />
                  </td>
                </tr>
              ))}
              {data && data.items.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-400">
                    {blank ? NO_DATA : '沒有符合的維修紀錄'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!error && data && data.total > 0 && <Pager data={data} onPageChange={setPage} />}
      </main>
      {creating && (
        <RecordCreateForm
          kind="repair"
          onClose={() => setCreating(false)}
          onOpenExisting={(id) => {
            setCreating(false)
            setDetail({ repairId: id })
          }}
          onCreated={(_id, failedPhotos) => {
            setCreating(false)
            setNotice(
              failedPhotos > 0
                ? `已新增維修紀錄，但有 ${failedPhotos} 張照片上傳失敗，請點清單上的那一列，到「編輯 8D」補傳`
                : '已新增維修紀錄，點清單上的那一列可以看明細或補填 8D',
            )
            setReload((n) => n + 1)
          }}
        />
      )}
      {detail && (
        <RecordDetailDrawer
          target={detail}
          onClose={() => setDetail(null)}
          onEightDChanged={() => setReload((n) => n + 1)}
          onDeleted={(message) => {
            setDetail(null)
            setNotice(message)
            setReload((n) => n + 1)
          }}
        />
      )}
    </AppShell>
  )
}
