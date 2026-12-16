import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import {
  api,
  KpovMasterRemovedError,
  type KpovMasterCounts,
  type KpovMasterDiff,
  type KpovMasterVersion,
} from '../api/client'
import { AppShell } from '../components/AppShell'
import { formatLocalDateTime } from '../utils/datetime'

type Kind = keyof KpovMasterCounts
const KINDS: { key: Kind; label: string }[] = [
  { key: 'added', label: '新增' },
  { key: 'removed', label: '消失' },
  { key: 'renamed', label: '改名' },
  { key: 'changed', label: '其他變更' },
]

const num = (n: number) => n.toLocaleString('en-US')
const time = (v: string) => formatLocalDateTime(v).slice(0, 16)
const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** 一打開先看最需要注意的那一類：消失 → 改名 → 其他變更 → 新增 */
function firstKind(counts: KpovMasterCounts): Kind {
  return (['removed', 'renamed', 'changed', 'added'] as const).find((k) => counts[k] > 0) ?? 'added'
}

function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-slate-700 text-xs text-white">
          <tr>
            {heads.map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">{children}</tbody>
      </table>
    </div>
  )
}

const No = ({ children }: { children: string }) => (
  <td className="whitespace-nowrap px-3 py-2 align-top font-mono text-xs">{children}</td>
)
const Cell = ({ children }: { children: ReactNode }) => <td className="min-w-[7rem] px-3 py-2 align-top">{children}</td>

