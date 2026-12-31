import { BLANK_HINT, isBlank } from '../blank'
import { blankData, isShared } from './blank'
import { DATASET_HEADER, apiFetch, withDataset } from './session'

const BASE = '/api/v1'

export type BatchInfo = { id: number; filename: string; importedAt: string | null }

/** 匯入歷程的一筆（一次數據庫 Excel 匯入） */
export type ImportHistoryRow = BatchInfo & {
  dataset: string | null
  plant: string | null
  factory: string | null
  line: string | null
  importedBy: string | null
  status: 'pending' | 'success' | 'failed'
  /** 這條線目前生效的批次 */
  isActive: boolean
  rowCounts: Record<string, number>
  warnings: string[]
  levelEventSummary: { total: number; escalated: number; improved: number; unchanged: number } | null
  unmatchedCount: number
  skippedRepairCount: number
}

export type KpovItem = {
  kpovNo: string | null
  kpovName: string
  station: string
  attribute: string | null
  targetId: string
  category: string | null
  equipmentCode: string
  smallYBaseline: number | null
  bigYBaseline: number | null
  smallYCurrent: number | null
  bigYCurrent: number | null
  levelBaseline: number | null
  levelCurrent: number | null
  levelTarget: number | null
  deviates: boolean
  escalatedOpen: boolean
  lastEventAt: string | null
  transition: string | null
  eventCount: number
}

export type EventItem = {
  kpovNo: string
  kpovName: string | null
  station: string | null
  equipmentCode: string
  eventType: 'DEGRADE' | 'IMPROVE' | 'PCN'
  effectiveAt: string
  levelBefore: number | null
  levelAfter: number
  transition: 'ESCALATED' | 'IMPROVED' | 'UNCHANGED'
  defectDesc: string | null
  improvement: string | null
  repairSerial: string | null
  /** 改善時間在未來：預計改善，尚未生效 */
  planned?: boolean
}

export type EventsResponse = {
  summary: { escalatedOpen: number; improved: number; totalEvents: number }
  /** 各「變化後 Level」的筆數（不受 levelAfter 篩選影響） */
  levelCounts?: Record<string, number>
  items: EventItem[]
}

export type ChangeWindow = 'day' | 'week' | 'month' | 'year'

/** 站別柱狀圖：設備代碼＋站別名稱；同名站可能是不同設備 */
/** 站別：station＝KPOV 庫站名；displayName＝現場名稱（資料集有指定才不同，v2.25）；attribute＝CTP／OP */
export type StationRef = { equipmentCode: string; station: string; displayName: string; attribute: string }
/** 依 Level 的筆數，鍵為 '0'～'3' */
export type StationLevelCounts = Record<string, number>
/** 各站 KPOV 個數：counts＝基準 Level，current＝現況 Level */
export type StationKpovLevels = {
  stations: (StationRef & { counts: StationLevelCounts; current: StationLevelCounts })[]
  unrated: number
  unratedCurrent: number
}
export type Paged<T> = { page: number; pageSize: number; total: number; pages: number; items: T[] }

/** 完成期限（spec §17）：8D 預計完成 vs 實際完成 */
export type DueKey = 'planned' | 'ontime' | 'overdue' | 'overdue_open' | 'lt7' | 'd7_14' | 'gt14'
export type Due = {
  status: 'planned' | 'ontime' | 'overdue'
  overdueDays: number
  bucket: 'lt7' | 'd7_14' | 'gt14' | null
  plannedAt: string
  doneAt: string | null
}
export type DueStats = Record<Exclude<DueKey, 'ontime'>, number>

/** 製程風險管理／客訴案件管理的篩選（日期為 YYYY-MM-DD，起訖皆含） */
export type ListFilter = {
  occurredFrom: string
  occurredTo: string
  /** 製程＝機種；客訴＝客戶 */
  groups: string[]
  stations: string[]
  kpovs: string[]
  improvedFrom: string
  improvedTo: string
  due: DueKey | ''
  /** v2.38：只看系統新增（system）或與 Excel 重複待決定（pending） */
  source?: RecordSource
}

export type RecordSource = '' | 'system' | 'pending'

export type KpovStat = { name: string; count: number; nos: string[] }

export type FilteredPaged<T> = Paged<T> & {
  dueStats: DueStats
  /** 完成率（製程：8D 有實際完成）／結案率（客訴：改善判定 OK）；與圓餅同一組篩選結果 */
  rate: { done: number; total: number }
  /** v2.45：KPOV 分布（同名合併，多到少）；不受 KPOV 與完成期限篩選影響 */
  kpovStats: KpovStat[]
  options: { groups: string[]; stations: string[]; kpovs: { value: string; label: string }[] }
  /** v2.38：系統新增、與 Excel 重複待決定的筆數（不受篩選影響） */
  sourceCounts: { system: number; pending: number }
}

function listParams(f: ListFilter, page: number) {
  return {
    occurredFrom: f.occurredFrom || undefined,
    occurredTo: f.occurredTo || undefined,
    group: f.groups,
    station: f.stations,
    kpov: f.kpovs,
    improvedFrom: f.improvedFrom || undefined,
    improvedTo: f.improvedTo || undefined,
    due: f.due || undefined,
    source: f.source || undefined,
    page: String(page),
  }
}

export type LevelShift = { before: number | null; after: number | null; planned: boolean }

/**
 * 四張措施表（高風險、已改善、客訴問題追蹤、製程問題追蹤）共用的一列：
 * 高風險站別｜高風險KPOV｜Level(原)｜緊急措施｜長期措施｜措施層別｜Level(變化後)｜改善時間｜客訴筆數
 */
export type MeasureRow = {
  station: string | null
  kpovNo: string | null
  kpovName: string | null
  equipmentCode: string | null
  /** 是否對應到 KPOV 庫；客訴未填設備ID／KPOV 編號者為 false */
  mapped: boolean
  levelOrig: LevelShift | null
  /** 緊急措施與緊急措施時間（修護報表 BM／BN；客訴報表同名欄） */
  emergency: TimedText
  /** 長期措施＝改善措施與改善時間（修護報表 BR／BQ；客訴報表同名欄） */
  longTerm: TimedText
  /** 措施層別：一律由 Excel 8D 區塊的管理解／技術解組成，唯讀 */
  layer: { summary: string | null }
  levelChanged: LevelShift | null
  improvedAt: string | null
  improvePlanned: boolean
  improveOverdue: boolean
  complaintCount: number
  repairSerial: string | null
  /** 開 8D 明細用：維修列有 repairId，客訴列有 complaintId */
  repairId: number | null
  complaintId: number | null
  occurredAt: string | null
  /** 等級異動總覽中由 PCN 產生的列（v2.19），沒有 8D 明細可開 */
  source?: 'PCN'
}

export type TimedText = { text: string | null; at: string | null }

/** 8D 區塊一側（現狀或改善後）的盤查內容 */
export type EightDSide = {
  bigY: { item: string | null; method: string | null; score: number | null }
  smallY: { kpov: string | null; method: string | null; score: number | null }
  level: number | null
  kpiv: {
    factor: string | null
    foolproof: string | null
    foolproofDesc: string | null
    monitor: string | null
    monitorDesc: string | null
    level: string | null
  }
}

