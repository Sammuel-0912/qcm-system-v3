import { useMemo, useRef, useState } from 'react'

import { api, type CheckFeature, type CheckIssue, type CheckLevel, type ImportCheck } from '../api/client'
import { AppShell } from '../components/AppShell'
import { formatLocalDateTime } from '../utils/datetime'

const LEVEL: Record<CheckLevel, { label: string; badge: string; card: string }> = {
  error: { label: '需補齊', badge: 'bg-red-600 text-white', card: 'border-red-200' },
  warn: { label: '建議修正', badge: 'bg-amber-500 text-white', card: 'border-amber-200' },
  info: { label: '提醒', badge: 'bg-slate-500 text-white', card: 'border-slate-200' },
}

const STATUS: Record<CheckFeature['status'], { label: string; icon: string; tone: string }> = {
  ok: { label: '正常', icon: '✓', tone: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  note: { label: '正常，有提醒', icon: '✓', tone: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  partial: { label: '部分資料缺漏', icon: '△', tone: 'border-amber-200 bg-amber-50 text-amber-800' },
  blocked: { label: '需補齊才完整', icon: '✕', tone: 'border-red-200 bg-red-50 text-red-800' },
  nodata: { label: '沒有資料', icon: '○', tone: 'border-slate-200 bg-slate-50 text-slate-600' },
}

const ORDER: CheckLevel[] = ['error', 'warn', 'info']
const ITEMS_FOLDED = 6

/** 給填表單位的純文字版本（複製貼到信件或通訊軟體） */
function asText(r: ImportCheck): string {
  const lines = [
    `Excel 填寫檢查：${r.filename}`,
    `檢查時間：${formatLocalDateTime(r.checkedAt).slice(0, 16)}`,
    `需補齊 ${r.summary.error}・建議修正 ${r.summary.warn}・提醒 ${r.summary.info}`,
    '',
    '【功能檢查】',
    ...r.features.map((f) => `${STATUS[f.status].icon} ${f.label}：${STATUS[f.status].label}`),
  ]
  for (const level of ORDER) {
    const list = r.issues.filter((i) => i.level === level)
    if (!list.length) continue
    lines.push('', `【${LEVEL[level].label}】`)
    list.forEach((i, n) => {
      lines.push(`${n + 1}. ${i.sheet ? `［${i.sheet}］` : ''}${i.title}`)
      if (i.where) lines.push(`   位置：${i.where}`)
      if (i.detail) lines.push(`   說明：${i.detail}`)
      i.items.forEach((t) => lines.push(`   ・${t}`))
      if (i.moreItems) lines.push(`   ・…另有 ${i.moreItems} 項`)
      if (i.fix) lines.push(`   怎麼補：${i.fix}`)
    })
  }
  return lines.join('\n')
}

function IssueCard({ issue }: { issue: CheckIssue }) {
  const [open, setOpen] = useState(false)
  const level = LEVEL[issue.level]
  const items = open ? issue.items : issue.items.slice(0, ITEMS_FOLDED)
  const hidden = issue.items.length - items.length
  return (
    <li className={`rounded-lg border bg-white p-4 ${level.card}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${level.badge}`}>{level.label}</span>
        {issue.sheet && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{issue.sheet}</span>}
        <span className="font-medium text-slate-800">{issue.title}</span>
      </div>
      {issue.where && <div className="mt-2 text-sm text-slate-700">位置：{issue.where}</div>}
      {issue.detail && <p className="mt-1 text-sm text-slate-600">{issue.detail}</p>}
      {issue.items.length > 0 && (
        <ul className="mt-2 space-y-0.5 rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {items.map((t, i) => (
            <li key={i}>・{t}</li>
          ))}
          {(hidden > 0 || issue.moreItems > 0) && !open && (
            <li>
              <button className="text-[#0086DB] hover:underline" onClick={() => setOpen(true)}>
                展開其餘 {hidden + issue.moreItems} 項
              </button>
            </li>
          )}
          {open && issue.moreItems > 0 && <li className="text-slate-500">…另有 {issue.moreItems} 項未列出</li>}
        </ul>
      )}
      {issue.fix && (
        <p className="mt-2 rounded bg-blue-50 px-3 py-2 text-sm text-slate-700">
          <span className="font-medium text-[#0074bf]">怎麼補：</span>
          {issue.fix}
        </p>
      )}
    </li>
  )
}

/**
 * Excel 填寫檢查（v2.29，spec §34）：上傳數據庫 Excel，照正式匯入的規則檢查一遍，
 * 列出哪些欄位沒填、哪些功能會因此出不來。不會匯入、不改動任何資料，登入的人都能用。
 */
