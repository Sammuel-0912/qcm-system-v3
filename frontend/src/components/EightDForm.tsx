import type { EightD, EightDForm as Form, EightDSide } from '../api/client'

type Field = { name: string; label: string }
type Section = { title: string; fields: Field[]; level?: 'before' | 'after' }

function side(s: 'before' | 'after'): Field[] {
  const kpov = s === 'before' ? 'product_kpov' : 'product_kpov_after'
  return [
    { name: `big_y_item_${s}`, label: 'Y-CC/SC 檢測項目' },
    { name: `big_y_method_${s}`, label: 'Y 偵測方式' },
    { name: `big_y_score_${s}`, label: 'Y 偵測度' },
    { name: kpov, label: 'y 產品 KPOV' },
    { name: `small_y_method_${s}`, label: 'y 偵測方式' },
    { name: `small_y_score_${s}`, label: 'y 偵測度' },
    { name: `kpiv_factor_${s}`, label: 'KPIV(x) 因子' },
    { name: `kpiv_foolproof_${s}`, label: '防呆防錯（有無）' },
    { name: `kpiv_foolproof_desc_${s}`, label: '防呆防錯（簡述作業方式）' },
    { name: `kpiv_monitor_${s}`, label: '監控方式' },
    { name: `kpiv_monitor_desc_${s}`, label: '監控方式（簡述作業方式）' },
    { name: `kpiv_level_${s}`, label: 'x 管控等級' },
  ]
}

/** 和 Excel 表頭同樣的四段（修護報表 T～BI、客訴報表 I～AX） */
export const SECTIONS: Section[] = [
  {
    title: '現狀盤查（品質管控力）',
    level: 'before',
    fields: [{ name: 'process_unit', label: '製程單元' }, ...side('before')],
  },
  {
    title: '原因',
    fields: [
      { name: 'cause_occur', label: '發生原因' },
      { name: 'cause_escape', label: '流出原因' },
      { name: 'risk_check', label: '風險排查' },
      { name: 'risk_verdict', label: '風險判定' },
      { name: 'risk_range', label: '風險區間' },
      { name: 'product_qty', label: '產品數量' },
      { name: 'risk_assessment', label: '風險評估' },
      { name: 'risk_action', label: '處理方式' },
      { name: 'risk_done_text', label: '完成時間' },
    ],
  },
  {
    title: '改善對策',
    fields: [
      { name: 'mgmt_verdict', label: '管理解・判定' },
      { name: 'mgmt_measure', label: '管理解・管理對策（流程卡控）' },
      { name: 'tech_ccsc_interception', label: '技術解・CC/SC 設備攔截' },
      { name: 'tech_kpov_design_elimination', label: '技術解・KPOV 設計消除' },
      { name: 'tech_kpov_interception', label: '技術解・KPOV 設備攔截' },
      { name: 'tech_kpiv_foolproof', label: '技術解・KPIV 防呆防錯' },
      { name: 'tech_kpiv_smart', label: '技術解・KPIV 智能監控' },
      { name: 'countermeasure', label: '對策內容' },
      { name: 'owner', label: '責任人' },
      { name: 'planned_text', label: '預計完成時間' },
      { name: 'done_text', label: '實際完成時間' },
      { name: 'effectiveness', label: '對策項目有效性判定' },
    ],
  },
  {
    title: '改善後盤查',
    level: 'after',
    fields: [...side('after'), { name: 'verdict', label: '改善判定' }],
  },
]

/** 欄位名 → 中文名稱（修改紀錄用） */
export const FIELD_LABELS: Record<string, string> = Object.fromEntries([
  ...SECTIONS.flatMap((s) =>
    s.fields.map((f) => [f.name, s.level === 'after' && !f.label.startsWith('改善') ? `改善後 ${f.label}` : f.label]),
  ),
  ['level_before', '品質管控力（現狀）'],
  ['level_after', '品質管控力（改善後）'],
  // 維修的短期、長期對策（v2.66）
  ['emergency_measure', '短期對策'],
  ['emergency_measure_at', '短期對策執行日期'],
  ['improvement', '長期對策'],
  ['improvement_effective_at', '改善生效日期'],
])

function sideForm(s: EightDSide, suffix: 'before' | 'after'): Form {
  return {
    [`big_y_item_${suffix}`]: s.bigY.item ?? '',
    [`big_y_method_${suffix}`]: s.bigY.method ?? '',
    [`big_y_score_${suffix}`]: s.bigY.score?.toString() ?? '',
    [suffix === 'before' ? 'product_kpov' : 'product_kpov_after']: s.smallY.kpov ?? '',
    [`small_y_method_${suffix}`]: s.smallY.method ?? '',
    [`small_y_score_${suffix}`]: s.smallY.score?.toString() ?? '',
    [`kpiv_factor_${suffix}`]: s.kpiv.factor ?? '',
    [`kpiv_foolproof_${suffix}`]: s.kpiv.foolproof ?? '',
    [`kpiv_foolproof_desc_${suffix}`]: s.kpiv.foolproofDesc ?? '',
    [`kpiv_monitor_${suffix}`]: s.kpiv.monitor ?? '',
    [`kpiv_monitor_desc_${suffix}`]: s.kpiv.monitorDesc ?? '',
    [`kpiv_level_${suffix}`]: s.kpiv.level ?? '',
  }
}

