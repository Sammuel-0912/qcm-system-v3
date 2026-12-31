import type { Role } from './api/client'
import { DQA_BASE } from './dqa'

/**
 * 六大模塊（v2.65，spec §69）；模塊頁機制見 spec §44：登入後先到模塊頁選模塊，左側選單只列目前模塊的頁面。
 * 角色能用哪些模塊在這裡統一決定（ACCESS）；新增頁面也只改這裡。
 */
export type ModuleId = 'dqa' | 'mqa' | 'vqa' | 'sqa' | 'admin' | 'ai'
/** full：可用；read：只能看；none：鎖住 */
export type Access = 'full' | 'read' | 'none'

export type ModulePage = {
  to: string
  label: string
  /** 選單圖示（24×24 線條路徑） */
  icon: string
  /** 子分頁所屬的上層名稱；同名且相鄰的頁面在選單收在一起 */
  group?: string
  /** 這一頁就是該組的上層項目，不列在子分頁；要放在同組第一個 */
  groupHead?: boolean
  /** 只有最高權限管理者看得到 */
  superOnly?: boolean
  /** 廠管理者以上才看得到 */
  adminOnly?: boolean
  /** 不列在選單，但網址開得了 */
  hidden?: boolean
  /** 同一頁的其他分頁網址 */
  also?: string[]
  /** 只用來新增資料的頁面，只能看的角色不列（例：拍照管理） */
  writeOnly?: boolean
}

export type ModuleDef = {
  id: ModuleId
  /** 英文代號，例 MQA */
  code?: string
  name: string
  hint: string
  desc: string
  icon: string
  pages: ModulePage[]
  /** 鎖住時的說明：需要哪個權限 */
  need?: string
  /** 規劃中：點得進去，內容還沒有 */
  planned?: boolean
}

const HIGH_RISK_GROUP = '高風險項 KPOV 清單管理'
/** 選單上層項目的圖示 */
export const GROUP_ICONS: Record<string, string> = {
  [HIGH_RISK_GROUP]: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
}

