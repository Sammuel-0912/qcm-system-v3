import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'

const { api } = await import('../src/api/client.ts')
const { getDataset, setDataset } = await import('../src/api/session.ts')
const { isDqa } = await import('../src/dqa.ts')

let calls: { url: string; module: string | null; dataset: string | null }[] = []
const at = (pathname: string) => Object.assign(globalThis, { location: { pathname } })

beforeEach(() => {
  calls = []
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
  Object.assign(globalThis, { window: { localStorage, dispatchEvent: () => true } })
  setDataset(null, 'mqa')
  setDataset(null, 'dqa')
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    calls.push({ url: String(url), module: headers.get('X-QCM-Module'), dataset: headers.get('X-QCM-Dataset') })
    return new Response('{}', { headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
})
afterEach(() => {
  delete (globalThis as { location?: unknown }).location
  delete (globalThis as { window?: unknown }).window
})

const filter = { occurredFrom: '', occurredTo: '', groups: [], stations: [], kpovs: [], improvedFrom: '', improvedTo: '', due: '' } as const

test('DQA 只看 /dqa/ 底下的網址', () => {
  assert.equal(isDqa('/dqa/quality'), true)
  for (const path of ['/quality', '/home', '/dqa', '/dqax/quality', '']) assert.equal(isDqa(path), false)
})

test('DQA 頁面的查詢、上傳、新增、修改、刪除都標明 DQA；MQA 頁面不帶', async () => {
  const file = new File(['x'], 'WJ1-DCS-PM1-數據庫-1228.xlsx')
  const actions = [
    () => api.overview('WJ1/DCS/PM1', 'month'),
    () => api.level3(),
    () => api.import(file),
    () => api.importEquipLib('kpiv', file),
    () => api.createRecord('repair', {}),
    () => api.saveEightD('repair', 1, {}),
    () => api.deleteRepair(1),
    () => api.setCheckItemActive(1, false),
    () => api.deleteStopItem(1),
  ]
  for (const [path, expected] of [['/dqa/process', 'dqa'], ['/process', null]] as const) {
    calls = []
    at(path)
    for (const act of actions) await act()
    assert.equal(calls.length, actions.length)
    assert.ok(calls.every((c) => c.module === expected), path)
  }
})

test('DQA 與 MQA 各自記得選的線', async () => {
  at('/quality')
  setDataset('WJ1-DCS-PM1')
  at('/dqa/quality')
  assert.equal(getDataset(), null)
  setDataset('WJ4-MS-AT01')
  await api.level3()
  at('/quality')
  await api.level3()
  assert.deepEqual(calls.map((c) => c.dataset), ['WJ4-MS-AT01', 'WJ1-DCS-PM1'])
})

test('直接下載的網址在 DQA 帶 module=dqa', () => {
  at('/dqa/process')
  setDataset('WJ1-DCS-PM1')
  assert.match(api.recordsExportUrl('repair', { ...filter, groups: [], stations: [], kpovs: [] }), /[?&]dataset=WJ1-DCS-PM1&module=dqa$/)
  assert.match(api.level3ExportUrl(), /\?dataset=WJ1-DCS-PM1&module=dqa$/)
  at('/process')
  assert.doesNotMatch(api.level3ExportUrl(), /module/)
})
