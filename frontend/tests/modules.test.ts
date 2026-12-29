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
  assert.deepEqual(open('/level3/dashboard'), [...roles])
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