/** 8D：現狀盤查 → 原因 → 改善對策 → 改善後盤查（客訴與維修共用） */
export type EightD = {
  processUnit: string | null
  before: EightDSide
  causes: { occur: string | null; escape: string | null }
  /** 原因分析的風險欄位（v2.49，只在系統上填） */
  risk: {
    check: string | null
    verdict: string | null
    range: string | null
    productQty: number | null
    assessment: string | null
    action: string | null
    doneText: string | null
  }
  measures: {
    mgmtVerdict: string | null
    mgmt: string | null
    tech: {
      ccscInterception: string | null
      kpovDesignElimination: string | null
      kpovInterception: string | null
      kpivFoolproof: string | null
      kpivSmart: string | null
    }
    content: string | null
    owner: string | null
    plannedText: string | null
    doneText: string | null
    plannedAt: string | null
    doneAt: string | null
    effectiveness: string | null
  }
  after: EightDSide
  verdict: string | null
}

/** 8D 在系統上的修改（v2.37）：哪些欄位改過、誰最後改、最近 20 筆修改紀錄 */
export type EightDEditInfo = {
  /** 改過的欄位（後端欄位名，例 countermeasure、small_y_score_after） */
  edited: string[]
  /** v2.38：系統新增的紀錄（8D 直接寫在紀錄上、沒有 Excel 原值可還原） */
  system?: boolean
  editedBy: string | null
  editedAt: string | null
  log: {
    action: 'save' | 'revert'
    user: string | null
    at: string | null
    changes: { field: string; old: string | number | null; new: string | number | null }[]
  }[]
}

export type EightDKind = 'repair' | 'complaint'

/** 8D 表單：key 為後端欄位名，值一律字串（空字串＝不填） */
export type EightDForm = Record<string, string>

/** 儲存 8D 不合格（422）：errors 為 {欄位: 訊息} */
export class EightDFormError extends Error {
  constructor(
    message: string,
    public errors: Record<string, string>,
  ) {
    super(message)
  }
}

/** v2.38：紀錄來源與新增者；Excel 也有同一筆時的對照（pending） */
export type RecordInfo = {
  origin: 'system' | 'excel'
  createdBy: string | null
  createdAt: string | null
  canDelete: boolean
  canResolve: boolean
  prefer: 'system' | null
  pending: { field: string; section: '8d' | 'base'; label: string; system: string | null; excel: string | null }[]
}

export type RecordKind = EightDKind

/** 短期（short）、長期（long）對策照片（v2.42） */
/** basic 基本資料、action 改善對策（v2.48）；short 短期、long 長期對策 */
export type MeasurePhotoSlot = 'short' | 'long' | 'basic' | 'action'
export type MeasurePhoto = { id: number; slot: MeasurePhotoSlot; url: string; uploadedBy: string; uploadedAt: string }
/** 每一種對策最多幾張（同後端 MAX_PER_SLOT） */
export const MEASURE_PHOTO_MAX = 6

/** 新增表單的選項：這條線的 KPOV × 設備、偵測方式字典 */
export type RecordFormOptions = {
  kpovs: { kpovNo: string; equipmentCode: string | null; station: string; name: string; processUnit: string | null }[]
  methods: { name: string; score: number }[]
}

/** 新增紀錄不合格（422：errors 為 {欄位: 訊息}）或已存在（409：existingId） */
export class RecordFormError extends Error {
  constructor(
    message: string,
    public errors: Record<string, string> = {},
    public existingId: number | null = null,
  ) {
    super(message)
  }
}

/** 單筆維修明細（GET /repairs/{id}） */
export type RepairRecord = {
  id: number
  serialNo: string | null
  month: string | null
  productModel: string | null
  workOrder: string | null
  line: string | null
  team: string | null
  testedAt: string | null
  defectDesc: string | null
  productDefectDesc: string | null
  repairPartLocation: string | null
  responsibility: string | null
  defectCause: string | null
  subCategory: string | null
  technician: string | null
  repairedAt: string | null
  countermeasure: string | null
  responsibleDept: string | null
  remark: string | null
  defectCode: string | null
  productDefectCode: string | null
  station: string | null
  equipmentCode: string | null
  kpovNo: string | null
  emergencyMeasure: string | null
  emergencyMeasureAt: string | null
  improvement: string | null
  improvementAt: string | null
  eightD: EightD | null
  eightDEdit?: EightDEditInfo
  record?: RecordInfo
  photos?: MeasurePhoto[]
}

export type ComplaintSummary = Paged<MeasureRow> & {
  /** 各 Level 客訴筆數（依改善後 Level）＋ total */
  levelCounts: Record<string, number>
}

export type ProcessSummary = Paged<MeasureRow> & {
  levelCounts: { current: Record<string, number>; total: number }
}

export type Complaint = {
  id: number
  seq: number | null
  /** 產品序號（客訴報表序號欄填 13 碼英數時，v2.17）；有值時取代流水號顯示 */
  serialNo: string | null
  reportNo: string | null
  complainedAt: string | null
  customer: string | null
  category: string | null
  item: string | null
  processUnit: string | null
  productKpov: string | null
  levelBefore: number | null
  levelAfter: number | null
  owner: string | null
  plannedAt: string | null
  doneAt: string | null
  plannedText: string | null
  doneText: string | null
  effectiveness: string | null
  equipmentCode: string | null
  kpovNo: string | null
  emergencyMeasure: string | null
  emergencyMeasureAt: string | null
  improvement: string | null
  improvementAt: string | null
  /** 清單才有：KPOV 對應的站別（對不到時為製程單元）、KPOV 名稱、完成期限 */
  station?: string | null
  kpovName?: string | null
  due?: Due | null
  eightD: EightD | null
  /** 只有單筆明細（GET /complaints/{id}）會帶 */
  eightDEdit?: EightDEditInfo
  record?: RecordInfo
  photos?: MeasurePhoto[]
  /** 清單才有（v2.38） */
  origin?: 'system' | 'excel'
  pending?: boolean
  site: string | null
  plant: string | null
  causeOccur: string | null
  causeEscape: string | null
  countermeasure: string | null
  verdict: string | null
  before: {
    bigYItem: string | null
    bigYMethod: string | null
    bigYScore: number | null
    smallYMethod: string | null
    smallYScore: number | null
  }
  after: { smallYMethod: string | null; smallYScore: number | null; bigYMethod: string | null; bigYScore: number | null }
}

export type RepairRow = {
  id: number
  testedAt: string | null
  serialNo: string | null
  productModel: string | null
  line: string | null
  station: string | null
  equipmentCode: string | null
  kpovNo: string | null
  kpovName: string | null
  defectDesc: string | null
  emergencyMeasure: string | null
  emergencyMeasureAt: string | null
  improvement: string | null
  improvedAt: string | null
  improvePlanned: boolean
  levelBefore: number | null
  levelAfter: number | null
  due: Due | null
  origin: 'system' | 'excel'
  pending: boolean
}

export type RepairDetail = {
  serialNo: string | null
  productDefectDesc: string | null
  subCategory: string | null
  defectCause: string | null
  countermeasure: string | null
  remark: string | null
  technician: string | null
  improvement: string | null
}

/** PCN / ECN 變更紀錄（時間軸）。v2.19 起 PCN 的切入後偵測度計入等級，結果在 counted；ECN 只供顯示 */
export type ChangeRecord = {
  kind: 'PCN' | 'ECN'
  effectiveAt: string | null
  ecnNo: string | null
  content: string | null
  station: string | null
  plantWide: boolean
  smallYBefore: string | null
  bigYBefore: string | null
  levelBefore: string | null
  smallYAfter: string | null
  bigYAfter: string | null
  levelAfter: string | null
  /** PCN 計入等級的結果：前＝當時系統等級，後＝切入後偵測度算出的等級；對不到 KPOV 或偵測度缺值時為 null */
  counted?: {
    levelBefore: number | null
    levelAfter: number
    transition: 'ESCALATED' | 'IMPROVED' | 'UNCHANGED'
    smallYBefore: number | null
    bigYBefore: number | null
    smallYAfter: number
    bigYAfter: number
  } | null
}

