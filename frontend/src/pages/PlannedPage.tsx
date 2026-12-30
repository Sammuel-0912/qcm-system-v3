import { useLocation } from 'react-router-dom'

import { AppShell } from '../components/AppShell'
import { moduleOf } from '../modules'

/** 還沒有內容的模塊（DQA、VQA，spec §69） */
export default function PlannedPage() {
  const mod = moduleOf(useLocation().pathname)
  return (
    <AppShell title={mod ? `${mod.code} ${mod.name}` : '規劃中'} hideDataset>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="rounded-lg border border-slate-200 bg-white py-24 text-center text-xl font-bold text-slate-500">規劃中</div>
      </main>
    </AppShell>
  )
}
