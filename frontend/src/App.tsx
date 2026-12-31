import { useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

import QualityPage from './pages/QualityPage'
import ComplaintsPage from './pages/ComplaintsPage'
import ComplaintMaintenancePage from './pages/ComplaintMaintenancePage'
import ProcessPage from './pages/ProcessPage'
import ArDashboardPage from './pages/ArDashboardPage'
import PhotoInspectPage from './pages/PhotoInspectPage'
import { useAuth } from './auth/AuthContext'
import { isBlank } from './blank'
import LoginPage from './pages/LoginPage'
import UsersPage from './pages/UsersPage'
import ImportHistoryPage from './pages/ImportHistoryPage'
import LineSettingsPage from './pages/LineSettingsPage'
import RiskPriorityPage from './pages/RiskPriorityPage'
import CheckItemsPage from './pages/CheckItemsPage'
import StopListPage from './pages/StopListPage'
import Level3Page from './pages/Level3Page'
import ImportCheckPage from './pages/ImportCheckPage'
import RiskSettingsPage from './pages/RiskSettingsPage'
import RiskComparePage from './pages/RiskComparePage'
import AgentPage from './pages/AgentPage'
import KpovMasterPage from './pages/KpovMasterPage'
import KpovDictionaryPage from './pages/KpovDictionaryPage'
import EquipKpivPage from './pages/EquipKpivPage'
import PlannedPage from './pages/PlannedPage'
import ModulesPage from './pages/ModulesPage'
import { canOpen } from './modules'

/**
 * 需要登入的頁面；切換資料集（線別）時以 key 重新掛載，各頁自然重抓資料。
 * 模塊權限（v2.39）：網址所屬模塊對這個角色鎖住時，導回模塊頁並說明需要什麼權限。
 */
function Protected({
  children,
  admin = false,
  superOnly = false,
}: {
  children: ReactNode
  admin?: boolean
  superOnly?: boolean
}) {
  const { user, isAdmin, isSuper, dataset } = useAuth()
  const location = useLocation()
  if (user === undefined) return <div className="p-10 text-center text-sm text-slate-500">載入中…</div>
  if (user === null) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  const { ok, reason } = canOpen(location.pathname, user.role)
  if (!ok || (admin && !isAdmin) || (superOnly && !isSuper)) {
    return <Navigate to="/home" replace state={{ denied: reason ?? '沒有這個頁面的權限' }} />
  }
  // DQA 與 MQA 是同一批頁面元件，key 要分開，切換時才不會留著另一邊的內容
  return <div key={`${isBlank(location.pathname)}:${dataset}`}>{children}</div>
}

/** 瀏覽器分頁標題依登入者的廠別（v2.25）：目前選的線所屬的廠與產品廠，例「CNE WJ2 DCS 品控力風險智控平台」 */
function usePlantTitle() {
  const { user, datasets, dataset } = useAuth()
  useEffect(() => {
    const info = datasets.find((d) => d.key === dataset)
    const parts = ['CNE', info?.plant ?? user?.plant, info?.factory].filter(Boolean)
    document.title = `${parts.join(' ')} 品控力風險智控平台`
  }, [user, datasets, dataset])
}

export default function App() {
  usePlantTitle()
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Navigate to="/home" replace />} />
      <Route path="/home" element={<Protected><ModulesPage /></Protected>} />
      {/* 管理層看板併入總覽（v2.40），舊網址導過去 */}
      <Route path="/exec" element={<Navigate to="/quality" replace />} />
      <Route path="/admin/users" element={<Protected admin><UsersPage /></Protected>} />
      <Route path="/admin/imports" element={<Protected admin><ImportHistoryPage /></Protected>} />
      <Route path="/admin/kpov-master" element={<Protected superOnly><KpovMasterPage /></Protected>} />
      <Route path="/admin/settings" element={<Protected admin><LineSettingsPage /></Protected>} />
      <Route path="/admin/risk" element={<Protected admin><RiskSettingsPage /></Protected>} />
      <Route path="/admin/risk-compare" element={<Protected admin><RiskComparePage /></Protected>} />
      <Route path="/risk" element={<Protected><RiskPriorityPage /></Protected>} />
      <Route path="/level3" element={<Protected><Level3Page /></Protected>} />
      <Route path="/stop-list" element={<Protected><StopListPage /></Protected>} />
      <Route path="/level3/check-items" element={<Protected><CheckItemsPage /></Protected>} />
      {/* 高風險點檢看板併成一個入口（v2.65），舊網址導過去 */}
      <Route path="/level3/dashboard" element={<Navigate to="/ar/dashboard" replace />} />
      {/* DQA：同 MQA 的頁面，空白模式（v2.75，spec §79） */}
      <Route path="/dqa" element={<Navigate to="/dqa/quality" replace />} />
      <Route path="/dqa/quality" element={<Protected><QualityPage /></Protected>} />
      <Route path="/dqa/kpov-dictionary" element={<Protected><KpovDictionaryPage /></Protected>} />
      <Route path="/dqa/admin/settings" element={<Protected admin><LineSettingsPage /></Protected>} />
      <Route path="/dqa/process" element={<Protected><ProcessPage /></Protected>} />
      <Route path="/dqa/ar/dashboard" element={<Protected><ArDashboardPage /></Protected>} />
      <Route path="/dqa/ar/photo" element={<Protected><PhotoInspectPage /></Protected>} />
      <Route path="/dqa/level3" element={<Protected><Level3Page /></Protected>} />
      <Route path="/dqa/equip-levels/params" element={<Protected><EquipKpivPage /></Protected>} />
      <Route path="/dqa/level3/check-items" element={<Protected><CheckItemsPage /></Protected>} />
      <Route path="/dqa/stop-list" element={<Protected><StopListPage /></Protected>} />
      <Route path="/vqa" element={<Protected><PlannedPage /></Protected>} />
      <Route path="/agent" element={<Protected><AgentPage /></Protected>} />
      <Route path="/import-check" element={<Protected><ImportCheckPage /></Protected>} />
      <Route path="/kpov-dictionary" element={<Protected><KpovDictionaryPage /></Protected>} />
      <Route path="/equip-levels/params" element={<Protected><EquipKpivPage /></Protected>} />
      <Route path="/quality" element={<Protected><QualityPage /></Protected>} />
      <Route path="/complaints" element={<Protected><ComplaintsPage /></Protected>} />
      <Route path="/complaint-maintenance" element={<Protected><ComplaintMaintenancePage /></Protected>} />
      <Route path="/process" element={<Protected><ProcessPage /></Protected>} />

      <Route path="/ar/dashboard" element={<Protected><ArDashboardPage /></Protected>} />
      <Route path="/ar/photo" element={<Protected><PhotoInspectPage /></Protected>} />

      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  )
}