export type CheckStatus = 'ok' | 'warn' | 'overdue' | 'never'

export type SlotState = 'ok' | 'warn' | 'missed' | 'current' | 'upcoming'

export type CheckSlot = {
  start: string
  end: string
  state: SlotState
  inspectedAt: string | null
  photoUrl: string | null
}

export type CheckShift = { name: string; label: string; start: string; end: string; ended: boolean }

export type CheckMonitorRow = {
  id: number
  station: string | null
  attribute: string | null
  equipmentCode: string | null
  kpovNo: string | null
  kpovName: string | null
  level: string | null
  /** level3＝Level 3 高風險項目；param＝設備參數 4、5 級 */
  kind: CheckItemKind
  /** 適用機種；空＝全部 */
  models: string[]
  checkContent: string
  /** KPIV(x) 管控等級，例「A: 防呆防錯+智能」 */
  kpivControlLevel: string | null
  frequency: string | null
  intervalHours: number
  status: CheckStatus
  lastResult: 'ok' | 'warn' | null
  lastInspectedAt: string | null
  lastPhotoUrl: string | null
  lastNote: string | null
  nextDueAt: string | null
  overdue: boolean
  /** 每日一次的項目只在當天第一班要點（v2.26）；false＝本班免點檢，slots 為空 */
  dueThisShift?: boolean
  /** 本班免點檢的原因 */
  skipReason?: string | null
  /** 本班各時段（2 小時一格），每格完成 = 一格進度 */
  slots: CheckSlot[]
  completed: number
  progress: number
  count24h: number
}

export type CheckItemKind = 'level3' | 'param'

/** 點檢項目設定（高風險項參數設定 → 點檢項目設定） */
export type CheckItemSetting = {
  id: number
  kind: CheckItemKind
  station: string | null
  equipmentCode: string | null
  kpovNo: string | null
  /** param 為參數名稱 */
  kpovName: string | null
  checkContent: string
  grade: string | null
  frequency: string | null
  /** 空＝全部 */
  shifts: string[]
  models: string[]
  active: boolean
  origin: 'excel' | 'system'
  updatedBy: string | null
  updatedAt: string | null
}

export type CheckItemSettings = {
  dataset: string
  editable: boolean
  shifts: string[]
  models: string[]
  frequencies: string[]
  grades: Record<CheckItemKind, string[]>
  stations: { equipmentCode: string; name: string; kpovs: { kpovNo: string; kpovName: string; level: number | null }[] }[]
  items: CheckItemSetting[]
}

/** 1pcs 停線清單 */
export type StopItem = {
  id: number
  station: string
  processUnit: string | null
  kpovName: string
  kpovNo: string | null
  level: number
  reason: string
  photoUrl: string | null
  updatedBy: string | null
  updatedAt: string
}

export type StopList = {
  dataset: string
  line: string
  editable: boolean
  stations: string[]
  processUnits: string[]
  kpovs: { kpovNo: string; kpovName: string | null }[]
  items: StopItem[]
}

export type StopItemIn = {
  station: string
  processUnit: string
  kpovName: string
  kpovNo: string
  level: string
  reason: string
  /** 新選的圖；null＝不換 */
  file: File | null
  removePhoto: boolean
  updatedAt: string
}

export type CheckItemIn = {
  kind: CheckItemKind
  equipmentCode: string
  kpovNo: string | null
  paramName: string
  checkContent: string
  grade: string
  frequency: string
  shifts: string[]
  models: string[]
  updatedAt: string | null
}

export type CheckMonitorResponse = {
  items: CheckMonitorRow[]
  /** 這條線可選的機種；空＝不分機種 */
  models: string[]
  summary: { total: number; progress: number; missedSlots: number; warnSlots: number }
  shift: CheckShift
}

export type HistoryResponse = {
  kpovNo: string
  kpovName: string
  equipmentCode: string | null
  station: string
  /** 現場名稱（v2.25）；與 station 相同表示沒有另外指定 */
  displayName?: string
  attribute: string | null
  targetId: string
  baseline: { smallY: { score: number | null }; bigY: { score: number | null }; level: number | null }
  events: {
    type: 'DEGRADE' | 'IMPROVE' | 'PCN'
    effectiveAt: string
    transition: string
    levelBefore: number | null
    levelAfter: number
    smallY: { method: string | null; score: number }
    bigY: { method: string | null; score: number }
    smallYBefore: { method: string | null; score: number | null }
    bigYBefore: { method: string | null; score: number | null }
    defectDesc: string | null
    improvement: string | null
    repairSerial: string | null
    repair: RepairDetail | null
  }[]
  changes?: ChangeRecord[]
  current: { level: number | null }
  target: { level: number | null }
}

/** Level 3 管理（spec §38） */
/** 一台設備的最高等級與各參數（1～5 級，和品控力 Level 0～3 不同）；audited=false＝盤查表沒有這一站 */
export type KpivDeviceLevel = {
  level: number | null
  risk: string | null
  audited: boolean
  params: { param: string; level: number | null }[]
}
export type Level3Photo = { id: number; url: string; uploadedBy: string; uploadedAt: string }
export type Level3Item = {
  station: string
  attribute: string | null
  equipmentCode: string | null
  kpovNo: string | null
  kpovName: string
  levelBaseline: number | null
  levelCurrent: number
  kpiv: KpivDeviceLevel
  /** 最近一次等級真的改變；沒有變化過為 null */
  lastChange: { date: string; type: string; label: string; before: number | null; after: number } | null
  photo: Level3Photo | null
}
export type Level3List = { dataset: string; total: number; withPhoto: number; hasKpiv: boolean; items: Level3Item[] }

export type PhotoInspection = {
  id: number
  equipmentCode: string
  station: string
  kpovNo: string | null
  checkContent: string
  /** 拍照時選的機種 */
  productModel: string | null
  /** 目前點檢項目的 KPIV(x) 管控等級 */
  kpivControlLevel: string | null
  status: 'ok' | 'warn'
  /** 回報異常時填的說明（點檢後不可改） */
  note: string | null
  /** 緊急措施：工程師在點檢看板補填，可修改 */
  emergencyMeasure: string | null
  emergencyMeasureBy: string | null
  emergencyMeasureAt: string | null
  photoUrl: string
  inspectedAt: string
}

/** 點檢儀表板良率卡片：依設備（站別）彙總 */
/** 點檢看板趨勢與分布（spec §18） */
export type CheckTrend = {
  days: number
  since: string
  /** 起算日（YYYY-MM-DD）：之前為試運行，異常次數與漏點檢都不算 */
  countFrom: string
  excludeOffDays: boolean
  trackingFrom: string | null
  series: { date: string; warn: number; inspected: number; missed: number; expected: number }[]
  items: {
    station: string | null
    equipmentCode: string
    kpovNo: string | null
    checkContent: string | null
    kpivControlLevel: string | null
    total: number
    warn: number
  }[]
  /** 有漏點檢的點檢項目，依漏點檢次數由多到少（v2.50）；due＝已到點檢時間的次數 */
  missedItems: {
    station: string | null
    equipmentCode: string | null
    kpovNo: string | null
    checkContent: string | null
    missed: number
    due: number
  }[]
  totals: { total: number; ok: number; warn: number; missed: number; due: number; /** 期間內匯入的歷史點檢次數（spec §19） */ imported: number }
}

export type PhotoInspectionStat = {
  equipmentCode: string
  station: string
  total: number
  okCount: number
  warnCount: number
  okRate: number
  /** 其中由「匯入歷史點檢數量」補回的次數（spec §19） */
  importedCount: number
}

