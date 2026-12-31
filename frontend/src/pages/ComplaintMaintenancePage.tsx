import { AppShell } from '../components/AppShell'

/** 客訴案件維護（v2.76，spec §80）：先放空白頁，內容之後再做 */
export default function ComplaintMaintenancePage() {
  return (
    <AppShell title="客訴案件維護" hideDataset>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6" />
    </AppShell>
  )
}