export default function ImportCheckPage() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportCheck | null>(null)
  const [feature, setFeature] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // 每份檔案一個編號：結果區以它為 key 整個重建，上一份檔案的展開、篩選狀態不會留到下一份；
  // 晚到的舊回應也會被丟掉，畫面只顯示最後選的那份檔案。
  const [runId, setRunId] = useState(0)
  const latestRun = useRef(0)

  async function handleFile(file: File) {
    const run = ++latestRun.current
    setRunId(run)
    setBusy(true)
    setError(null)
    setResult(null)
    setFeature(null)
    setCopied(false)
    try {
      const checked = await api.checkImport(file)
      if (run === latestRun.current) setResult(checked)
    } catch (err) {
      if (run === latestRun.current) setError(err instanceof Error ? err.message : '檢查失敗')
    } finally {
      if (run === latestRun.current) setBusy(false)
    }
  }

  const shown = useMemo(() => {
    if (!result) return []
    const selected = result.features.find((f) => f.key === feature)
    const list = selected ? result.issues.filter((i) => selected.issues.includes(i.id)) : result.issues
    return [...list].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level))
  }, [result, feature])

  async function copy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(asText(result))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('瀏覽器不允許複製，請改用「下載文字檔」')
    }
  }

  function download() {
    if (!result) return
    const blob = new Blob([asText(result)], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${result.filename.replace(/\.xlsx?m?$/i, '')}-填寫檢查.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  const selected = result?.features.find((f) => f.key === feature)
  return (
    <AppShell title="Excel 填寫檢查">
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-800">上傳數據庫 Excel，檢查哪些欄位還沒填</h2>
          <p className="mt-1 text-sm text-slate-600">
            系統會照正式匯入的規則把檔案跑一遍，告訴你缺了什麼、哪些功能會因此出不來、要補哪一欄。
            <span className="font-medium text-slate-700">只做檢查，不會匯入，也不會改動任何資料。</span>
          </p>
          <input
            type="file"
            accept=".xlsx,.xlsm"
            disabled={busy}
            aria-label="選擇要檢查的 Excel 檔"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleFile(file)
              e.target.value = ''
            }}
            className="mt-4 w-full rounded-md border border-dashed border-slate-300 p-6 text-sm"
          />
          {busy && <p className="mt-3 text-sm text-slate-500">檢查中，大約需要幾秒…</p>}
        </section>

        {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

        {result && (
          <div key={runId} className="space-y-5">
            <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-white p-4">
              <div className="min-w-0">
                <div className="truncate font-medium text-slate-800">{result.filename}</div>
                <div className="text-xs text-slate-500">
                  {result.dataset ? `資料集 ${result.dataset}・` : ''}
                  {result.importable ? '可以匯入' : '目前無法匯入'}・檢查時間{' '}
                  {formatLocalDateTime(result.checkedAt).slice(0, 16)}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {ORDER.map((level) => (
                  <span key={level} className={`rounded px-2.5 py-1 text-sm font-medium ${LEVEL[level].badge}`}>
                    {LEVEL[level].label} {result.summary[level]}
                  </span>
                ))}
              </div>
              <div className="ml-auto flex gap-2">
                <button
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                  onClick={() => void copy()}
                >
                  {copied ? '已複製' : '複製檢查結果'}
                </button>
                <button
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                  onClick={download}
                >
                  下載文字檔
                </button>
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">功能檢查（點一下只看相關問題）</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {result.features.map((f) => {
                  const s = STATUS[f.status]
                  const active = feature === f.key
                  return (
                    <button
                      key={f.key}
                      onClick={() => setFeature(active ? null : f.key)}
                      aria-pressed={active}
                      className={`rounded-lg border p-3 text-left transition ${s.tone} ${active ? 'ring-2 ring-[#0086DB]' : 'hover:shadow-sm'}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-base font-semibold">{s.icon}</span>
                        <span className="text-sm font-medium">{f.label}</span>
                      </div>
                      <div className="mt-1 text-xs">
                        {s.label}
                        {f.issues.length > 0 ? `・${f.issues.length} 個問題` : ''}
                      </div>
                      <div className="mt-1 text-xs opacity-75">需要：{f.needs}</div>
                    </button>
                  )
                })}
              </div>
            </section>

            <section>
              <div className="mb-2 flex flex-wrap items-baseline gap-2">
                <h3 className="text-sm font-semibold text-slate-700">
                  {selected ? `「${selected.label}」相關的問題` : '全部問題'}（{shown.length}）
                </h3>
                {selected && (
                  <button className="text-sm text-[#0086DB] hover:underline" onClick={() => setFeature(null)}>
                    看全部
                  </button>
                )}
              </div>
              {shown.length === 0 ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 py-8 text-center text-sm text-emerald-800">
                  沒有發現問題，可以直接匯入。
                </p>
              ) : (
                <ul className="space-y-3">
                  {shown.map((i) => (
                    <IssueCard key={i.id} issue={i} />
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <h3 className="font-semibold text-slate-700">偵測方式字典（全廠固定，{result.dictionary.length} 種）</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {result.dictionary.map((d) => (
                  <span key={d.method} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                    {d.method}｜{d.score}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                系統內建，Excel 不用再放字典。修護報表的小y／大y 偵測方式要照這裡的寫法填（括號是半形）。
              </p>
            </section>
          </div>
        )}
      </main>
    </AppShell>
  )
}
