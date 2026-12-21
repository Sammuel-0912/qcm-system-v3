import type { Role } from './api/client'

/**
 * 模塊（v2.39，spec §44）：登入後先到模塊頁選模塊，左側選單只列目前模塊的頁面。
 * 角色能用哪些模塊在這裡統一決定（ACCESS）；新增頁面也只改這裡。
 */
export type ModuleId = 'quality' | 'equip' | 'check' | 'board' | 'ai' | 'admin' | 'bricks'
/** full：可用；read：只能看；none：鎖住 */
export type Access = 'full' | 'read' | 'none'

export type ModulePage = {
  to: string
  label: string
  hint?: string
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

export const MODULES: ModuleDef[] = [
  {
    id: 'quality',
    name: '製程線別品控力',
    hint: 'Line Quality Control',
    desc: '各產線 KPOV 品控力等級、製程風險、客訴與 Level 3 管理',
    icon: 'M3 3v18h18M7 15l4-4 3 3 5-6',
    pages: [
      { to: '/quality', label: '總覽', hint: 'Overview' },
      { to: '/process', label: '製程風險管理', hint: 'Process Risk Mgmt' },
      { to: '/complaints', label: '客訴案件管理', hint: 'RMA Event' },
      { to: '/risk', label: '本週優先處理清單', hint: 'Risk Priority' },
      { to: '/level3', label: 'Level 3 管理', hint: 'Level 3 Mgmt' },
      { to: '/kpov-dictionary', label: 'KPOV 字典', hint: 'KPOV Dictionary' },
      { to: '/import-check', label: 'Excel 填寫檢查', hint: 'Data Check' },
    ],
  },
  {
    id: 'equip',
    name: '設備參數等級庫',
    hint: 'Equipment Level Library',
    desc: '設備參數 1～5 級盤查與品控力模組',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    pages: [
      { to: '/equip-levels/params', label: '參數等級管理', hint: 'Parameter Levels' },
      { to: '/equip-levels/qc', label: '品控力模組', hint: 'Quality Control Level' },
    ],
  },
  {
    id: 'check',
    name: '點檢控制中心',
    hint: 'Inspection Control Center',
    desc: 'Level 3 點檢看板與拍照點檢',
    icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    pages: [
      { to: '/ar/dashboard', label: '點檢看板', hint: 'Dashboard' },
      { to: '/ar/photo', label: '拍照點檢', hint: 'Photo Verification', writeOnly: true },
    ],
  },
  {
    id: 'board',
    name: '管理層看板',
    hint: 'Executive Dashboard',
    desc: '全公司 → 廠區 → 產品廠 → 線別的風險佔比、高風險與改善',
    icon: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
    pages: [{ to: '/exec', label: '管理層看板', hint: 'Executive Dashboard' }],
    need: '管理層',
  },
  {
    id: 'ai',
    name: 'AI 風險助理（試用）',
    hint: 'AI Risk Assistant',
    desc: '用 AI 解讀本週優先清單、回答品控力問題',
    icon: 'M12 3l1.9 5.8L20 10l-5 3.9L16.2 20 12 16.8 7.8 20 9 13.9 4 10l6.1-1.2z',
    pages: [{ to: '/agent', label: 'AI 風險助理（試用）', hint: 'AI Risk Assistant' }],
    need: '最高權限管理者',
  },
  {
    id: 'admin',
    name: '系統管理',
    hint: 'Administration',
    desc: '使用者、匯入歷程、KPOV 總表、產線與風險權重設定',
    icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    pages: [
      { to: '/admin/users', label: '使用者管理', hint: 'Users & Roles' },
      { to: '/admin/imports', label: '匯入歷程', hint: 'Import History' },
      { to: '/admin/kpov-master', label: 'KPOV 總表', hint: 'KPOV Master Import', superOnly: true },
      { to: '/admin/settings', label: '產線設定', hint: 'Line Settings' },
      { to: '/admin/risk', label: '風險權重設定', hint: 'Risk Weights' },
      { to: '/admin/risk-compare', label: '主管成對比較', hint: 'Pairwise Judgement' },
    ],
    need: '廠管理者以上',
  },
  {
    id: 'bricks',
    name: '產線積木',
    hint: 'Line Bricks',
    desc: '用設備積木拼出產線，看 Level 2、3 凸點',
    icon: 'M4 7h16v13H4zM7 7V4h4v3M13 7V4h4v3',
    pages: [],
    comingSoon: true,
  },
]

/** 角色 × 模塊（spec §44 權限表） */
const ACCESS: Record<ModuleId, Record<Role, Access>> = {
  quality: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  equip: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  check: { super_admin: 'full', manager: 'read', plant_admin: 'full', user: 'full' },
  board: { super_admin: 'full', manager: 'full', plant_admin: 'none', user: 'none' },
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
