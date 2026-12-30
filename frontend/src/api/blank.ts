/**
 * 空白模式（DQA，v2.75，spec §79）的資料：形狀與後端相同、內容全空。
 * 這裡沒列的網址在空白模式一律不送出，避免讀到或寫進 MQA 的資料。
 */
import {
  PLANTS,
  type BoardCounts,
  type ChangeWindow,
  type CheckItemSettings,
  type CheckMonitorResponse,
  type CheckShift,
  type CheckTrend,
  type FilteredPaged,
  type KpivGradeView,
  type KpovItem,
  type KpovMasterInfo,
  type KpovMasterSearch,
  type Level3List,
  type LineSettings,
  type OverviewBroadcast,
  type OverviewResponse,
  type PhotoInspection,
  type PhotoInspectionStat,
  type PlantBoardData,
  type RepairRow,
  type StationKpovLevels,
  type StopList,
  type api,
} from './client'

type Params = Record<string, string | string[] | undefined>
type StationRisk = Awaited<ReturnType<typeof api.stationRisk>>
type CheckItems = Awaited<ReturnType<typeof api.checkItems>>

/** 登入、上線人數、模塊頁的數字不屬於任何模塊，空白模式照常使用 */
export const isShared = (path: string) => /^\/(auth|presence|modules|agent\/status)(\/|\?|$)/.test(path)

const windowOf = (p: Params) => (p.window ?? 'week') as ChangeWindow
const pad = (n: number) => String(n).padStart(2, '0')

/** 近 n 天的日期（含今天） */
function lastDays(n: number, now = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i))
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
}

/** 趨勢圖的時間軸，同後端 plant_board.trend_buckets */
function buckets(window: ChangeWindow, now = new Date()): string[] {
  if (window !== 'year') return lastDays(window === 'month' ? 30 : 7, now)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (11 - i), 1)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
  })
}

const noCounts = (): BoardCounts => ({
  levels: [0, 0, 0, 0],
  worsened: 0,
  eightD: { done: 0, total: 0, overdue: 0 },
  checks: { inspected: 0, warn: 0, due: 0, missed: 0 },
})
const noShift = (): CheckShift => ({ name: '', label: '—', start: '', end: '', ended: false })

const BLANK: Record<string, (p: Params) => unknown> = {
  '/overview': (p): OverviewResponse => {
    const path = String(p.path ?? '').split('/').filter(Boolean)
    return {
      path,
      level: (['company', 'plant', 'factory', 'line'] as const)[path.length],
      window: windowOf(p),
      since: '',
      lines: [],
      levels: [0, 0, 0, 0],
      unrated: 0,
      repairs: 0,
      complaints: 0,
      openRepairs: 0,
      openComplaints: 0,
      bubbles: [],
      checks: { inspected: 0, warn: 0, warnRate: null, due: 0, missed: 0, missedRate: null, items: [] },
    }
  },
  '/overview/plants': (p): PlantBoardData => {
    const axis = buckets(windowOf(p))
    const each = <T,>(make: () => T) => axis.map(make)
    return {
      window: windowOf(p),
      buckets: axis,
      plants: PLANTS.map((plant) => ({
        ...noCounts(),
        plant,
        lines: 0,
        byLine: [],
        complaints: 0,
        repairs: { trend: each(() => 0), kpovs: [] },
        complaintRecords: { trend: each(() => 0), kpovs: [] },
        history: {
          levels: each(() => noCounts().levels),
          worsened: each(() => 0),
          eightD: each(() => noCounts().eightD),
          checks: each(() => noCounts().checks),
        },
        worsenedKpovs: [],
      })),
    }
  },
  '/overview/broadcast': (p): OverviewBroadcast => ({ window: windowOf(p), alerts: [], shiftLabel: '' }),
  '/station-levels/kpov': (): StationKpovLevels => ({ stations: [], unrated: 0, unratedCurrent: 0 }),
  '/station-risk': (p): StationRisk => ({ window: windowOf(p), since: '', stations: {}, unmappedComplaints: 0 }),
  '/kpov': (): { total: number; items: KpovItem[] } => ({ total: 0, items: [] }),
  '/check-monitor': (): CheckMonitorResponse => ({
    items: [],
    models: [],
    summary: { total: 0, progress: 0, missedSlots: 0, warnSlots: 0 },
    shift: noShift(),
  }),
  '/check-items': (): CheckItems => ({ stations: [], models: [], items: [], shift: noShift() }),
  '/check-item-settings': (): CheckItemSettings => ({
    dataset: '',
    editable: true,
    shifts: [],
    models: [],
    frequencies: [],
    grades: { level3: [], param: [] },
    stations: [],
    items: [],
  }),
  '/stop-list': (): StopList => ({ dataset: '', line: '', editable: true, stations: [], processUnits: [], kpovs: [], items: [] }),
  '/repairs': (): FilteredPaged<RepairRow> => ({
    page: 1,
    pageSize: 50,
    total: 0,
    pages: 1,
    items: [],
    dueStats: { planned: 0, overdue: 0, overdue_open: 0, lt7: 0, d7_14: 0, gt14: 0 },
    rate: { done: 0, total: 0 },
    kpovStats: [],
    options: { groups: [], stations: [], kpovs: [] },
    sourceCounts: { system: 0, pending: 0 },
  }),
  '/check-inspections': (): { total: number; items: PhotoInspection[] } => ({ total: 0, items: [] }),
  '/check-inspections/stats': (): PhotoInspectionStat[] => [],
  '/check-inspections/trend': (p): CheckTrend => ({
    days: Number(p.days),
    since: '',
    countFrom: '—',
    excludeOffDays: p.excludeOffDays === 'true',
    trackingFrom: null,
    series: lastDays(Number(p.days)).map((date) => ({ date, warn: 0, inspected: 0, missed: 0, expected: 0 })),
    items: [],
    missedItems: [],
    totals: { total: 0, ok: 0, warn: 0, missed: 0, due: 0, imported: 0 },
  }),
  '/level3': (): Level3List => ({ dataset: '', total: 0, withPhoto: 0, hasKpiv: false, items: [] }),
  '/settings': (): LineSettings => ({
    dataset: '',
    editable: true,
    stored: true,
    updatedBy: null,
    updatedAt: null,
    utcOffset: 8,
    checkFrom: '',
    offWeekdays: [],
    today: '',
    defaultShifts: [],
    shiftVersions: [],
    todayShifts: [],
    currentShift: '—',
    stations: [],
  }),
  '/kpov-master': (): KpovMasterInfo => ({ version: null, processCategories: [] }),
  '/kpov-master/search': (p): KpovMasterSearch => ({
    version: null,
    dataset: null,
    total: 0,
    page: 1,
    pageSize: Number(p.pageSize ?? 50),
    items: [],
  }),
  '/equip-levels/kpiv': (): KpivGradeView => ({
    plant: '',
    canImport: true,
    history: [],
    version: null,
    options: { productFactories: [], spus: [], lines: [] },
    stats: { devices: 0, params: 0, grades: {}, ungraded: 0 },
    rows: [],
  }),
}

/** 空白模式的查詢結果；沒列在這裡的回 undefined */
export const blankData = (path: string, params: Params): unknown => BLANK[path]?.(params)