/** 匯入歷史點檢數量（spec §19，最高權限管理者） */
export type CountImportSummary = {
  dataset: string
  total: number
  files: { source: string | null; count: number; okCount: number; warnCount: number; from: string; to: string; importedAt: string; importedBy: string | null }[]
}
export type CountImportResult = {
  dataset: string
  source: string
  added: number
  addedOk: number
  addedWarn: number
  duplicates: number
  /** 勾選覆蓋時清掉的先前匯入筆數 */
  replaced: number
  invalid: number
  invalidReasons: string[]
  stations: { equipmentCode: string; station: string; okCount: number; warnCount: number }[]
  summary: CountImportSummary
}

export class ApiError extends Error {
  /** HTTP 狀態碼；連不上伺服器時沒有 */
  readonly status?: number

  constructor(message?: string, status?: number) {
    super(message)
    this.status = status
  }
}

export type Role = 'super_admin' | 'manager' | 'plant_admin' | 'user'

/** 班別：start 為廠區時間 HH:MM；exportName＝匯出報表用的名稱（例：日班 → 白班） */
export type ShiftDef = { name: string; start: string; hours: number; exportName: string }

/** 產線設定（v2.25，spec §30）：每條線各自的班別（帶生效日）、點檢起算日、不生產星期、站別現場名稱與順序 */
export type LineSettings = {
  dataset: string
  editable: boolean
  stored: boolean
  updatedBy: string | null
  updatedAt: string | null
  utcOffset: number
  checkFrom: string
  /** 0＝週一 … 6＝週日 */
  offWeekdays: number[]
  today: string
  defaultShifts: ShiftDef[]
  shiftVersions: { effectiveFrom: string; shifts: ShiftDef[] }[]
  todayShifts: ShiftDef[]
  currentShift: string
  stations: StationRef[]
}

export type LineSettingsIn = {
  checkFrom: string
  offWeekdays: number[]
  stations: { equipmentCode: string; displayName: string }[]
}

/** Level 0～3 的 KPOV 數 */
export type LevelTuple = [number, number, number, number]
/** 總覽（v2.40，spec §45）：Level 2／3 的一個 KPOV */
export type OverviewBubble = {
  key: string
  dataset: string
  kpovNo: string | null
  kpovName: string
  station: string
  equipmentCode: string
  level: number
  /** 基準 Level；現況比它大就是惡化中 */
  levelBaseline: number | null
  /** 有 Block 還沒解除（v2.67） */
  blocked: boolean
  smallY: number
  bigY: number
  score: number
  repairs: number
  complaints: number
}
export type OverviewChecks = {
  inspected: number
  warn: number
  warnRate: number | null
  /** 已到點檢時間的格數（不含進行中與未到的時段） */
  due: number
  missed: number
  missedRate: number | null
  items: { checkContent: string; warn: number }[]
}
export type OverviewResponse = {
  path: string[]
  level: 'company' | 'plant' | 'factory' | 'line'
  window: ChangeWindow
  since: string
  lines: string[]
  levels: LevelTuple
  unrated: number
  repairs: number
  complaints: number
  /** Block 未解除的維修筆數，不隨期間改變 */
  openRepairs: number
  /** 短期對策還沒下完的客訴筆數，不隨期間改變 */
  openComplaints: number
  bubbles: OverviewBubble[]
  checks: OverviewChecks
}
/** 數字卡用的分子與分母；一條線、一個廠或全公司都是同一個形狀 */
export type BoardCounts = {
  levels: LevelTuple
  /** 惡化中：現況比基準嚴重，含已到 Level 3 的 */
  worsened: number
  eightD: { done: number; total: number; overdue: number }
  checks: { inspected: number; warn: number; due: number; missed: number }
}
/** trend 對應 PlantBoardData.buckets；kpovs 是同一段時間的筆數 */
export type BoardRecords = { trend: number[]; kpovs: { name: string; count: number }[] }
/** 總覽 Delta 層的各廠彙總（v2.52，spec §57）；固定 WJ1～WJ8，沒有資料的廠為 0 */
export type PlantRow = BoardCounts & {
  plant: string
  lines: number
  byLine: (BoardCounts & { dataset: string })[]
  complaints: number
  repairs: BoardRecords
  complaintRecords: BoardRecords
  /** 依 PlantBoardData.buckets；levels／worsened 為每段結束時的狀態，eightD 依不良發生日（v2.69） */
  history: {
    levels: LevelTuple[]
    worsened: number[]
    eightD: BoardCounts['eightD'][]
    checks: BoardCounts['checks'][]
  }
  /** 現在仍惡化的 KPOV 項數，加總等於 worsened */
  worsenedKpovs: { name: string; count: number }[]
}
/** buckets：YYYY-MM（期間為年）或 YYYY-MM-DD */
export type PlantBoardData = { window: ChangeWindow; buckets: string[]; plants: PlantRow[] }
/** 模塊頁（v2.41，spec §46）：只算看得到的廠區 */
export type ModuleKpis = {
  lines: number
  level3: number
  /** 設備參數 4、5 級的台數；還沒匯入盤查表時為 null */
  highGradeDevices: number | null
}

export type AuthUser = {
  id: number
  username: string
  displayName: string
  role: Role
  roleLabel: string
  plant: string | null
  isActive: boolean
  createdAt: string | null
  lastLoginAt: string | null
}

/** 資料集＝一條線的生效資料，例 WJ1-DCS-PM1 */
export type DatasetInfo = {
  key: string
  plant: string
  factory: string
  line: string
  filename: string
  importedAt: string | null
}

export const PLANTS = ['WJ1', 'WJ2', 'WJ3', 'WJ4', 'WJ5', 'WJ6', 'WJ7', 'WJ8'] as const

// ── 風險優先分數（v2.28，spec §33）──
/** Excel 填寫檢查結果（v2.29，spec §34） */
export type CheckLevel = 'error' | 'warn' | 'info'
export type CheckIssue = {
  id: number
  level: CheckLevel
  sheet: string | null
  title: string
  detail: string
  where: string
  fix: string
  features: string[]
  items: string[]
  moreItems: number
}
export type CheckFeature = {
  key: string
  label: string
  needs: string
  status: 'ok' | 'note' | 'partial' | 'blocked' | 'nodata'
  issues: number[]
}
/** KPOV 字典（v2.31，spec §36）：全公司共用的 KPOV 總表 */
export type KpovMasterCounts = { added: number; removed: number; renamed: number; changed: number }
export type KpovMasterVersion = {
  id: number
  label: string
  filename: string
  rowCount: number
  counts: KpovMasterCounts
  isActive: boolean
  importedBy: string | null
  importedAt: string
}
/** 匯入前的差異；各類明細最多 detailLimit 筆，總數看 counts */
export type KpovMasterDiff = {
  label: string
  filename: string
  rowCount: number
  currentLabel: string | null
  unchanged: boolean
  counts: KpovMasterCounts
  detailLimit: number
  added: { kpovNo: string; kpovName: string; processUnit: string | null }[]
  /** usedBy：生效資料還在用這個編號的線 */
  removed: { kpovNo: string; kpovName: string; processUnit: string | null; usedBy: string[] }[]
  /** variantOnly：只是簡繁或空白寫法不同 */
  renamed: { kpovNo: string; before: string; after: string; variantOnly: boolean }[]
  changed: { kpovNo: string; kpovName: string; fields: { field: string; before: string | null; after: string | null }[] }[]
}
export type KpovMasterInfo = {
  version: KpovMasterVersion | null
  processCategories: {
    name: string | null
    count: number
    processUnits: { name: string | null; nameCn: string | null; nameEn: string | null; count: number }[]
  }[]
}
export type KpovMasterUsage = {
  station: string | null
  equipmentCode: string | null
  attribute1: string | null
  kpovName: string | null
  levelBaseline: number | null
  levelCurrent: number | null
}
export type KpovMasterItem = {
  kpovNo: string
  kpovName: string
  category: string | null
  processCategory: string | null
  processUnit: string | null
  processUnitCn: string | null
  processUnitEn: string | null
  processNature: string | null
  attribute: string | null
  attribute1: string | null
  spuSeq: string | null
  spuEdms: string | null
  /** null＝沒有線別資料，不知道；空陣列＝這條線沒有用到 */
  usage: KpovMasterUsage[] | null
}
export type KpovMasterSearch = {
  version: { id: number; label: string } | null
  dataset: string | null
  total: number
  page: number
  pageSize: number
  items: KpovMasterItem[]
}
/** 匯入時才發現有編號消失（預覽之後字典又被更新過）；diff 是最新的差異 */
export class KpovMasterRemovedError extends ApiError {
  diff: KpovMasterDiff
  constructor(message: string, diff: KpovMasterDiff) {
    super(message)
    this.diff = diff
  }
}