const MQA_PAGES: ModulePage[] = [
  { to: '/quality', label: '總覽', icon: 'M3 3h7v8H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 15h7v6H3z' },
  { to: '/process', label: '製程風險管理', icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5' },
  { to: '/kpov-dictionary', label: 'KPOV 字典', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' },
  { to: '/admin/settings', label: '產線設定', icon: 'M2 21h20M3 21V10l6 4v-4l6 4V3h5v18M8 17.5h.01M12 17.5h.01M16 17.5h.01', adminOnly: true },
  { to: '/ar/dashboard', label: '高風險點檢看板', icon: 'M3 3v18h18M7 14l4-4 3 3 6-7', group: HIGH_RISK_GROUP },
  { to: '/ar/photo', label: '拍照管理', icon: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', group: HIGH_RISK_GROUP, writeOnly: true },
  { to: '/level3', label: '高風險項參數設定', icon: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01', group: HIGH_RISK_GROUP, also: ['/equip-levels/params', '/level3/check-items'] },
  { to: '/stop-list', label: '1pcs停線清單', icon: 'M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9zM12 7v6M12 16.5h.01', group: HIGH_RISK_GROUP },
  // v2.65 從選單拿掉，頁面保留（風險權重設定頁有連結）
  { to: '/risk', label: '本週優先處理清單', icon: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7', hidden: true },
]

export const NEW_MODEL_RISK = '新機種製程風險管理'

/** 沿用 MQA 的頁面，網址加 /dqa */
function dqaPage(to: string, changes: Partial<ModulePage> = {}): ModulePage {
  const page = MQA_PAGES.find((p) => p.to === to)!
  return { ...page, group: undefined, to: DQA_BASE + to, also: page.also?.map((x) => DQA_BASE + x), ...changes }
}

/** DQA 的選單（v2.81，spec §85）；資料和 MQA 分開（v2.83，spec §87） */
const DQA_PAGES: ModulePage[] = [
  dqaPage('/quality'),
  dqaPage('/process', { label: NEW_MODEL_RISK, group: NEW_MODEL_RISK, groupHead: true }),
  dqaPage('/level3', { group: NEW_MODEL_RISK }),
  { to: `${DQA_BASE}/issue-log`, label: 'Issue log', icon: 'M9 11l2 2 4-4M8 3h8v3H8zM16 4.5h2a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2M8 17h8', group: NEW_MODEL_RISK },
  dqaPage('/stop-list'),
]

export const MODULES: ModuleDef[] = [
  {
    id: 'dqa',
    code: 'DQA',
    name: '設計品質風險管理',
    hint: 'Design Quality',
    desc: '新機種 KPOV 品控力等級、製程風險與 1pcs 停線清單管理',
    icon: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4zM14 6l4 4',
    pages: DQA_PAGES,
  },
  {
    id: 'mqa',
    code: 'MQA',
    name: '全製程品質風險管理',
    hint: 'Line Quality Control',
    desc: '各產線 KPOV 品控力等級、製程風險與高風險項目管理',
    icon: 'M12 1.8l5 1.9v4c0 3-2 5-5 6.2-3-1.2-5-3.2-5-6.2v-4zM9.8 7.6l1.6 1.6 2.9-3M4.6 17h14.8a2.4 2.4 0 0 1 0 4.8H4.6a2.4 2.4 0 0 1 0-4.8zM7 19.4h.01M12 19.4h.01M17 19.4h.01',
    pages: MQA_PAGES,
  },
  {
    id: 'sqa',
    code: 'SQA',
    name: '客戶品質管理',
    hint: 'Customer Quality',
    desc: '客訴案件管理',
    icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM12 7v3.5M12 13.5h.01',
    pages: [
      { to: '/complaints', label: '客訴案件管理', icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM12 7v3.5M12 13.5h.01' },
      { to: '/complaint-maintenance', label: '客訴案件維護', icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h5M14 2v6h6v3M8 13h4M8 17h2M19.5 13.5a1.8 1.8 0 0 1 2.5 2.5L16.5 21.5l-3 .5.5-3z' },
    ],
  },
  {
    id: 'vqa',
    code: 'VQA',
    name: '供應商品質風險管理',
    hint: 'Vendor Quality',
    desc: '供應商品質風險管理（規劃中）',
    icon: 'M1 4h14v12H1zM15 9h4l4 4v3h-8zM5.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18.5 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    pages: [
      { to: '/vqa/supplier-spu', label: '關鍵供應商SPU全製程管理', icon: 'M2 21h20M3 21V10l6 4v-4l6 4V3h5v18M8 17.5h.01M12 17.5h.01M16 17.5h.01' },
      { to: '/vqa/material-spu', label: '關鍵材料SPU管理', icon: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8' },
      { to: '/vqa/high-risk', label: 'KPOV/KPIV 高風險項管理', icon: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01' },
    ],
    planned: true,
  },
  {
    id: 'admin',
    name: '系統管理',
    hint: 'Administration',
    desc: '匯入自查與歷程、風險權重、使用者與 KPOV 總表',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    pages: [
      { to: '/import-check', label: '匯入自查', icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' },
      { to: '/admin/imports', label: '匯入歷程', icon: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 6v6l4 2' },
      { to: '/admin/risk', label: '風險權重設定', icon: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z' },
      { to: '/admin/risk-compare', label: '主管成對比較', icon: 'M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16' },
      { to: '/admin/users', label: '使用者管理', icon: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8' },
      { to: '/admin/kpov-master', label: 'KPOV 總表', icon: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18', superOnly: true },
    ],
    need: '廠管理者以上',
  },
  {
    id: 'ai',
    name: 'AI 助理',
    hint: 'AI Assistant',
    desc: '用 AI 解讀本週優先清單、回答品控力問題',
    icon: 'M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM12 8V5.2M13.4 3.8a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0zM9 12v1.6M15 12v1.6M9.5 16.8h5M1.6 12.6v3M22.4 12.6v3',
    pages: [
      { to: '/agent', label: 'AI 風險助理（試用）', icon: 'M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM12 8V4M9 12v1.6M15 12v1.6M9.5 16.8h5' },
    ],
    need: '最高權限管理者',
  },
]

/** 角色 × 模塊（spec §44 權限表） */
const ACCESS: Record<ModuleId, Record<Role, Access>> = {
  dqa: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  mqa: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  vqa: { super_admin: 'full', manager: 'full', plant_admin: 'full', user: 'full' },
  sqa: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  admin: { super_admin: 'full', manager: 'none', plant_admin: 'full', user: 'none' },
  ai: { super_admin: 'full', manager: 'none', plant_admin: 'none', user: 'none' },
}

export function accessOf(id: ModuleId, role: Role | undefined): Access {
  return role ? ACCESS[id][role] : 'none'
}

/** 這個角色在模塊裡開得了的頁面（含不在選單上的） */
export function pagesFor(mod: ModuleDef, role: Role | undefined): ModulePage[] {
  const access = accessOf(mod.id, role)
  return mod.pages.filter(
    (p) =>
      (role === 'super_admin' || !p.superOnly) &&
      (role === 'super_admin' || role === 'plant_admin' || !p.adminOnly) &&
      (access === 'full' || !p.writeOnly),
  )
}

/** 網址是不是這一頁（含子路徑與同一頁的其他分頁） */
export function matchesPage(p: ModulePage, pathname: string): boolean {
  return [p.to, ...(p.also ?? [])].some((to) => pathname === to || pathname.startsWith(to + '/'))
}

/** 網址屬於哪個模塊；模塊頁本身與找不到的回 null */
export function moduleOf(pathname: string): ModuleDef | null {
  return MODULES.find((m) => m.pages.some((p) => matchesPage(p, pathname))) ?? null
}

/** 能不能開這個網址：所屬模塊沒鎖住，且頁面對這個角色可見；不能開時附原因 */
export function canOpen(pathname: string, role: Role | undefined): { ok: boolean; reason?: string } {
  const mod = moduleOf(pathname)
  if (!mod) return { ok: true }
  if (accessOf(mod.id, role) === 'none') return { ok: false, reason: lockReason(mod) }
  if (pagesFor(mod, role).some((p) => matchesPage(p, pathname))) return { ok: true }
  const page = mod.pages.find((p) => matchesPage(p, pathname))
  return { ok: false, reason: page?.adminOnly ? needText('廠管理者以上') : page?.superOnly ? needText('最高權限管理者') : '你的角色只能看，不能使用這個頁面' }
}

/** 可用（沒鎖住、不是規劃中）的模塊 */
export function usableModules(role: Role | undefined): ModuleDef[] {
  return MODULES.filter((m) => !m.planned && accessOf(m.id, role) !== 'none' && pagesFor(m, role).length > 0)
}

const needText = (need: string) => `需要「${need}」權限，請洽系統管理者`

export function lockReason(mod: ModuleDef): string {
  return needText(mod.need ?? '其他')
}