function DiffDetail({ diff, kind }: { diff: KpovMasterDiff; kind: Kind }) {
  if (diff.counts[kind] === 0) {
    const label = KINDS.find((k) => k.key === kind)?.label
    return <p className="rounded-lg border border-slate-200 py-6 text-center text-sm text-slate-400">沒有「{label}」的編號</p>
  }
  if (kind === 'added')
    return (
      <Table heads={['KPOV 編號', '名稱', '製程單元']}>
        {diff.added.map((r) => (
          <tr key={r.kpovNo}>
            <No>{r.kpovNo}</No>
            <Cell>{r.kpovName}</Cell>
            <Cell>{r.processUnit ?? '—'}</Cell>
          </tr>
        ))}
      </Table>
    )
  if (kind === 'removed')
    return (
      <Table heads={['KPOV 編號', '名稱', '製程單元', '還在用的線']}>
        {diff.removed.map((r) => (
          <tr key={r.kpovNo}>
            <No>{r.kpovNo}</No>
            <Cell>{r.kpovName}</Cell>
            <Cell>{r.processUnit ?? '—'}</Cell>
            <Cell>
              {r.usedBy.length ? (
                <span className="flex flex-wrap gap-1">
                  {r.usedBy.map((d) => (
                    <span key={d} className="rounded bg-red-100 px-1.5 py-0.5 font-mono text-xs text-red-700">
                      {d}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-slate-400">沒有</span>
              )}
            </Cell>
          </tr>
        ))}
      </Table>
    )
  if (kind === 'renamed')
    return (
      <Table heads={['KPOV 編號', '原本名稱', '新名稱', '說明']}>
        {diff.renamed.map((r) => (
          <tr key={r.kpovNo}>
            <No>{r.kpovNo}</No>
            <Cell>{r.before}</Cell>
            <Cell>{r.after}</Cell>
            <Cell>
              {r.variantOnly ? (
                <span className="text-slate-500">只有簡繁或空白不同</span>
              ) : (
                <span className="font-medium text-amber-700">名稱不同</span>
              )}
            </Cell>
          </tr>
        ))}
      </Table>
    )
  return (
    <Table heads={['KPOV 編號', '名稱', '變更欄位']}>
      {diff.changed.map((r) => (
        <tr key={r.kpovNo}>
          <No>{r.kpovNo}</No>
          <Cell>{r.kpovName}</Cell>
          <Cell>
            {r.fields.map((f) => (
              <div key={f.field}>
                <span className="text-slate-500">{f.field}：</span>
                {f.before || '（空白）'} → {f.after || '（空白）'}
              </div>
            ))}
          </Cell>
        </tr>
      ))}
    </Table>
  )
}

/**
 * KPOV 總表匯入（v2.32，spec §37）：只有最高權限管理者能用。
 * 選檔只預覽差異，按「匯入並生效」才寫入；有編號消失時要先勾選確認。
 */
export default function KpovMasterPage() {
  const [versions, setVersions] = useState<KpovMasterVersion[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [diff, setDiff] = useState<KpovMasterDiff | null>(null)
  const [kind, setKind] = useState<Kind>('added')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState<'check' | 'import' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      setVersions(await api.kpovMasterVersions())
      setLoadError(null)
    } catch (err) {
      setLoadError(message(err, '版本紀錄載入失敗'))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  function show(next: KpovMasterDiff) {
    setDiff(next)
    setKind(firstKind(next.counts))
    setConfirmed(false)
  }

  function reset() {
    setFile(null)
    setDiff(null)
    setConfirmed(false)
    setError(null)
  }

  async function choose(picked: File) {
    reset()
    setDone(null)
    setFile(picked)
    setBusy('check')
    try {
      show(await api.checkKpovMaster(picked))
    } catch (err) {
      setError(message(err, '檢查失敗'))
    } finally {
      setBusy(null)
    }
  }

  async function submit() {
    if (!file || !diff) return
    if (diff.counts.removed > 0 && !confirmed) {
      setError(`有 ${num(diff.counts.removed)} 個編號會消失，請先勾選確認`)
      return
    }
    setError(null)
    setBusy('import')
    try {
      const result = await api.importKpovMaster(file, confirmed)
      reset()
      setDone(
        result.unchanged
          ? `與目前版本 ${result.label} 相同，沒有建立新版本`
          : `已匯入 ${result.label}，共 ${num(result.rowCount)} 個編號，現在生效中`,
      )
      await load()
    } catch (err) {
      if (err instanceof KpovMasterRemovedError) {
        show(err.diff)
        void load() // 生效版本已經換過，上方與版本紀錄一起更新
      }
      setError(message(err, '匯入失敗'))
    } finally {
      setBusy(null)
    }
  }

  const active = versions?.find((v) => v.isActive)
  const removedInUse = diff?.removed.filter((r) => r.usedBy.length).length ?? 0

  return (
    <AppShell title="KPOV 總表">
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {loadError && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {loadError}
          </div>
        )}

        <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          {active ? (
            <>
              <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">生效中</span>
              <span className="text-base font-semibold text-slate-800">{active.label}</span>
              <span className="text-slate-600">{num(active.rowCount)} 個編號</span>
              <span className="text-slate-500">
                {active.importedBy ?? '—'}，{time(active.importedAt)} 匯入
              </span>
              <Link to="/kpov-dictionary" className="ml-auto text-[#0086DB] hover:underline">
                到 KPOV 字典查詢
              </Link>
            </>
          ) : (
            <span className="text-slate-600">
              {versions ? '尚未匯入總表，KPOV 字典目前查不到資料' : loadError ? '—' : '載入中…'}
            </span>
          )}
        </section>

        {done && (
          <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {done}
          </div>
        )}

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-800">匯入全公司 KPOV 總表</h2>
          <p className="mt-1 text-sm text-slate-600">
            選擇檔案後會先列出和目前版本的差異，
            <span className="font-medium text-slate-700">按「匯入並生效」才會寫入</span>
            。各線的 Level、維修與點檢資料不受影響。
          </p>
          <input
            ref={picker}
            type="file"
            accept=".xlsx,.xlsm"
            aria-label="選擇 KPOV 總表 Excel 檔"
            className="hidden"
            disabled={busy !== null}
            onChange={(e) => {
              const picked = e.target.files?.[0]
              if (picked) void choose(picked)
              e.target.value = ''
            }}
          />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => picker.current?.click()}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {file ? '重新選擇' : '選擇 Excel 檔'}
            </button>
            <span className="min-w-0 break-all text-sm text-slate-600">
              {file?.name ?? '.xlsx，工作表名稱為「KPOV库」'}
            </span>
          </div>
          {busy === 'check' && <p className="mt-3 text-sm text-slate-500">檢查中…</p>}

          {diff?.unchanged && (
            <p role="status" className="mt-4 rounded-md bg-slate-100 px-4 py-3 text-sm text-slate-700">
              與目前版本 {diff.currentLabel} 相同，不需匯入。
            </p>
          )}

          {diff && !diff.unchanged && (
            <div className="mt-5 space-y-3">
              <p className="text-sm text-slate-700">
                版本 {diff.currentLabel ? `${diff.currentLabel} → ` : ''}
                <span className="font-semibold">{diff.label}</span>，共 {num(diff.rowCount)} 個編號
              </p>
              {KINDS.every((k) => diff.counts[k.key] === 0) && (
                <p className="rounded-md bg-slate-100 px-4 py-3 text-sm text-slate-700">
                  內容與目前版本相同，只有版本名稱不同。匯入後只會更新版本名稱。
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {KINDS.map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    aria-pressed={kind === k.key}
                    onClick={() => setKind(k.key)}
                    className={`rounded-md border p-3 text-left transition ${
                      kind === k.key ? 'border-[#0086DB] bg-sky-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-xs text-slate-500">{k.label}</span>
                    <span
                      className={`block text-xl font-semibold tabular-nums ${
                        k.key === 'removed' && diff.counts.removed > 0 ? 'text-red-600' : 'text-slate-800'
                      }`}
                    >
                      {num(diff.counts[k.key])}
                    </span>
                  </button>
                ))}
              </div>
              <DiffDetail diff={diff} kind={kind} />
              {diff.counts[kind] > diff.detailLimit && (
                <p className="text-xs text-slate-500">
                  只列出前 {diff.detailLimit} 筆，共 {num(diff.counts[kind])} 筆
                </p>
              )}
              {diff.counts.removed > 0 && (
                <label className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={confirmed}
                    disabled={busy !== null}
                    onChange={(e) => {
                      setConfirmed(e.target.checked)
                      setError(null)
                    }}
                  />
                  <span>
                    我確認要移除這 {num(diff.counts.removed)} 個編號
                    {removedInUse > 0 &&
                      `（其中${diff.counts.removed > diff.detailLimit ? '至少' : ''} ${num(removedInUse)} 個還有線在用）`}
                  </span>
                </label>
              )}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void submit()}
                className="rounded-md bg-[#0086DB] px-4 py-2 text-sm font-medium text-white hover:bg-[#0074bf] disabled:opacity-50"
              >
                {busy === 'import' ? '匯入中…' : '匯入並生效'}
              </button>
            </div>
          )}
          {error && (
            <div role="alert" className="mt-4 break-words rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}
        </section>

        {versions && versions.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">版本紀錄</h2>
            <Table heads={['版本', '筆數', '差異', '檔名', '匯入者', '匯入時間', '狀態']}>
              {versions.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-medium">{v.label}</td>
                  <td className="px-3 py-2 tabular-nums">{num(v.rowCount)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">
                    {KINDS.filter((k) => v.counts[k.key] > 0)
                      .map((k) => `${k.label} ${num(v.counts[k.key])}`)
                      .join('・') || '—'}
                  </td>
                  <td className="min-w-[12rem] break-all px-3 py-2 text-xs">{v.filename}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{v.importedBy ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{time(v.importedAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {v.isActive ? (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800">生效中</span>
                    ) : (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">已被新版取代</span>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            <p className="mt-2 text-xs text-slate-500">要退回舊版，請重新匯入舊版的檔案。</p>
          </section>
        )}
      </main>
    </AppShell>
  )
}