export type ImportCheck = {
  filename: string
  dataset: string | null
  checkedAt: string
  importable: boolean
  summary: Record<CheckLevel, number>
  features: CheckFeature[]
  issues: CheckIssue[]
  rowCounts: Record<string, number>
  levelEvents: { total: number; escalated: number; improved: number; unchanged: number } | null
  /** 全廠固定的偵測方式字典（系統內建） */
  dictionary: { method: string; score: number }[]
}

export type RiskTier = 'must' | 'priority' | 'watch'

export type RiskFactors = {
  level: number
  smallY: number | null
  bigY: number | null
  depth: number
  repairs: number
  complaints: number
  checkWarn: number
  checkMissed: number
  overdueDays: number
  changes: number
  escalation: { from: number | null; to: number; at: string } | null
}

export type RiskItem = {
  key: string
  kpovNo: string | null
  kpovName: string
  station: string
  equipmentCode: string | null
  attribute: string | null
  factors: RiskFactors
  score: number
  points: Record<'level' | 'depth' | 'repair' | 'complaint' | 'check' | 'overdue' | 'pcn', number>
  forced: string[]
  reasons: string[]
  tier: RiskTier
  overflow: boolean
}

export type RiskCounts = Record<RiskTier, number> & { below: number; total: number }

export type RiskWeights = Record<string, number>

export type RiskPriority = {
  dataset: string
  generatedAt: string
  weights: RiskWeights
  maxScore: number
  tierLabels: Record<RiskTier, string>
  counts: RiskCounts
  items: RiskItem[]
  snapshot: { week: string; takenAt: string | null }
}

export type RiskParam = {
  key: string
  group: string
  label: string
  default: number
  min: number
  max: number
  unit: string
  hint: string
}

export type RiskSettings = {
  groups: Record<string, string>
  params: RiskParam[]
  weights: RiskWeights
  defaults: RiskWeights
  maxScore: number
  editable: boolean
  updatedBy: string | null
  updatedAt: string | null
  judgements: { total: number; mine: number; minForSearch: number }
  snapshots: { week: string; takenAt: string | null; count: number }[]
}

export type RiskPreview = {
  dataset: string
  maxScore: number
  before: RiskCounts
  after: RiskCounts
  diff: {
    key: string
    kpovNo: string | null
    kpovName: string
    station: string
    fromTier: RiskTier | null
    toTier: RiskTier | null
    fromScore: number | null
    toScore: number
  }[]
}

export type RiskPairSide = {
  key: string
  kpovNo: string | null
  kpovName: string
  station: string
  equipmentCode: string | null
  factors: RiskFactors
  facts: string[]
  forced: string[]
}

export type RiskPair = {
  a: RiskPairSide | null
  b: RiskPairSide | null
  progress: { mine: number; total: number; minForSearch: number }
}

/** AI 風險助理（試用，v2.30，spec §35） */
export type AgentStatus =
  | { enabled: false }
  | {
      enabled: true
      model: string
      fake: boolean
      maxSteps: number
      dailyLimit: number
      remainingToday: number
      tools: { name: string; description: string }[]
    }

export type AgentRunStatus = 'running' | 'done' | 'failed' | 'stopped_limit'

export type AgentStep = {
  n: number
  round: number
  tool: string
  args: Record<string, unknown>
  status: 'ok' | 'rejected' | 'error'
  summary: string
  ms: number
}

export type AgentVerifyItem = { text: string; start: number; end: number; verified: boolean }

export type AgentVerification = {
  items: AgentVerifyItem[]
  checked: number
  verified: number
  unverified: number
  skipped: number
  rate: number | null
}

export type AgentRunSummary = {
  id: number
  dataset: string
  username: string
  kind: 'weekly_explain' | 'question'
  question: string | null
  status: AgentRunStatus
  model: string
  createdAt: string
  finishedAt: string | null
  stepCount: number
  verifiedRate: number | null
}

export type AgentRun = AgentRunSummary & {
  answer: string | null
  error: string | null
  verification: AgentVerification | null
  steps: AgentStep[]
  inputTokens: number
  outputTokens: number
}

export type GridSearchResult = {
  judgements: number
  minJudgements: number
  enough: boolean
  evaluated: number
  current: { agree: number; rate: number | null }
  best: { agree: number; rate: number | null }
  tied: number
  changes: { key: string; label: string; from: number; to: number }[]
  ranges: { key: string; label: string; current: number; min: number; max: number }[]
  suggested: RiskWeights
}

/** fetch 本身失敗（斷網、伺服器連不上）時換成中文訊息；AbortError 等其他錯誤照原樣丟出 */
async function request(input: string, init?: RequestInit): Promise<Response> {
  // 空白模式（DQA）不讀也不寫後端的資料，按鈕漏停用時也擋得住
  if (isBlank() && !isShared(input.slice(BASE.length))) throw new ApiError(BLANK_HINT)
  try {
    return await apiFetch(input, init)
  } catch (err) {
    if (err instanceof TypeError) throw new ApiError('無法連線到伺服器，請確認網路後再試')
    throw err
  }
}

/** 錯誤回應的內容；不是 JSON（代理伺服器的 HTML、純文字 500）時是空物件 */
const readBody = (res: Response) => res.json().catch(() => ({}))

/**
 * 錯誤回應 → 顯示給使用者的訊息：字串 detail、422 清單的 msg、物件的 message；
 * 都沒有時用中文預設訊息加 HTTP 狀態碼（HTTP/2 沒有 statusText，不能拿它當訊息）。
 */
function errorText(res: Response, body: unknown, fallback: string): string {
  const detail = (body as { detail?: unknown } | null)?.detail
  let text: unknown = detail
  if (Array.isArray(detail)) text = detail.map((d: { msg?: string }) => d?.msg).filter(Boolean).join('；')
  else if (detail && typeof detail === 'object') text = (detail as { message?: unknown }).message
  return typeof text === 'string' && text.trim() ? text : `${fallback}（HTTP ${res.status}）`
}

