import { useLocation } from 'react-router-dom'

import { AppShell } from '../components/AppShell'
import { matchesPage, moduleOf } from '../modules'

/** 還沒有內容的頁面，標題同選單名稱（DQA Issue log，spec §85；VQA，spec §86） */
export default function PlannedPage() {
  const { pathname } = useLocation()
  const page = moduleOf(pathname)?.pages.find((p) => matchesPage(p, pathname))
  return (
    <AppShell title={page?.label ?? '規劃中'} hideDataset>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="rounded-lg border border-slate-200 bg-white py-24 text-center text-xl font-bold text-slate-500">規劃中</div>
      </main>
    </AppShell>
  )
}
