import { useEffect, useState } from 'react'

import { api, type Complaint, type FilteredPaged, type ListFilter } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { AppShell } from '../components/AppShell'
import { EMPTY_FILTER, ListFilterBar, DueBadge } from '../components/DueTracking'
import { LoadError } from '../components/LoadError'
import { LevelChange } from '../components/LevelChip'
import { Pager } from '../components/ListToolbar'
import { RecordCreateForm } from '../components/RecordCreateForm'
import { RecordDetailDrawer, type RecordTarget } from '../components/RecordDetailDrawer'
import { OriginTags, SourceBanner } from '../components/RecordSource'
import { TrackingPies } from '../components/TrackingPies'
import { recordDate } from '../utils/datetime'

function day(value: string | null) {
  return recordDate(value) ?? '—'
}

/**
 * 客訴案件管理（RMA Event）：客訴報表基本資訊與緊急措施；點列開 8D 明細／等級歷程。
 * 上方為結案率、逾期、KPOV 分布三個圓餅，下方一列篩選（客戶、站別、KPOV、完成期限；spec §17、§50）。
 * 客訴報表沒有機種欄位，第二個篩選用客戶。
 */
export default function ComplaintsPage() {
  const [filter, setFilter] = useState<ListFilter>(EMPTY_FILTER)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<FilteredPaged<Complaint> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<RecordTarget | null>(null)
  const [reload, setReload] = useState(0)
  const [creating, setCreating] = useState(false)
  // 管理層只能看（v2.39）：不顯示新增按鈕
  const { canWrite } = useAuth()
  const [notice, setNotice] = useState<string | null>(null)

  // 錯誤到下一次成功才清掉：失敗後舊條件的資料一直隱藏
  useEffect(() => {
    let alive = true // 晚到的舊回應不可蓋掉新條件的結果
    api
      .complaints(filter, page)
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
      title="客訴案件管理"
      actions={
        <>
          {!error && data && data.total > 0 && (
            <a
              href={api.recordsExportUrl('complaint', filter)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              下載 Excel
            </a>
          )}
          {canWrite && (
            <button
              onClick={() => setCreating(true)}
              className="rounded-md bg-[#0086DB] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#0072BB]"
            >
              ＋ 新增客訴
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
            rateText={{ title: '結案率', hint: '已結案＝客訴報表「改善判定」（AX 欄）為 OK', done: '已結案', open: '未結案' }}
            countLabel="客訴筆數"
          />
        )}
        <ListFilterBar value={filter} onChange={changeFilter} options={data?.options} groupLabel="客戶" />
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
                {['序號', '8D編號', '日期', '客戶', '類別', '客訴項目', '站別', 'KPOV', 'Level 改善前→後', '緊急措施', '責任人', '改善時間', '預計完成', '實際完成', '有效性'].map(
                  (h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setDetail({ complaintId: c.id, kpovNo: c.kpovNo, equipmentCode: c.equipmentCode })}
                    title="點擊查看 8D 明細與等級歷程"
                    className="cursor-pointer border-b border-slate-100 align-top hover:bg-slate-50"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {c.serialNo ? <span className="whitespace-nowrap font-mono text-xs">{c.serialNo}</span> : c.seq}
                      <OriginTags origin={c.origin} pending={c.pending} />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{c.reportNo ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{day(c.complainedAt)}</td>
                    <td className="px-3 py-2">{c.customer}</td>
                    <td className="px-3 py-2">{c.category}</td>
                    <td className="max-w-xs px-3 py-2">{c.item}</td>
                    <td className="px-3 py-2">
                      {c.station ?? '—'}
                      {c.processUnit && c.processUnit !== c.station && (
                        <span className="block text-xs text-slate-400">製程單元：{c.processUnit}</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="block">{c.kpovName ?? '—'}</span>
                      <span className="font-mono text-xs text-slate-400">{c.kpovNo}</span>
                    </td>
                    <td className="px-3 py-2">
                      <LevelChange before={c.levelBefore} after={c.levelAfter} />
                    </td>
                    <td className="max-w-xs px-3 py-2 text-xs">
                      <span className="whitespace-pre-line">{c.emergencyMeasure ?? '—'}</span>
                      {c.emergencyMeasureAt && (
                        <span className="mt-0.5 block tabular-nums text-red-600">{recordDate(c.emergencyMeasureAt)}</span>
                      )}
                    </td>
                    <td className="whitespace-pre-wrap px-3 py-2 text-xs">{c.owner}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums">{day(c.improvementAt)}</td>
                    <td
                      className={`whitespace-nowrap px-3 py-2 tabular-nums ${c.due?.status === 'overdue' ? 'font-medium text-red-600' : ''}`}
                    >
                      {day(c.plannedAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                      {c.doneAt ? day(c.doneAt) : <span className="text-amber-600">未完成</span>}
                      <DueBadge due={c.due} />
                    </td>
                    <td className="px-3 py-2">{c.effectiveness}</td>
                  </tr>
              ))}
              {data && data.items.length === 0 && (
                <tr>
                  <td colSpan={15} className="py-8 text-center text-slate-400">
                    沒有符合的客訴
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
          kind="complaint"
          onClose={() => setCreating(false)}
          onOpenExisting={(id) => {
            setCreating(false)
            setDetail({ complaintId: id })
          }}
          onCreated={(_id, failedPhotos) => {
            setCreating(false)
            setNotice(
              failedPhotos > 0
                ? `已新增客訴，但有 ${failedPhotos} 張照片上傳失敗，請點清單上的那一列，到「編輯 8D」補傳`
                : '已新增客訴，點清單上的那一列可以看明細或補填 8D',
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