async function send<T>(method: string, path: string, body: unknown, fallback: string): Promise<T> {
  const res = await request(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await readBody(res)
  if (!res.ok) {
    throw new ApiError(errorText(res, data, fallback), res.status)
  }
  return data as T
}

async function get<T>(path: string, params: Record<string, string | string[] | undefined> = {}): Promise<T> {
  const blank = isBlank() ? blankData(path, params) : undefined
  if (blank !== undefined) return blank as T
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    // 陣列＝多選，以重複的參數送出（?station=A&station=B）
    if (Array.isArray(value)) value.forEach((v) => search.append(key, v))
    else if (value) search.set(key, value)
  }
  const query = search.toString()
  const res = await request(`${BASE}${path}${query ? `?${query}` : ''}`)
  if (!res.ok) {
    throw new ApiError(errorText(res, await readBody(res), '請求失敗'), res.status)
  }
  return res.json() as Promise<T>
}

/** 廣播跑馬燈的關注項目（spec §16，v2.7） */
export type OverviewAlert = {
  /** 哪一條線、該線的班別名稱（v2.40） */
  dataset: string
  shift: string
  /** block：1pcs 異常停線；維修的短期對策填好、或下一次點檢正常才消失（v2.66、v2.78） */
  kind: 'block' | 'missed' | 'warn' | 'escalatedL3' | 'level3New'
  station: string | null
  equipmentCode: string | null
  kpovNo: string | null
  /** 點檢內容（漏點檢／點檢異常）或 KPOV 名稱（Level 3） */
  text: string | null
  /** 當班漏點檢的時段數／點檢異常次數 */
  count?: number
  levelBefore?: number | null
  levelAfter?: number
  /** block 的來源：repair 維修不良、check 1pcs 停線清單的項目點檢異常 */
  source?: 'repair' | 'check'
  checkItemId?: number
  checkContent?: string
  /** block：不良發生前的 Level（check 為清單上填的）與那筆維修 */
  level?: number
  repairId?: number
  serialNo?: string | null
}

export type OverviewBroadcast = {
  window: ChangeWindow
  alerts: OverviewAlert[]
  /** 當班說明，例：白班；各線班別不同時為「當班」 */
  shiftLabel: string
}

type Scope = { station?: string; line?: string; attribute?: string; target?: string }

// ---- 設備參數等級庫（v2.36，spec §41） ----
export type EquipLibVersion = {
  id: number
  filename: string
  rowCount: number
  warnings: string[]
  importedBy: string | null
  importedAt: string
  isActive?: boolean
}
export type EquipOption = { value: string; label: string; count: number }
type EquipLibMeta = { plant: string; canImport: boolean; history: EquipLibVersion[]; version: EquipLibVersion | null }
export type KpivGradeRow = {
  rowNo: number
  productFactory: string | null
  line: string | null
  spu: string | null
  station: string | null
  deviceName: string | null
  deviceNo: string | null
  param: string | null
  grade: number | null
  gradeText: string | null
  /** 這台設備所有參數中最高的一級 */
  deviceGrade: number | null
  remark: string | null
}
export type KpivGradeView = EquipLibMeta & {
  options: { productFactories: EquipOption[]; spus: EquipOption[]; lines: EquipOption[] } | null
  stats: { devices: number; params: number; grades: Record<string, number>; ungraded: number } | null
  rows: KpivGradeRow[]
}
export type QcResult = 'match' | 'mismatch' | 'unrated' | 'unfilled' | 'unreadable'
export type QcRow = {
  rowNo: number
  line: string | null
  deviceNo: string | null
  model: string | null
  modelDesc: string | null
  processUnit: string | null
  category: string | null
  kpov: string | null
  kpovNo: string | null
  smallY: number | null
  smallYRaw: string | null
  bigY: number | null
  bigYRaw: string | null
  ccScReason: string | null
  /** 系統依小y／大Y 偵測度算出的品控力等級（答案） */
  computedLevel: number | null
  /** 使用者在盤點表填的原文，只用來比對 */
  filledLevel: string | null
  filledLevelValue: number | null
  result: QcResult
}
export type QcView = EquipLibMeta & {
  options: { lines: EquipOption[]; units: EquipOption[]; devices: EquipOption[] } | null
  stats: { rows: number; devices: number; levels: Record<string, number>; results: Record<QcResult, number> } | null
  rows: QcRow[]
}

