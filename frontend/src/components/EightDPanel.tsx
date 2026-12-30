import { useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type EightD, type EightDEditInfo, type EightDKind, type EightDSide } from '../api/client'
import { formatLocalDateTime } from '../utils/datetime'
import { FIELD_LABELS } from './EightDForm'
import { LevelChip } from './LevelChip'

/** [欄名, 值, 對應的後端欄位（判斷是否「系統修改」）] */
type Line = [string, string | number | null | undefined, string[]]

function join(...parts: (string | number | null | undefined)[]) {
  const text = parts.filter((p) => p !== null && p !== undefined && p !== '').join('／')
  return text || null
}

function EditedTag() {
  return (
    <span className="ml-1 rounded bg-amber-100 px-1 py-px text-[10px] font-semibold text-amber-800 ring-1 ring-amber-300">
      系統修改
    </span>
  )
}

function Block({
  title,
  lines,
  edited,
  children,
}: {
  title: string
  lines?: Line[]
  edited: Set<string>
  children?: React.ReactNode
}) {
  return (
    <section className="rounded-md border border-slate-200 bg-white p-3">
      <h4 className="mb-2 text-xs font-semibold text-[#1F5C7A]">{title}</h4>
      {children}
      {lines && (
        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
          {lines.map(([term, value, fields]) => (
            <div key={term} className="min-w-0">
              <dt className="text-xs text-slate-400">
                {term}
                {fields.some((f) => edited.has(f)) && <EditedTag />}
              </dt>
              <dd className="whitespace-pre-wrap break-words text-slate-800">{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function sideLines(side: EightDSide, s: 'before' | 'after'): Line[] {
  return [
    ['Y-CC/SC 檢測項目', side.bigY.item, [`big_y_item_${s}`]],
    ['Y 偵測方式／偵測度', join(side.bigY.method, side.bigY.score), [`big_y_method_${s}`, `big_y_score_${s}`]],
    ['y 產品 KPOV', side.smallY.kpov, [s === 'before' ? 'product_kpov' : 'product_kpov_after']],
    ['y 偵測方式／偵測度', join(side.smallY.method, side.smallY.score), [`small_y_method_${s}`, `small_y_score_${s}`]],
    ['KPIV(x) 因子', side.kpiv.factor, [`kpiv_factor_${s}`]],
    ['防呆防錯', join(side.kpiv.foolproof, side.kpiv.foolproofDesc), [`kpiv_foolproof_${s}`, `kpiv_foolproof_desc_${s}`]],
    ['監控方式', join(side.kpiv.monitor, side.kpiv.monitorDesc), [`kpiv_monitor_${s}`, `kpiv_monitor_desc_${s}`]],
    ['x 管控等級', side.kpiv.level, [`kpiv_level_${s}`]],
  ]
}

function LevelLine({ level, edited }: { level: number | null; edited: boolean }) {
  return (
    <p className="mb-2 flex items-center gap-2 text-xs text-slate-500">
      品質管控力 <LevelChip level={level} />
      {edited && <EditedTag />}
    </p>
  )
}

function shown(value: string | number | null) {
  return value === null || value === '' ? '（空白）' : String(value)
}

function EditLog({ log }: { log: EightDEditInfo['log'] }) {
  if (log.length === 0) return null
  return (
    <details className="rounded-md border border-slate-200 bg-white p-3 text-sm">
      <summary className="cursor-pointer text-xs font-semibold text-[#1F5C7A]">修改紀錄（{log.length}）</summary>
      <ol className="mt-2 space-y-2">
        {log.map((entry, i) => (
          <li key={i} className="border-l-2 border-slate-200 pl-2">
            <p className="text-xs text-slate-500">
              {entry.at ? formatLocalDateTime(entry.at) : '—'} · {entry.user ?? '—'} ·{' '}
              {entry.action === 'revert' ? '還原成 Excel' : '儲存'}
            </p>
            <ul className="mt-0.5 space-y-0.5 text-xs text-slate-700">
              {entry.changes.map((c) => (
                <li key={c.field} className="break-words">
                  <span className="text-slate-500">{FIELD_LABELS[c.field] ?? c.field}：</span>
                  <span className="text-slate-400 line-through">{shown(c.old)}</span> → {shown(c.new)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </details>
  )
}

/**
 * 8D：現狀盤查 → 原因 → 改善對策 → 改善後盤查（客訴與維修共用）。
 * 傳 kind／recordId 時可在系統上新增或修改（v2.37）：改過的欄位標「系統修改」，可還原成 Excel 的值。
 * 系統新增的紀錄（v2.38）沒有 Excel 原值：不標「系統修改」、不能還原。
 */
export function EightDPanel({
  data,
  edit,
  kind,
  recordId,
  onChanged,
  onEdit,
}: {
  data: EightD | null
  edit?: EightDEditInfo
  kind?: EightDKind
  recordId?: number
  onChanged?: () => void
  /** 打開全螢幕編輯（EightDEditScreen） */
  onEdit?: () => void
}) {
  const [reverting, setReverting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 管理層只能看（v2.39）：不顯示新增／編輯／還原
  const { canWrite } = useAuth()
  const editable = Boolean(kind && recordId && onChanged) && canWrite
  const edited = new Set(edit?.edited ?? [])

  const revert = async () => {
    if (!kind || !recordId) return
    if (!window.confirm(`確定把這筆 8D${kind === 'repair' ? '與短期、長期對策' : ''}還原成 Excel 的值？系統上的修改會清掉（修改紀錄會保留）。`)) return
    setReverting(true)
    setError(null)
    try {
      await api.revertEightD(kind, recordId)
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : '還原失敗')
    } finally {
      setReverting(false)
    }
  }

  const bar = editable && (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2">
      <p className="mr-auto text-xs text-slate-500">
        {edit?.system ? (
          edit.editedAt ? (
            <>
              系統新增的紀錄 · 最後修改：{edit.editedBy ?? '—'} · {formatLocalDateTime(edit.editedAt)}
            </>
          ) : data ? (
            '系統新增的紀錄'
          ) : (
            '這筆還沒有 8D'
          )
        ) : edit?.editedAt ? (
          <>
            最後修改：{edit.editedBy ?? '—'} · {formatLocalDateTime(edit.editedAt)} · 系統修改{' '}
            {edit.edited.filter((f) => !f.startsWith('level_')).length} 欄
          </>
        ) : data ? (
          '內容來自 Excel'
        ) : (
          '這筆還沒有 8D'
        )}
      </p>
      {edit?.editedAt && !edit.system && (
        <button
          onClick={() => void revert()}
          disabled={reverting}
          className="rounded-md border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          {reverting ? '還原中…' : '還原成 Excel'}
        </button>
      )}
      <button
        onClick={onEdit}
        className="rounded-md bg-[#0086DB] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0072BB]"
      >
        {data ? '編輯 8D' : '＋ 新增 8D'}
      </button>
    </div>
  )

  if (!data) {
    return (
      <div className="space-y-3">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {bar || <p className="text-sm text-slate-400">這筆紀錄沒有 8D 內容。</p>}
        {editable && (
          <p className="rounded-md border border-dashed border-slate-300 bg-white px-3 py-6 text-center text-sm text-slate-400">
            {edit?.system ? '按「新增 8D」填寫這筆的 8D，也可以之後再補。' : 'Excel 沒有填這筆的 8D，可以按「新增 8D」直接在系統上填。'}
          </p>
        )}
        {edit && <EditLog log={edit.log} />}
      </div>
    )
  }
  const tech = data.measures.tech
  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-red-600">{error}</p>}
      {bar}
      <Block
        title="現狀盤查（品質管控力）"
        edited={edited}
        lines={[['製程單元', data.processUnit, ['process_unit']], ...sideLines(data.before, 'before')]}
      >
        <LevelLine level={data.before.level} edited={edited.has('level_before')} />
      </Block>
      <Block
        title="原因分析"
        edited={edited}
        lines={[
          ['發生原因', data.causes.occur, ['cause_occur']],
          ['流出原因', data.causes.escape, ['cause_escape']],
          ['風險排查', data.risk.check, ['risk_check']],
          ['風險判定', data.risk.verdict, ['risk_verdict']],
          ['風險區間', data.risk.range, ['risk_range']],
          ['產品數量', data.risk.productQty, ['product_qty']],
          ['風險評估', data.risk.assessment, ['risk_assessment']],
          ['處理方式', data.risk.action, ['risk_action']],
          ['完成時間', data.risk.doneText, ['risk_done_text']],
        ]}
      />
      <Block
        title="改善對策"
        edited={edited}
        lines={[
          ['管理解・判定', data.measures.mgmtVerdict, ['mgmt_verdict']],
          ['管理解（流程卡控）', data.measures.mgmt, ['mgmt_measure']],
          ['技術解・CC/SC 設備攔截', tech.ccscInterception, ['tech_ccsc_interception']],
          ['技術解・KPOV 設計消除', tech.kpovDesignElimination, ['tech_kpov_design_elimination']],
          ['技術解・KPOV 設備攔截', tech.kpovInterception, ['tech_kpov_interception']],
          ['技術解・KPIV 防呆防錯', tech.kpivFoolproof, ['tech_kpiv_foolproof']],
          ['技術解・KPIV 智能監控', tech.kpivSmart, ['tech_kpiv_smart']],
          ['對策內容', data.measures.content, ['countermeasure']],
          ['責任人', data.measures.owner, ['owner']],
          ['預計完成時間', data.measures.plannedText, ['planned_text']],
          ['實際完成時間', data.measures.doneText, ['done_text']],
          ['對策有效性判定', data.measures.effectiveness, ['effectiveness']],
        ]}
      />
      <Block
        title="改善後盤查"
        edited={edited}
        lines={[...sideLines(data.after, 'after'), ['改善判定', data.verdict, ['verdict']]]}
      >
        <LevelLine level={data.after.level} edited={edited.has('level_after')} />
      </Block>
      {edit && <EditLog log={edit.log} />}
    </div>
  )
}
