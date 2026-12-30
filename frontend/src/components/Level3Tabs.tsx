import { NavLink } from 'react-router-dom'

import { useBlank } from '../blank'

export const LEVEL3_TITLE = 'Level 3＋設備參數等級設定'
const TABS = [
  { to: '/level3', label: 'Level 3 管理' },
  { to: '/equip-levels/params', label: '設備參數等級設定' },
  { to: '/level3/check-items', label: '點檢項目設定' },
]

/** Level 3 管理與設備參數等級設定在選單是同一項，用分頁切換（v2.65，spec §69） */
export function Level3Tabs() {
  const { base } = useBlank()
  return (
    <nav aria-label="分頁" className="flex overflow-x-auto overflow-y-hidden border-b border-slate-300">
      {TABS.map((t) => (
        <NavLink
          key={t.to}
          to={base + t.to}
          end
          className={({ isActive }) =>
            `-mb-px shrink-0 border-b-[3px] px-4 py-2 text-base font-bold transition ${
              isActive ? 'border-[#0086DB] text-[#0067A9]' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  )
}
