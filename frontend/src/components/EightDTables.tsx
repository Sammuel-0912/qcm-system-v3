import { computeLevel } from './EightDForm'
import { LevelChip } from './LevelChip'

/** 表格讀寫 8D 欄位的介面（欄位名同後端 EIGHT_D_COLUMNS） */
export type EightDCell = {
  value: (name: string) => string
  /** 編輯已存在的紀錄時的原值：改過的欄位標黃，字典外的舊值保留可選 */
  initial?: (name: string) => string
  error: (name: string) => string | undefined
  set: (values: Record<string, string>) => void
  methods: { name: string; score: number }[]
}

const TH = 'border border-slate-300 bg-white px-2 py-1.5 text-center text-sm font-medium text-slate-700'
const TD = 'border border-slate-300 p-1 align-top'
const CONTROL = 'w-full rounded border px-2 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0086DB]/40'

type Props = { cell: EightDCell; name: string; label: string }

const PLAIN_DAY = /^(\d{4}-\d{2}-\d{2})?$/

function tone(cell: EightDCell, ...names: string[]) {
  if (names.some((n) => cell.error(n))) return 'border-red-400 bg-red-50'
  if (cell.initial && names.some((n) => cell.value(n) !== cell.initial?.(n))) return 'border-amber-300 bg-amber-50'
  return 'border-slate-300 bg-white'
}

/** 目前的值與原值不在選項裡時（Excel 自由填寫的文字），補成選項，不會被清掉 */
function extraValues(cell: EightDCell, name: string, known: string[]) {
  return [...new Set([cell.initial?.(name) ?? '', cell.value(name)])].filter((v) => v && !known.includes(v))
}