export const api = {
  kpov: (p: Scope & { view: string; level?: string; deviatedOnly?: string; window?: ChangeWindow }) =>
    get<{ total: number; items: KpovItem[] }>('/kpov', p),
  history: (kpovNo: string, equipmentCode: string) =>
    get<HistoryResponse>(`/kpov/${encodeURIComponent(kpovNo)}/${encodeURIComponent(equipmentCode)}/history`),
  events: (p: Scope & { levelAfter?: string }) => get<EventsResponse>('/events', p),
  complaintSummary: (p: Scope & { page: number; window?: ChangeWindow }) =>
    get<ComplaintSummary>('/complaints/summary', { ...p, page: String(p.page) }),
  processSummary: (p: Scope & { page: number; window?: ChangeWindow }) =>
    get<ProcessSummary>('/process/summary', { ...p, page: String(p.page) }),
  complaints: (f: ListFilter, page: number) => get<FilteredPaged<Complaint>>('/complaints', listParams(f, page)),
  repairs: (f: ListFilter, page: number) => get<FilteredPaged<RepairRow>>('/repairs', listParams(f, page)),
  /** 依目前篩選下載 Excel（全部頁，含 8D、不含等級歷程；v2.58） */
  recordsExportUrl: (kind: RecordKind, f: ListFilter) => {
    const search = new URLSearchParams()
    const { page: _page, ...params } = listParams(f, 1)
    for (const [key, value] of Object.entries(params)) for (const v of [value ?? []].flat()) search.append(key, v)
    const query = search.toString()
    return withDataset(`${BASE}/${kind === 'repair' ? 'repairs' : 'complaints'}/export${query ? `?${query}` : ''}`)
  },
  /** 單筆維修／客訴明細（含 8D） */
  repair: (id: number) => get<RepairRecord>(`/repairs/${id}`),
  /** 刪除維修紀錄並重算等級（管理者，v2.20） */
  deleteRepair: (id: number) =>
    send<{
      deleted: { serialNo: string | null; kpovNo: string; equipmentCode: string }
      levelBaseline: number | null
      levelCurrent: number | null
    }>('DELETE', `/repairs/${id}`, undefined, '刪除失敗'),
  complaint: (id: number) => get<Complaint>(`/complaints/${id}`),
  /** 儲存整張 8D 表單（v2.37，登入即可）；只把和 Excel 不同的欄位存成系統修改 */
  saveEightD: async (kind: EightDKind, id: number, form: EightDForm) => {
    const res = await request(`${BASE}/${kind === 'repair' ? 'repairs' : 'complaints'}/${id}/eight-d`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    const data = await readBody(res)
    if (!res.ok) {
      const detail = data.detail
      if (detail && typeof detail === 'object' && !Array.isArray(detail) && detail.errors) {
        throw new EightDFormError(detail.message ?? '有欄位不合格', detail.errors)
      }
      throw new ApiError(errorText(res, data, '儲存失敗'), res.status)
    }
    return data as { changed: boolean; edit: EightDEditInfo }
  },
  /** v2.38：新增表單的選項 */
  recordFormOptions: () => get<RecordFormOptions>('/records/form-options'),
  /** v2.38：在系統上新增一筆維修或客訴（登入即可）；回傳新紀錄的 id */
  createRecord: async (kind: RecordKind, form: Record<string, string | EightDForm>) => {
    const res = await request(`${BASE}/${kind === 'repair' ? 'repairs' : 'complaints'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    const data = await readBody(res)
    if (!res.ok) {
      const detail = data.detail
      if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        throw new RecordFormError(detail.message ?? '新增失敗', detail.errors ?? {}, detail.id ?? null)
      }
      throw new RecordFormError(errorText(res, data, '新增失敗'))
    }
    return data as { id: number }
  },
  /** v2.38：刪除系統新增的客訴（新增者本人或管理者） */
  deleteComplaint: (id: number) => send<{ deleted: number }>('DELETE', `/complaints/${id}`, undefined, '刪除失敗'),
  /** v2.38：Excel 也有同一筆時，決定以系統或 Excel 為主 */
  resolveRecord: (kind: RecordKind, id: number, use: 'system' | 'excel') =>
    send<{ id: number; use: string }>(
      'POST',
      `/${kind === 'repair' ? 'repairs' : 'complaints'}/${id}/resolve`,
      { use },
      '決定失敗',
    ),
  /** 8D 還原成 Excel 的值（修改紀錄保留） */
  revertEightD: (kind: EightDKind, id: number) =>
    send<{ edit: EightDEditInfo }>(
      'DELETE',
      `/${kind === 'repair' ? 'repairs' : 'complaints'}/${id}/eight-d/edit`,
      undefined,
      '還原失敗',
    ),
  stationRisk: (window: ChangeWindow) =>
    get<{
      window: ChangeWindow
      since: string
      /** worstLevel：期間內維修／客訴發生當時最嚴重的 Level（無則 null）；blocks：沒解除的停線，不看期間 */
      stations: Record<string, { repairs: number; complaints: number; blocks: number; worstLevel: number | null }>
      unmappedComplaints: number
    }>('/station-risk', { window }),
  /** 各站 KPOV 個數（KPOV 數據庫原始 Level），站別依製程順序 */
  stationKpovLevels: () =>
    get<StationKpovLevels>('/station-levels/kpov'),
  /** 目前線別本班的點檢項目與執行狀況 */
  checkMonitor: () => get<CheckMonitorResponse>('/check-monitor'),
  checkItems: (station?: string, model?: string) =>
    get<{ stations: string[]; models: string[]; items: CheckMonitorRow[]; shift: CheckShift }>('/check-items', { station, model }),
  checkItemSettings: () => get<CheckItemSettings>('/check-item-settings'),
  /** id 為 null＝新增 */
  saveCheckItem: (id: number | null, body: CheckItemIn) =>
    send<CheckItemSettings>(id === null ? 'POST' : 'PUT', `/check-item-settings${id === null ? '' : `/${id}`}`, body, '儲存失敗'),
  setCheckItemActive: (id: number, active: boolean) =>
    send<CheckItemSettings>('PUT', `/check-item-settings/${id}/active`, { active }, '儲存失敗'),
  stopList: () => get<StopList>('/stop-list'),
  /** id 為 null＝新增 */
  async saveStopItem(id: number | null, { file, ...fields }: StopItemIn) {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, String(value))
    if (file) form.append('file', file)
    const res = await request(`${BASE}/stop-list${id === null ? '' : `/${id}`}`, { method: id === null ? 'POST' : 'PUT', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '儲存失敗'), res.status)
    return body as StopList
  },
  deleteStopItem: (id: number) => send<StopList>('DELETE', `/stop-list/${id}`, undefined, '刪除失敗'),
  /** 拍照點檢：照片上傳成功即記一次點檢 */
  async checkInspect(p: {
    item: Pick<CheckMonitorRow, 'equipmentCode' | 'kpovNo' | 'checkContent'>
    file: File
    status: 'ok' | 'warn'
    note?: string
    model?: string
  }) {
    const form = new FormData()
    form.append('equipmentCode', p.item.equipmentCode ?? '')
    if (p.item.kpovNo) form.append('kpovNo', p.item.kpovNo)
    form.append('checkContent', p.item.checkContent)
    form.append('status', p.status)
    if (p.model) form.append('productModel', p.model)
    if (p.note) form.append('note', p.note)
    form.append('file', p.file)
    const res = await request(`${BASE}/check-inspections`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '上傳失敗'), res.status)
    return body as { id: number; status: string; photoUrl: string; inspectedAt: string }
  },
  /** 點檢儀表板：拍照點檢紀錄（新到舊）。start／end 傳帶時區的 ISO 時間 */
  photoInspections: (p: { equipmentCode?: string; start?: string; end?: string; status?: 'ok' | 'warn' }) =>
    get<{ total: number; items: PhotoInspection[] }>('/check-inspections', p),
  /** excludeOffDays：不算星期日（預設）；看板的勾選框同時控制卡片與趨勢圖 */
  photoInspectionStats: (excludeOffDays = true) =>
    get<PhotoInspectionStat[]>('/check-inspections/stats', { excludeOffDays: String(excludeOffDays) }),
  checkTrend: (days: number, excludeOffDays = true) =>
    get<CheckTrend>('/check-inspections/trend', { days: String(days), excludeOffDays: String(excludeOffDays) }),
  saveCheckEmergencyMeasure: (id: number, emergencyMeasure: string) =>
    send<PhotoInspection>('PUT', `/check-inspections/${id}/emergency-measure`, { emergencyMeasure }, '儲存失敗'),
  /** 匯出含照片的 Excel；篩選條件同列表，baseUrl 用來組出可點的原圖連結 */
  photoInspectionExportUrl: (p: {
    equipmentCode?: string
    start?: string
    end?: string
    status?: 'ok' | 'warn'
    baseUrl?: string
  }) => {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(p)) if (value) search.set(key, value)
    const query = search.toString()
    // 瀏覽器直接下載帶不了 header，資料集放查詢參數
    return withDataset(`${BASE}/check-inspections/export${query ? `?${query}` : ''}`)
  },
  // ── Level 3 管理（spec §38）──
  level3: () => get<Level3List>('/level3'),
  /** dataset：清單所屬的線別；replaces：畫面上目前那張照片的網址 */
  async uploadLevel3Photo(p: {
    dataset: string
    equipmentCode: string
    kpovNo: string
    replaces?: string
    file: File
  }) {
    const form = new FormData()
    form.append('equipmentCode', p.equipmentCode)
    form.append('kpovNo', p.kpovNo)
    if (p.replaces) form.append('replaces', p.replaces)
    form.append('file', p.file)
    const res = await request(`${BASE}/level3/photo`, {
      method: 'POST',
      headers: { [DATASET_HEADER]: p.dataset },
      body: form,
    })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '上傳失敗'), res.status)
    return body as Level3Photo
  },
  async deleteLevel3Photo(dataset: string, photo: Level3Photo) {
    const res = await request(`${BASE}/level3/photo/${photo.id}?photoUrl=${encodeURIComponent(photo.url)}`, {
      method: 'DELETE',
      headers: { [DATASET_HEADER]: dataset },
    })
    if (res.ok) return
    const body = await readBody(res)
    throw new ApiError(errorText(res, body, '刪除失敗'), res.status)
  },
  // ── 短期、長期對策照片（v2.42）──
  async uploadMeasurePhoto(kind: RecordKind, id: number, slot: MeasurePhotoSlot, file: File) {
    const form = new FormData()
    form.append('slot', slot)
    form.append('file', file)
    const res = await request(`${BASE}/${kind === 'repair' ? 'repairs' : 'complaints'}/${id}/photos`, {
      method: 'POST',
      body: form,
    })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '上傳失敗'), res.status)
    return body as MeasurePhoto
  },
  async deleteMeasurePhoto(kind: RecordKind, id: number, photoId: number) {
    const res = await request(`${BASE}/${kind === 'repair' ? 'repairs' : 'complaints'}/${id}/photos/${photoId}`, {
      method: 'DELETE',
    })
    if (res.ok) return
    const body = await readBody(res)
    throw new ApiError(errorText(res, body, '刪除失敗'), res.status)
  },
  level3ExportUrl: () => withDataset(`${BASE}/level3/export`),
  // ── 登入與帳號（spec §15 RBAC）──
  async login(username: string, password: string) {
    return send<AuthUser>('POST', '/auth/login', { username, password }, '登入失敗')
  },
  async logout() {
    await request(`${BASE}/auth/logout`, { method: 'POST' })
  },
  me: () => get<AuthUser & { datasets: DatasetInfo[] }>('/auth/me'),
  changePassword: (oldPassword: string, newPassword: string) =>
    send<{ ok: boolean }>('POST', '/auth/password', { oldPassword, newPassword }, '修改密碼失敗'),
  users: () => get<AuthUser[]>('/users'),
  createUser: (u: { username: string; displayName: string; password: string; role: Role; plant: string | null }) =>
    send<AuthUser>('POST', '/users', u, '新增帳號失敗'),
  updateUser: (id: number, patch: { displayName?: string; role?: Role; plant?: string | null; isActive?: boolean }) =>
    send<AuthUser>('PATCH', `/users/${id}`, patch, '更新帳號失敗'),
  resetPassword: (id: number, password: string) =>
    send<AuthUser>('POST', `/users/${id}/reset-password`, { password }, '重設密碼失敗'),
  countImportSummary: () => get<CountImportSummary>('/check-inspections/count-import'),
  async countImport(file: File, replace = false): Promise<CountImportResult> {
    const form = new FormData()
    form.append('file', file)
    form.append('replace', String(replace))
    const res = await request(`${BASE}/check-inspections/count-import`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '匯入失敗'), res.status)
    return body
  },
  clearCountImport: () => send<{ deleted: number }>('DELETE', '/check-inspections/count-import', undefined, '清除失敗'),
  /** 匯入歷程（v2.16）：每次匯入數據庫 Excel 一筆，新到舊 */
  importHistory: () => get<ImportHistoryRow[]>('/import/history'),
  /** 風險優先分數（v2.28，spec §33） */
  riskPriority: () => get<RiskPriority>('/risk/priority'),
  riskSettings: () => get<RiskSettings>('/risk/settings'),
  previewRiskWeights: (weights: RiskWeights) => send<RiskPreview>('POST', '/risk/preview', { weights }, '預覽失敗'),
  saveRiskWeights: (weights: RiskWeights) => send<RiskSettings>('PUT', '/risk/settings', { weights }, '儲存失敗'),
  riskPair: () => get<RiskPair>('/risk/pair'),
  judgeRiskPair: (aKey: string, bKey: string, choice: 'a' | 'b') =>
    send<{ id: number }>('POST', '/risk/judgements', { aKey, bKey, choice }, '記錄失敗'),
  undoRiskJudgement: () => send<{ deleted: number }>('DELETE', '/risk/judgements/last', undefined, '收回失敗'),
  riskGridSearch: (weights?: RiskWeights) =>
    send<GridSearchResult>('POST', '/risk/grid-search', { weights: weights ?? {} }, '網格搜尋失敗'),
  agentStatus: () => get<AgentStatus>('/agent/status'),
  overview: (path: string, window: ChangeWindow) =>
    get<OverviewResponse>('/overview', { path: path || undefined, window }),
  plantBoard: (window: ChangeWindow) => get<PlantBoardData>('/overview/plants', { window }),
  overviewBroadcast: (path: string, window: ChangeWindow) =>
    get<OverviewBroadcast>('/overview/broadcast', { path: path || undefined, window }),
  moduleKpis: () => get<ModuleKpis>('/modules/kpis'),
  agentRuns: () => get<AgentRunSummary[]>('/agent/runs'),
  agentRun: (id: number) => get<AgentRun>(`/agent/runs/${id}`),
  startAgentRun: (kind: 'weekly_explain' | 'question', question?: string) =>
    send<{ id: number }>('POST', '/agent/runs', { kind, question }, '無法開始執行'),
  /** 產線設定（v2.25，spec §30）：目前選的線 */
  lineSettings: () => get<LineSettings>('/settings'),
  saveLineSettings: (body: LineSettingsIn) => send<LineSettings>('PUT', '/settings', body, '儲存失敗'),
  saveShiftVersion: (effectiveFrom: string, shifts: ShiftDef[]) =>
    send<LineSettings>('POST', '/settings/shift-versions', { effectiveFrom, shifts }, '儲存班別失敗'),
  deleteShiftVersion: (effectiveFrom: string) =>
    send<LineSettings>('DELETE', `/settings/shift-versions/${effectiveFrom}`, undefined, '刪除失敗'),
  /** Excel 填寫檢查（v2.29，spec §34）：匯進暫存資料庫看缺了什麼，不動正式資料 */
  async checkImport(file: File): Promise<ImportCheck> {
    const form = new FormData()
    form.append('file', file)
    const res = await request(`${BASE}/import/check`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '檢查失敗'), res.status)
    return body as ImportCheck
  },
  /** KPOV 字典（spec §36）：查詢登入者都可用，匯入限最高權限管理者 */
  kpovMaster: () => get<KpovMasterInfo>('/kpov-master'),
  searchKpovMaster: (p: { q?: string; processCategory?: string; processUnit?: string; page?: string; pageSize?: string }) =>
    get<KpovMasterSearch>('/kpov-master/search', p),
  kpovMasterVersions: () => get<KpovMasterVersion[]>('/kpov-master/versions'),
  async checkKpovMaster(file: File) {
    const form = new FormData()
    form.append('file', file)
    const res = await request(`${BASE}/kpov-master/check`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '檢查失敗'), res.status)
    return body as KpovMasterDiff
  },
  async importKpovMaster(file: File, confirmRemoved: boolean) {
    const form = new FormData()
    form.append('file', file)
    form.append('confirmRemoved', String(confirmRemoved))
    const res = await request(`${BASE}/kpov-master/import`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (res.status === 409 && body.detail?.diff) {
      throw new KpovMasterRemovedError('字典剛被更新過，差異已重新計算，請再確認一次', body.detail.diff as KpovMasterDiff)
    }
    if (!res.ok) throw new ApiError(errorText(res, body, '匯入失敗'), res.status)
    return body as KpovMasterDiff & { versionId: number }
  },
  async import(file: File) {
    const form = new FormData()
    form.append('file', file)
    const res = await request(`${BASE}/import`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '匯入失敗'), res.status)
    return body
  },
  equipKpiv: (p: { productFactory?: string; spu?: string; line?: string; grade?: string }) =>
    get<KpivGradeView>('/equip-levels/kpiv', p),
  equipQc: (p: { line?: string; unit?: string; device?: string; level?: string; result?: string }) =>
    get<QcView>('/equip-levels/qc', p),
  async importEquipLib(kind: 'kpiv' | 'qc', file: File) {
    const form = new FormData()
    form.append('file', file)
    const res = await request(`${BASE}/equip-levels/${kind}/import`, { method: 'POST', body: form })
    const body = await readBody(res)
    if (!res.ok) throw new ApiError(errorText(res, body, '匯入失敗'), res.status)
    return body as { version: EquipLibVersion; sheet: string }
  },
  async heartbeat(sid: string): Promise<{ online: number }> {
    const res = await request(`${BASE}/presence/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid }),
    })
    if (!res.ok) throw new ApiError(errorText(res, null, '心跳失敗'), res.status)
    return res.json()
  },
  /** 關閉分頁時用；sendBeacon 在 pagehide 期間仍會送出，fetch 則可能被瀏覽器取消 */
  leave(sid: string) {
    const body = new Blob([JSON.stringify({ sid })], { type: 'application/json' })
    navigator.sendBeacon(`${BASE}/presence/leave`, body)
  },
}