/** 明細的 8D → 表單；沒有 8D 時是一張空白表單 */
export function toForm(d: EightD | null): Form {
  const empty: Form = Object.fromEntries(SECTIONS.flatMap((s) => s.fields.map((f) => [f.name, ''])))
  if (!d) return empty
  const m = d.measures
  return {
    ...empty,
    process_unit: d.processUnit ?? '',
    ...sideForm(d.before, 'before'),
    cause_occur: d.causes.occur ?? '',
    cause_escape: d.causes.escape ?? '',
    risk_check: d.risk.check ?? '',
    risk_verdict: d.risk.verdict ?? '',
    risk_range: d.risk.range ?? '',
    product_qty: d.risk.productQty?.toString() ?? '',
    risk_assessment: d.risk.assessment ?? '',
    risk_action: d.risk.action ?? '',
    risk_done_text: d.risk.doneText ?? '',
    mgmt_verdict: m.mgmtVerdict ?? '',
    mgmt_measure: m.mgmt ?? '',
    tech_ccsc_interception: m.tech.ccscInterception ?? '',
    tech_kpov_design_elimination: m.tech.kpovDesignElimination ?? '',
    tech_kpov_interception: m.tech.kpovInterception ?? '',
    tech_kpiv_foolproof: m.tech.kpivFoolproof ?? '',
    tech_kpiv_smart: m.tech.kpivSmart ?? '',
    countermeasure: m.content ?? '',
    owner: m.owner ?? '',
    planned_text: m.plannedText ?? '',
    done_text: m.doneText ?? '',
    effectiveness: m.effectiveness ?? '',
    ...sideForm(d.after, 'after'),
    verdict: d.verdict ?? '',
  }
}

const X_LEVELS: Record<string, string> = { V智能: 'A', V人工: 'B', V無: 'C', X智能: 'D', X人工: 'E', X無: 'F' }
export const TECH_FIELDS = [
  'tech_ccsc_interception',
  'tech_kpov_design_elimination',
  'tech_kpov_interception',
  'tech_kpiv_foolproof',
  'tech_kpiv_smart',
]
const inputsOf = (s: 'before' | 'after') => ['small_y_score', 'big_y_score', 'kpiv_foolproof', 'kpiv_monitor'].map((n) => `${n}_${s}`)

/**
 * 維修自動判定的欄位（v2.57；v2.64 起含 Excel 匯入的。同後端 services/eight_d_rules.py，改一邊要改兩邊）。
 * 算不出來時是空字串；編輯時傳 initial，相關欄位沒改就保留原值（Excel 的公式錯誤 #NAME? 等不保留）。
 */
export function deriveVerdicts(form: Form, levels: { before: number | null; after: number | null }, initial?: Form): Form {
  const out: Form = {}
  const put = (name: string, inputs: string[], compute: () => string) => {
    const original = initial?.[name] ?? ''
    const keep = initial && !original.startsWith('#') && inputs.every((f) => (form[f] ?? '') === (initial[f] ?? ''))
    out[name] = compute() || (keep ? original : '')
  }
  const text = (name: string) => (form[name] ?? '').trim()
  for (const s of ['before', 'after'] as const) {
    const [foolproof, monitor] = [`kpiv_foolproof_${s}`, `kpiv_monitor_${s}`]
    put(`kpiv_level_${s}`, [foolproof, monitor], () => X_LEVELS[text(foolproof).toUpperCase() + text(monitor)] ?? '')
  }
  const grade = (s: 'before' | 'after') => {
    const x = out[`kpiv_level_${s}`].trim().toUpperCase()
    return /^[A-F]$/.test(x) ? x : ''
  }
  put('mgmt_verdict', inputsOf('before'), () =>
    levels.before === null || (levels.before === 3 && !grade('before')) ? '' : levels.before === 3 && 'EF'.includes(grade('before')) ? '選填' : '必填',
  )
  put('effectiveness', [...inputsOf('before'), 'mgmt_measure', ...TECH_FIELDS], () => {
    if (out.mgmt_verdict === '選填') return TECH_FIELDS.some(text) ? 'OK' : 'NG'
    if (out.mgmt_verdict === '必填') return text('mgmt_measure') ? 'OK' : 'NG'
    return ''
  })
  put('verdict', inputsOf('after'), () =>
    levels.after === null || (levels.after === 3 && !grade('after')) ? '' : levels.after === 3 && 'CEF'.includes(grade('after')) ? 'NG' : 'OK',
  )
  return out
}

/** 同後端 compute_level：偵測度 ≤5 為「高」；小y高＋大Y高＝L0、小y高＋大Y低＝L1、小y低＋大Y高＝L2、都低＝L3 */
export function computeLevel(smallY: string, bigY: string): number | null {
  if (!smallY || !bigY) return null
  const yHigh = Number(smallY) <= 5
  const bigHigh = Number(bigY) <= 5
  if (yHigh && bigHigh) return 0
  if (yHigh) return 1
  if (bigHigh) return 2
  return 3
}
