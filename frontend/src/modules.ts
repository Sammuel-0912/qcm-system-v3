import type { Role } from './api/client'

/**
 * 模塊（v2.39，spec §44）：登入後先到模塊頁選模塊，左側選單只列目前模塊的頁面。
 * 角色能用哪些模塊在這裡統一決定（ACCESS）；新增頁面也只改這裡。
 */
export type ModuleId = 'quality' | 'equip' | 'check' | 'ai' | 'admin' | 'bricks'
/** full：可用；read：只能看；none：鎖住 */
export type Access = 'full' | 'read' | 'none'

export type ModulePage = {
  to: string
  label: string
  /** 選單圖示（24×24 線條路徑） */
  icon: string
  /** 子分頁所屬的上層名稱；同名且相鄰的頁面在選單收在一起 */
  group?: string
  /** 只有最高權限管理者看得到 */
  superOnly?: boolean
  /** 只用來新增資料的頁面，只能看的角色不列（例：拍照點檢） */
  writeOnly?: boolean
}

export type ModuleDef = {
  id: ModuleId
  name: string
  hint: string
  desc: string
  icon: string
  pages: ModulePage[]
  /** 鎖住時的說明：需要哪個權限 */
  need?: string
  /** 規劃中：不能點 */
  comingSoon?: boolean
}

const LEVEL3_GROUP = 'Level 3 高風險項目管理'
/** 選單上層項目的圖示 */
export const GROUP_ICONS: Record<string, string> = {
  [LEVEL3_GROUP]: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
}