function Wrap({ error, children }: { error?: string; children: React.ReactNode }) {
  return (
    <td className={TD} data-invalid={!!error}>
      {children}
      {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
    </td>
  )
}

function TextCell({ cell, name, label }: Props) {
  const error = cell.error(name)
  return (
    <Wrap error={error}>
      <textarea
        id={`eightd-${name}`}
        aria-label={label}
        rows={2}
        value={cell.value(name)}
        onChange={(e) => cell.set({ [name]: e.target.value })}
        className={`${CONTROL} ${tone(cell, name)} block resize-y`}
      />
    </Wrap>
  )
}

function SelectCell({ cell, name, label, options }: Props & { options: [value: string, text: string][] }) {
  const error = cell.error(name)
  return (
    <Wrap error={error}>
      <select
        id={`eightd-${name}`}
        aria-label={label}
        value={cell.value(name)}
        onChange={(e) => cell.set({ [name]: e.target.value })}
        className={`${CONTROL} ${tone(cell, name)}`}
      >
        <option value="">—</option>
        {[...extraValues(cell, name, options.map(([v]) => v)).map((v): [string, string] => [v, v]), ...options].map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </Wrap>
  )
}

function DateCell({ cell, name, label }: Props) {
  const error = cell.error(name)
  return (
    <Wrap error={error}>
      <input
        id={`eightd-${name}`}
        aria-label={label}
        type={PLAIN_DAY.test(cell.value(name)) ? 'date' : 'text'}
        value={cell.value(name)}
        onChange={(e) => cell.set({ [name]: e.target.value })}
        className={`${CONTROL} ${tone(cell, name)}`}
      />
    </Wrap>
  )
}

/** 偵測方式（分數-名稱）＋偵測度：選了方式，分數自動帶出 */
function MethodCells({ cell, y, side }: { cell: EightDCell; y: 'big' | 'small'; side: 'before' | 'after' }) {
  const method = `${y}_y_method_${side}`
  const score = `${y}_y_score_${side}`
  const error = cell.error(method) ?? cell.error(score)
  const label = y === 'big' ? 'Y' : 'y'
  const known = cell.methods.find((m) => m.name === cell.value(method))
  // 新增時分數一律由方式帶出；編輯時方式是 Excel 自填的文字（或空白）、或分數和字典不同，才讓使用者選分數
  const pickScore = Boolean(cell.initial) && (!known || String(known.score) !== cell.value(score))
  return (
    <>
      <Wrap error={error}>
        <select
          id={`eightd-${method}`}
          aria-label={`${label} 偵測方式`}
          value={cell.value(method)}
          onChange={(e) => {
            const next = e.target.value
            const found = cell.methods.find((m) => m.name === next)
            const original = next === cell.initial?.(method) ? cell.initial(score) : ''
            cell.set({ [method]: next, [score]: original || (found ? String(found.score) : '') })
          }}
          className={`${CONTROL} ${tone(cell, method)}`}
        >
          <option value="">請選擇</option>
          {extraValues(cell, method, cell.methods.map((m) => m.name)).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
          {cell.methods.map((m) => (
            <option key={m.name} value={m.name}>
              {m.score}-{m.name}
            </option>
          ))}
        </select>
      </Wrap>
      <td className={`${TD} text-center align-middle text-base font-semibold tabular-nums`} aria-label={`${label} 偵測度`}>
        {pickScore ? (
          <select
            id={`eightd-${score}`}
            aria-label={`${label} 偵測度`}
            value={cell.value(score)}
            onChange={(e) => cell.set({ [score]: e.target.value })}
            className={`${CONTROL} !px-0.5 ${tone(cell, score)}`}
          >
            <option value="">—</option>
            {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        ) : (
          cell.value(score) || '—'
        )}
      </td>
    </>
  )
}

const FOOLPROOF: [string, string][] = [
  ['V', '有'],
  ['X', '無'],
]
const MONITOR: [string, string][] = [
  ['智能', '智能'],
  ['人工', '人工'],
  ['無', '無'],
]
const VERDICT: [string, string][] = [
  ['OK', 'OK'],
  ['NG', 'NG'],
]

/** 品質管控力盤查表：欄位與分組表頭同客訴報表／修護報表 */
export function InspectionTable({
  side,
  cell,
  level: given,
}: {
  side: 'before' | 'after'
  cell: EightDCell
  /** 不傳就依偵測度算 */
  level?: number | null
}) {
  const before = side === 'before'
  const level =
    given === undefined ? computeLevel(cell.value(`small_y_score_${side}`), cell.value(`big_y_score_${side}`)) : given
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1320px] table-fixed border-collapse">
        <colgroup>
          {before && <col className="w-[7%]" />}
          <col className="w-[8%]" />
          <col className="w-[12%]" />
          <col className="w-[5%]" />
          <col className="w-[8%]" />
          <col className="w-[12%]" />
          <col className="w-[5%]" />
          <col className="w-[6%]" />
          <col className="w-[8%]" />
          <col className="w-[5%]" />
          <col className="w-[9%]" />
          <col className="w-[6%]" />
          <col className="w-[9%]" />
          <col className="w-[5%]" />
          {!before && <col className="w-[6%]" />}
        </colgroup>
        <thead>
          <tr>
            {before && <th rowSpan={3} className={TH}>製程單元</th>}
            <th colSpan={3} className={TH}>Y-CC/SC攔截能力</th>
            <th colSpan={3} className={TH}>y-KPOV攔截能力</th>
            <th rowSpan={3} className={TH}>品質管控力</th>
            <th colSpan={6} className={TH}>關鍵KPIV(x)管控力分析</th>
            {!before && <th rowSpan={3} className={TH}>改善判定</th>}
          </tr>
          <tr>
            <th rowSpan={2} className={TH}>檢測項目</th>
            <th rowSpan={2} className={TH}>偵測方式</th>
            <th rowSpan={2} className={TH}>偵測度</th>
            <th rowSpan={2} className={TH}>產品KPOV</th>
            <th rowSpan={2} className={TH}>偵測方式</th>
            <th rowSpan={2} className={TH}>偵測度</th>
            <th rowSpan={2} className={TH}>{before ? '客訴相關因子' : '因子名稱'}</th>
            <th colSpan={2} className={TH}>防呆防錯</th>
            <th colSpan={2} className={TH}>監控方式</th>
            <th rowSpan={2} className={TH}>x 管控等級</th>
          </tr>
          <tr>
            <th className={TH}>有無</th>
            <th className={TH}>簡述作業方式</th>
            <th className={TH}>方式</th>
            <th className={TH}>簡述作業方式</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            {before && <TextCell cell={cell} name="process_unit" label="製程單元" />}
            <TextCell cell={cell} name={`big_y_item_${side}`} label="Y 檢測項目" />
            <MethodCells cell={cell} y="big" side={side} />
            <TextCell cell={cell} name={before ? 'product_kpov' : 'product_kpov_after'} label="產品KPOV" />
            <MethodCells cell={cell} y="small" side={side} />
            <td className={`${TD} text-center align-middle`} aria-label="品質管控力">
              <LevelChip level={level} />
            </td>
            <TextCell cell={cell} name={`kpiv_factor_${side}`} label="KPIV 因子" />
            <SelectCell cell={cell} name={`kpiv_foolproof_${side}`} label="防呆防錯有無" options={FOOLPROOF} />
            <TextCell cell={cell} name={`kpiv_foolproof_desc_${side}`} label="防呆防錯簡述作業方式" />
            <SelectCell cell={cell} name={`kpiv_monitor_${side}`} label="監控方式" options={MONITOR} />
            <TextCell cell={cell} name={`kpiv_monitor_desc_${side}`} label="監控方式簡述作業方式" />
            <TextCell cell={cell} name={`kpiv_level_${side}`} label="x 管控等級" />
            {!before && <SelectCell cell={cell} name="verdict" label="改善判定" options={VERDICT} />}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

/** 改善對策表：管理解、技術解與有效性判定；第二張為對策總結 */
export function CountermeasureTable({ cell }: { cell: EightDCell }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1100px] table-fixed border-collapse">
        <colgroup>
          <col className="w-[7%]" />
          <col className="w-[17%]" />
          <col span={5} className="w-[13%]" />
          <col className="w-[11%]" />
        </colgroup>
        <thead>
          <tr>
            <th colSpan={2} rowSpan={2} className={TH}>管理解</th>
            <th colSpan={5} className={TH}>技術解</th>
            <th rowSpan={3} className={TH}>對策項目有效性判定</th>
          </tr>
          <tr>
            <th colSpan={2} className={TH}>KPOV(y)</th>
            <th className={TH}>CC/SC(Y)</th>
            <th colSpan={2} className={TH}>KPIV(x)</th>
          </tr>
          <tr>
            {['判定', '管理對策(流程卡控)', '設計消除', '設備攔截', '設備攔截', '防呆防錯', '智能監控'].map((h, i) => (
              <th key={i} className={TH}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <TextCell cell={cell} name="mgmt_verdict" label="管理解判定" />
            <TextCell cell={cell} name="mgmt_measure" label="管理對策（流程卡控）" />
            <TextCell cell={cell} name="tech_kpov_design_elimination" label="KPOV 設計消除" />
            <TextCell cell={cell} name="tech_kpov_interception" label="KPOV 設備攔截" />
            <TextCell cell={cell} name="tech_ccsc_interception" label="CC/SC 設備攔截" />
            <TextCell cell={cell} name="tech_kpiv_foolproof" label="KPIV 防呆防錯" />
            <TextCell cell={cell} name="tech_kpiv_smart" label="KPIV 智能監控" />
            <SelectCell cell={cell} name="effectiveness" label="對策項目有效性判定" options={VERDICT} />
          </tr>
        </tbody>
      </table>
      <table className="-mt-px w-full min-w-[1100px] table-fixed border-collapse">
        <colgroup>
          <col className="w-[50%]" />
          <col className="w-[16%]" />
          <col className="w-[17%]" />
          <col className="w-[17%]" />
        </colgroup>
        <thead>
          <tr>
            <th colSpan={4} className={TH}>改善對策總結</th>
          </tr>
          <tr>
            {['對策內容', '責任人', '預計完成時間', '實際完成時間'].map((h) => (
              <th key={h} className={TH}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <TextCell cell={cell} name="countermeasure" label="對策內容" />
            <TextCell cell={cell} name="owner" label="責任人" />
            <DateCell cell={cell} name="planned_text" label="預計完成時間" />
            <DateCell cell={cell} name="done_text" label="實際完成時間" />
          </tr>
        </tbody>
      </table>
    </div>
  )
}
