import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'

const { api, ApiError } = await import('../src/api/client.ts')
const { isBlank } = await import('../src/blank.ts')

let calls: string[] = []
const at = (pathname: string) => Object.assign(globalThis, { location: { pathname } })

beforeEach(() => {
  calls = []
  globalThis.fetch = (async (input: string) => {
    calls.push(String(input))
    return new Response('{"total":7,"items":[]}', { headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
})
afterEach(() => {
  delete (globalThis as { location?: unknown }).location
})

const filter = { occurredFrom: '', occurredTo: '', groups: [], stations: [], kpovs: [], improvedFrom: '', improvedTo: '', due: '' } as const

test('空白模式只看 /dqa/ 底下的網址', () => {
  assert.equal(isBlank('/dqa/quality'), true)
  for (const path of ['/quality', '/home', '/dqa', '/dqax/quality', '']) assert.equal(isBlank(path), false)
})

test('DQA 各頁的查詢都回空資料，一次請求都不送', async () => {
  at('/dqa/quality')
  const overview = await api.overview('WJ1/DCS/PM1', 'month')
  assert.deepEqual(overview.path, ['WJ1', 'DCS', 'PM1'])
  assert.deepEqual([overview.levels, overview.openRepairs, overview.openComplaints, overview.bubbles], [[0, 0, 0, 0], 0, 0, []])
  for (const [window, n] of [['day', 7], ['week', 7], ['month', 30], ['year', 12]] as const) {
    const board = await api.plantBoard(window)
    assert.equal(board.buckets.length, n)
    assert.equal(new Set(board.buckets).size, n)
    assert.equal(board.plants.length, 8)
    assert.ok(board.plants.every((p) => p.history.levels.length === n && p.levels.every((x) => x === 0)))
  }
  assert.deepEqual((await api.overviewBroadcast('', 'week')).alerts, [])
  assert.equal((await api.kpov({ view: 'current', level: '3' })).total, 0)
  assert.deepEqual((await api.stationKpovLevels()).stations, [])
  assert.deepEqual((await api.stationRisk('week')).stations, {})
  assert.deepEqual((await api.checkMonitor()).items, [])
  assert.deepEqual((await api.checkItems()).items, [])
  assert.deepEqual((await api.checkItemSettings()).items, [])
  assert.deepEqual((await api.stopList()).items, [])
  assert.equal((await api.repairs({ ...filter, groups: [], stations: [], kpovs: [] }, 1)).total, 0)
  assert.equal((await api.photoInspections({})).total, 0)
  assert.deepEqual(await api.photoInspectionStats(), [])
  assert.equal((await api.checkTrend(14)).series.length, 14)
  assert.deepEqual((await api.level3()).items, [])
  assert.deepEqual((await api.lineSettings()).stations, [])
  assert.equal((await api.kpovMaster()).version, null)
  assert.equal((await api.searchKpovMaster({ q: 'K' })).total, 0)
  assert.deepEqual((await api.equipKpiv({})).rows, [])
  assert.deepEqual(calls, [])
})

test('DQA 的新增、修改、上傳、刪除與沒列到的查詢都擋下，不送到後端', async () => {
  at('/dqa/process')
  const file = new File(['x'], 'x.xlsx')
  const attempts = [
    () => api.createRecord('repair', {}),
    () => api.saveEightD('repair', 1, {}),
    () => api.deleteRepair(1),
    () => api.import(file),
    () => api.importEquipLib('kpiv', file),
    () => api.countImport(file),
    () => api.setCheckItemActive(1, false),
    () => api.deleteStopItem(1),
    () => api.deleteShiftVersion('2026-01-01'),
    () => api.repair(1),
    () => api.riskPriority(),
  ]
  for (const attempt of attempts) await assert.rejects(attempt, (err) => err instanceof ApiError && /DQA/.test(err.message))
  assert.deepEqual(calls, [])
})

test('登入狀態、上線人數與模塊頁數字照常；MQA 不受影響', async () => {
  at('/dqa/quality')
  await api.me()
  await api.heartbeat('a')
  await api.moduleKpis()
  await api.agentStatus()
  assert.equal(calls.length, 4)
  at('/process')
  assert.equal((await api.repairs({ ...filter, groups: [], stations: [], kpovs: [] }, 1)).total, 7)
  assert.equal(calls.length, 5)
})
