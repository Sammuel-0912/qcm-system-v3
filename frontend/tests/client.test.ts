import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

const store = new Map<string, string>()
let events: string[] = []
;(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
  dispatchEvent: (e: Event) => void events.push(e.type),
}

const session = await import('../src/api/session.ts')
const { api, ApiError, EightDFormError, RecordFormError, KpovMasterRemovedError } = await import(
  '../src/api/client.ts'
)

type Call = { url: string; init: RequestInit }
let calls: Call[] = []

function respond(status: number, body: unknown, statusText = '') {
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return new Response(status === 204 ? null : text, { status, statusText })
  }) as typeof fetch
}

async function failure(promise: Promise<unknown>): Promise<any> {
  try {
    await promise
  } catch (err) {
    return err
  }
  assert.fail('應該要失敗')
}

beforeEach(() => {
  calls = []
  events = []
  session.setDataset(null)
})

test('401 通知登入頁；登入失敗的 401 不通知', async () => {
  respond(401, { detail: '請先登入' })
  assert.equal((await failure(api.me())).message, '請先登入')
  assert.deepEqual(events, ['qcm:unauthorized'])
  events = []
  respond(401, { detail: '帳號或密碼錯誤' })
  assert.equal((await failure(api.login('a', 'b'))).message, '帳號或密碼錯誤')
  assert.deepEqual(events, [])
})

test('403／404／409 的中文訊息原樣帶出', async () => {
  for (const status of [403, 404, 409]) {
    respond(status, { detail: `訊息${status}` })
    for (const call of [api.level3(), api.users(), api.deleteRepair(1)]) {
      const err = await failure(call)
      assert.ok(err instanceof ApiError)
      assert.equal(err.message, `訊息${status}`)
    }
    assert.deepEqual(events, [])
  }
})

const invalid = { detail: [{ loc: ['query', 'days'], msg: '天數超出範圍' }] }

test('422 陣列 detail：POST/PATCH 會串出訊息', async () => {
  respond(422, invalid)
  assert.equal((await failure(api.updateUser(1, {}))).message, '天數超出範圍')
})

test('422 陣列 detail：GET 不可顯示 [object Object]', async () => {
  respond(422, invalid)
  assert.match((await failure(api.checkTrend(999))).message, /天數超出範圍|失敗/)
})

test('422 陣列 detail：匯入不可顯示 [object Object]', async () => {
  respond(422, invalid)
  const err = await failure(api.import(new File(['x'], 'a.xlsx')))
  assert.doesNotMatch(err.message, /\[object Object\]/)
})

test('422 物件 detail：欄位錯誤帶給表單', async () => {
  respond(422, { detail: { message: '有欄位不合格', errors: { owner: '必填' } } })
  const eight = await failure(api.saveEightD('repair', 1, {} as never))
  assert.ok(eight instanceof EightDFormError)
  assert.deepEqual((eight as any).errors, { owner: '必填' })
  const record = await failure(api.createRecord('repair', {}))
  assert.ok(record instanceof RecordFormError)
  assert.equal(record.message, '有欄位不合格')
  respond(409, { detail: { message: '已經存在', id: 7 } })
  assert.equal((await failure(api.createRecord('complaint', {}))).existingId, 7)
})

test('KPOV 字典匯入 409 帶回最新差異', async () => {
  respond(409, { detail: { message: 'x', diff: { counts: { removed: 2 } } } })
  const err = await failure(api.importKpovMaster(new File(['x'], 'a.xlsx'), false))
  assert.ok(err instanceof KpovMasterRemovedError)
  assert.equal((err as any).diff.counts.removed, 2)
})

// HTTP/2（HTTPS 代理、Cloudflare）沒有 statusText；頁面用 {error && …}，空字串＝完全沒有提示
const html = '<html><body>502 Bad Gateway</body></html>'
const serverErrorCalls: [string, () => Promise<unknown>][] = [
  ['GET', () => api.level3()],
  ['POST/DELETE', () => api.deleteRepair(1)],
  ['拍照點檢上傳', () =>
    api.checkInspect({
      item: { equipmentCode: 'e', kpovNo: null, checkContent: 'c' },
      file: new File(['x'], 'a.jpg'),
      status: 'ok',
    })],
  ['8D 儲存', () => api.saveEightD('repair', 1, {} as never)],
  ['匯入', () => api.import(new File(['x'], 'a.xlsx'))],
]
for (const [name, call] of serverErrorCalls) {
  test(`500/502 HTML、沒有 statusText：${name} 仍要有錯誤訊息`, async () => {
    respond(502, html)
    const err = await failure(call())
    assert.ok(err instanceof ApiError)
    assert.ok(err.message.trim(), '錯誤訊息是空字串')
  })
}

