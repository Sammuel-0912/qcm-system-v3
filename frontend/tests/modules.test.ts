import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const m = await import('../src/modules.ts')
const roles = ['super_admin', 'manager', 'plant_admin', 'user'] as const
const open = (path: string) => roles.filter((r) => m.canOpen(path, r).ok)

test('角色 × 網址', () => {
  assert.deepEqual(open('/admin/users'), ['super_admin', 'plant_admin'])
  assert.deepEqual(open('/admin/kpov-master'), ['super_admin'])
  assert.deepEqual(open('/agent'), ['super_admin'])
  assert.deepEqual(open('/ar/photo'), ['super_admin', 'plant_admin', 'user'])
  assert.deepEqual(open('/ar/photo/'), ['super_admin', 'plant_admin', 'user'])
  assert.deepEqual(open('/ar/dashboard'), [...roles])
  assert.deepEqual(open('/equip-levels/params'), [...roles])
  assert.deepEqual(open('/kpov-dictionary'), [...roles])
  assert.deepEqual(open('/admin/settings'), ['super_admin', 'plant_admin'])
  assert.deepEqual(open('/risk'), [...roles])
  assert.match(m.canOpen('/admin/settings', 'user').reason ?? '', /廠管理者以上/)
})

test('六大模塊與 MQA 選單（v2.65）', () => {
  assert.deepEqual(m.MODULES.map((x) => x.code ?? x.name), ['DQA', 'MQA', 'VQA', 'SQA', '系統管理', 'AI 助理'])
  const menu = (role: (typeof roles)[number]) =>
    m.pagesFor(m.MODULES[1], role).filter((p) => !p.hidden).map((p) => p.label)
  const all = ['總覽', '製程風險管理', 'KPOV 字典', '產線設定', '高風險點檢看板', '拍照管理', '高風險項參數設定', '1pcs停線清單']
  assert.deepEqual(menu('plant_admin'), all)
  assert.deepEqual(menu('user'), all.filter((x) => x !== '產線設定'))
  assert.deepEqual(menu('manager'), all.filter((x) => x !== '產線設定' && x !== '拍照管理'))
  assert.equal(m.moduleOf('/complaints')?.id, 'sqa')
  assert.equal(m.moduleOf('/equip-levels/qc'), null)
  assert.deepEqual(m.MODULES[3].pages.map((p) => p.label), ['客訴案件管理', '客訴案件維護'])
  assert.deepEqual(open('/complaint-maintenance'), [...roles])
})

test('DQA 選單與權限同 MQA，網址都在 /dqa/ 底下（v2.75）', () => {
  const [dqa, mqa] = m.MODULES
  for (const role of roles) {
    const shown = m.pagesFor(mqa, role).filter((p) => !p.hidden)
    assert.deepEqual(
      m.pagesFor(dqa, role).map((p) => [p.label, p.to, p.also]),
      shown.map((p) => [p.label, `/dqa${p.to}`, p.also?.map((to) => `/dqa${to}`)]),
    )
    assert.equal(m.accessOf('dqa', role), m.accessOf('mqa', role))
  }
  assert.equal(m.moduleOf('/dqa/level3/check-items')?.id, 'dqa')
  assert.deepEqual(open('/dqa/admin/settings'), ['super_admin', 'plant_admin'])
  assert.deepEqual(open('/dqa/ar/photo'), ['super_admin', 'plant_admin', 'user'])
})

test('App.tsx 的每個頁面都歸在某個模塊（否則任何角色都打得開）', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const paths = [...app.matchAll(/path="([^"]+)" element=\{<Protected/g)].map((x) => x[1])
  assert.ok(paths.length > 15)
  assert.deepEqual(paths.filter((p) => p !== '/home' && !m.moduleOf(p)), [])
})

test('未登入、相似前綴', () => {
  assert.equal(m.canOpen('/quality', undefined).ok, false)
  assert.deepEqual(m.usableModules(undefined), [])
  assert.equal(m.moduleOf('/risky'), null)
  assert.equal(m.moduleOf('/admin'), null)
})
