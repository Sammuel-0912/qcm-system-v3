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
  assert.deepEqual(m.MODULES.map((x) => x.code ?? x.name), ['DQA', 'MQA', 'SQA', 'VQA', '系統管理', 'AI 助理'])
  const menu = (role: (typeof roles)[number]) =>
    m.pagesFor(m.MODULES[1], role).filter((p) => !p.hidden).map((p) => p.label)
  const all = ['總覽', '製程風險管理', 'KPOV 字典', '產線設定', '高風險點檢看板', '拍照管理', '高風險項參數設定', '1pcs停線清單']
  assert.deepEqual(menu('plant_admin'), all)
  assert.deepEqual(menu('user'), all.filter((x) => x !== '產線設定'))
  assert.deepEqual(menu('manager'), all.filter((x) => x !== '產線設定' && x !== '拍照管理'))
  assert.equal(m.moduleOf('/complaints')?.id, 'sqa')
  assert.equal(m.moduleOf('/equip-levels/qc'), null)
  assert.deepEqual(m.MODULES.find((x) => x.id === 'sqa')!.pages.map((p) => p.label), ['客訴案件管理', '客訴案件維護'])
  assert.deepEqual(open('/complaint-maintenance'), [...roles])
})

test('DQA 選單（v2.81），網址都在 /dqa/ 底下', () => {
  const [dqa] = m.MODULES
  for (const role of roles) {
    assert.deepEqual(m.pagesFor(dqa, role).map((p) => p.label), [
      '總覽', '新機種製程風險管理', '高風險項參數設定', 'Issue log', '1pcs停線清單',
    ])
    assert.equal(m.accessOf('dqa', role), m.accessOf('mqa', role))
  }
  assert.ok(dqa.pages.every((p) => p.to.startsWith('/dqa/')))
  assert.deepEqual(dqa.pages.filter((p) => p.group).map((p) => [p.to, !!p.groupHead]), [
    ['/dqa/process', true], ['/dqa/level3', false], ['/dqa/issue-log', false],
  ])
  assert.equal(m.moduleOf('/dqa/level3/check-items')?.id, 'dqa')
  assert.equal(m.moduleOf('/dqa/ar/photo'), null)
})

test('VQA 選單（v2.82）', () => {
  const vqa = m.MODULES.find((x) => x.id === 'vqa')!
  for (const role of roles) {
    assert.deepEqual(m.pagesFor(vqa, role).map((p) => p.label), [
      '關鍵供應商SPU全製程管理', '關鍵材料SPU管理', 'KPOV/KPIV 高風險項管理',
    ])
  }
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