export const MODULES: ModuleDef[] = [
  {
    id: 'quality',
    name: '全製程品質風險管理',
    hint: 'Line Quality Control',
    desc: '各產線 KPOV 品控力等級、製程風險、客訴、本週優先清單與 Level 3 高風險項目管理',
    icon: 'M12 1.8l5 1.9v4c0 3-2 5-5 6.2-3-1.2-5-3.2-5-6.2v-4zM9.8 7.6l1.6 1.6 2.9-3M4.6 17h14.8a2.4 2.4 0 0 1 0 4.8H4.6a2.4 2.4 0 0 1 0-4.8zM7 19.4h.01M12 19.4h.01M17 19.4h.01',
    pages: [
      { to: '/quality', label: '總覽', icon: 'M3 3h7v8H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 15h7v6H3z' },
      { to: '/process', label: '製程風險管理', icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5' },
      { to: '/complaints', label: '客訴案件管理', icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM12 7v3.5M12 13.5h.01' },
      { to: '/risk', label: '本週優先處理清單', icon: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7' },
      { to: '/level3', label: 'Level 3 管理', icon: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01', group: LEVEL3_GROUP },
      { to: '/level3/dashboard', label: '高風險點檢看板', icon: 'M3 3v18h18M7 14l4-4 3 3 6-7', group: LEVEL3_GROUP },
    ],
  },
  {
    id: 'equip',
    name: '設備風險管理',
    hint: 'Equipment Risk Mgmt',
    desc: '設備參數 1～5 級盤查與品控力模組',
    icon: 'M2.5 21.5h9M7 21.5v-3.7M9 15.8a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7.2 13.8l1-6M10.4 5.8a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM10.4 5.5h3.4M16.6 2.8l-2.8 2.7 2.8 2.7M15 21.5v-3M18.3 21.5v-6M21.6 21.5v-9.5',
    pages: [
      { to: '/equip-levels/params', label: '參數等級管理', icon: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6' },
      { to: '/equip-levels/qc', label: '品控力模組', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4' },
    ],
  },
  {
    id: 'check',
    name: '高風險項目管理中心',
    hint: 'High-Risk Item Center',
    desc: '高風險點檢看板與拍照點檢',
    icon: 'M9 4.2H6.2A1.7 1.7 0 0 0 4.5 5.9v14a1.7 1.7 0 0 0 1.7 1.7h11.6a1.7 1.7 0 0 0 1.7-1.7v-14a1.7 1.7 0 0 0-1.7-1.7H15M9 2.4h6v3.8H9zM8.3 13.6l2.6 2.6 4.8-5.2',
    pages: [
      { to: '/ar/dashboard', label: '高風險點檢看板', icon: 'M3 3v18h18M7 14l4-4 3 3 6-7' },
      { to: '/ar/photo', label: '拍照點檢', icon: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z', writeOnly: true },
    ],
  },
  {
    id: 'admin',
    name: '系統管理',
    hint: 'Administration',
    desc: 'KPOV 字典與總表、匯入自查與歷程、產線設定、風險權重與使用者',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    pages: [
      { to: '/kpov-dictionary', label: 'KPOV 字典', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' },
      { to: '/import-check', label: '匯入自查', icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' },
      { to: '/admin/imports', label: '匯入歷程', icon: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 6v6l4 2' },
      { to: '/admin/settings', label: '產線設定', icon: 'M2 21h20M3 21V10l6 4v-4l6 4V3h5v18M8 17.5h.01M12 17.5h.01M16 17.5h.01' },
      { to: '/admin/risk', label: '風險權重設定', icon: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z' },
      { to: '/admin/risk-compare', label: '主管成對比較', icon: 'M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16' },
      { to: '/admin/users', label: '使用者管理', icon: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8' },
      { to: '/admin/kpov-master', label: 'KPOV 總表', icon: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18', superOnly: true },
    ],
    need: '廠管理者以上',
  },
  {
    id: 'ai',
    name: 'AI 風險助理（試用）',
    hint: 'AI Risk Assistant',
    desc: '用 AI 解讀本週優先清單、回答品控力問題',
    icon: 'M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM12 8V5.2M13.4 3.8a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0zM9 12v1.6M15 12v1.6M9.5 16.8h5M1.6 12.6v3M22.4 12.6v3',
    pages: [{ to: '/agent', label: 'AI 風險助理（試用）', icon: 'M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM12 8V4M9 12v1.6M15 12v1.6M9.5 16.8h5' }],
    need: '最高權限管理者',
  },
  {
    id: 'bricks',
    name: '產線積木',
    hint: 'Line Bricks',
    desc: '用設備積木拼出產線，看 Level 2、3 凸點',
    icon: 'M2.5 14.2H12v7.3H2.5zM12 14.2h9.5v7.3H12zM7.2 6.9h9.6v7.3H7.2zM9 6.9V4.4h2v2.5M13 6.9V4.4h2v2.5',
    pages: [],
    comingSoon: true,
  },
]

/** 角色 × 模塊（spec §44 權限表） */
const ACCESS: Record<ModuleId, Record<Role, Access>> = {
  quality: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  equip: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  check: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  ai: { super_admin: 'full', manager: 'none', plant_admin: 'none', user: 'none' },
  admin: { super_admin: 'full', manager: 'none', plant_admin: 'full', user: 'none' },
  bricks: { super_admin: 'none', manager: 'none', plant_admin: 'none', user: 'none' },
}

export function accessOf(id: ModuleId, role: Role | undefined): Access {
  return role ? ACCESS[id][role] : 'none'
}

/** 這個角色在模塊裡看得到的頁面 */
export function pagesFor(mod: ModuleDef, role: Role | undefined): ModulePage[] {
  const access = accessOf(mod.id, role)
  return mod.pages.filter(
    (p) => (role === 'super_admin' || !p.superOnly) && (access === 'full' || !p.writeOnly),
  )
}

/** 網址屬於哪個模塊；模塊頁本身與找不到的回 null */
export function moduleOf(pathname: string): ModuleDef | null {
  return (
    MODULES.find((m) => m.pages.some((p) => pathname === p.to || pathname.startsWith(p.to + '/'))) ?? null
  )
}

/** 能不能開這個網址：所屬模塊沒鎖住，且頁面對這個角色可見 */
export function canOpen(pathname: string, role: Role | undefined): { ok: boolean; mod: ModuleDef | null } {
  const mod = moduleOf(pathname)
  if (!mod) return { ok: true, mod }
  if (accessOf(mod.id, role) === 'none') return { ok: false, mod }
  const visible = pagesFor(mod, role).some((p) => pathname === p.to || pathname.startsWith(p.to + '/'))
  return { ok: visible, mod }
}

/** 可用（沒鎖住、不是規劃中）的模塊 */
export function usableModules(role: Role | undefined): ModuleDef[] {
  return MODULES.filter((m) => !m.comingSoon && accessOf(m.id, role) !== 'none' && pagesFor(m, role).length > 0)
}

export function lockReason(mod: ModuleDef): string {
  if (mod.comingSoon) return '規劃中，尚未推出'
  return `需要「${mod.need ?? '其他'}」權限，請洽系統管理者`
}