test('沒有 detail 的錯誤：中文訊息加 HTTP 狀態碼，不用英文 statusText', async () => {
  respond(504, '', 'Gateway Time-out')
  assert.equal((await failure(api.level3())).message, '請求失敗（HTTP 504）')
  respond(500, 'Internal Server Error')
  assert.equal((await failure(api.deleteRepair(1))).message, '刪除失敗（HTTP 500）')
  assert.equal((await failure(api.createRecord('repair', {}))).message, '新增失敗（HTTP 500）')
  respond(422, { detail: [] })
  assert.equal((await failure(api.checkTrend(7))).message, '請求失敗（HTTP 422）')
})

const file = () => new File(['x'], 'a.png')
const everyKind = () => [
  api.level3(),
  api.deleteRepair(1),
  api.login('a', 'b'),
  api.saveEightD('repair', 1, {} as never),
  api.createRecord('repair', {}),
  api.uploadMeasurePhoto('repair', 1, 'short', file()),
  api.deleteLevel3Photo('WJ1-SIM-L1', { id: 1, url: '/a.png' } as never),
  api.import(file()),
  api.checkImport(file()),
  api.heartbeat('s'),
]

test('斷網：顯示中文訊息，不是瀏覽器的 Failed to fetch', async () => {
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch')
  }) as typeof fetch
  for (const call of everyKind()) {
    const err = await failure(call)
    assert.ok(err instanceof ApiError)
    assert.equal(err.message, '無法連線到伺服器，請確認網路後再試')
  }
  assert.deepEqual(events, [])
})

test('AbortError 原樣丟出', async () => {
  const abort = new DOMException('aborted', 'AbortError')
  globalThis.fetch = (async () => {
    throw abort
  }) as typeof fetch
  for (const call of everyKind()) assert.equal(await failure(call), abort)
})

test('204 刪除照片算成功', async () => {
  respond(204, '')
  await api.deleteMeasurePhoto('repair', 1, 2)
  await api.deleteLevel3Photo('WJ1-SIM-L1', { id: 3, url: '/a?b=1&c.png' } as never)
  assert.equal(calls[1].url, '/api/v1/level3/photo/3?photoUrl=%2Fa%3Fb%3D1%26c.png')
})

test('資料集 header：帶目前線別，明確指定的不覆蓋', async () => {
  respond(200, {})
  await api.level3()
  assert.equal(new Headers(calls[0].init.headers).has('X-QCM-Dataset'), false)
  session.setDataset('WJ2-DCS-PM1')
  await api.level3()
  assert.equal(new Headers(calls[1].init.headers).get('X-QCM-Dataset'), 'WJ2-DCS-PM1')
  await api.uploadLevel3Photo({
    dataset: 'WJ1-DCS-PM1', equipmentCode: 'e', kpovNo: 'k', file: new File(['x'], 'a.png'),
  })
  assert.equal(new Headers(calls[2].init.headers).get('X-QCM-Dataset'), 'WJ1-DCS-PM1')
})

test('查詢字串：空值不送、多選重複參數、中文與 & 會編碼', async () => {
  respond(200, {})
  const filter = {
    occurredFrom: '', occurredTo: '2026-12-31', groups: ['A&B', 'C D'], stations: [],
    kpovs: [], improvedFrom: '', improvedTo: '', due: '' as const,
  }
  await api.repairs(filter, 2)
  const url = new URL(calls[0].url, 'http://x')
  assert.deepEqual(url.searchParams.getAll('group'), ['A&B', 'C D'])
  assert.equal(url.searchParams.get('page'), '2')
  assert.deepEqual([...url.searchParams.keys()], ['occurredTo', 'group', 'group', 'page'])
  session.setDataset('WJ1-DCS-PM1')
  const link = new URL(api.recordsExportUrl('complaint', filter), 'http://x')
  assert.equal(link.pathname, '/api/v1/complaints/export')
  assert.equal(link.searchParams.has('page'), false)
  assert.equal(link.searchParams.get('dataset'), 'WJ1-DCS-PM1')
  assert.equal(api.level3ExportUrl(), '/api/v1/level3/export?dataset=WJ1-DCS-PM1')
})

test('localStorage 不能用時（隱私模式）不會炸', () => {
  const storage = (globalThis as any).window.localStorage
  const broken = () => {
    throw new Error('SecurityError')
  }
  ;(globalThis as any).window.localStorage = { getItem: broken, setItem: broken, removeItem: broken }
  session.setDataset('WJ3-X-Y')
  assert.equal(session.getDataset(), 'WJ3-X-Y')
  session.setDataset(null)
  assert.equal(session.getDataset(), null)
  ;(globalThis as any).window.localStorage = storage
})
