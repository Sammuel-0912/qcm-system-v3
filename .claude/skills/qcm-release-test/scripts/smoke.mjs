// 唯讀 Smoke：除了登入、登出之外只送 GET，不寫入任何業務資料，可用於正式環境。
// 用法：node smoke.mjs <網址>；帳密由 smoke.ps1 以環境變數 SMOKE_USERNAME／SMOKE_PASSWORD 帶入。
const base = (process.argv[2] ?? '').replace(/\/$/, '')
if (!/^https?:\/\//.test(base)) throw new Error('用法：node smoke.mjs <網址>')
const { SMOKE_USERNAME: username, SMOKE_PASSWORD: password } = process.env
let bad = 0
const check = (name, ok, detail = '') => {
  if (!ok) bad++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
}
const call = async (path, init = {}) => {
  const t = performance.now()
  try {
    const r = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(60000), ...init })
    const body = Buffer.from(await r.arrayBuffer())
    return { status: r.status, headers: r.headers, body, text: body.toString('utf8'), ms: Math.round(performance.now() - t) }
  } catch (e) {
    return { status: 0, headers: new Headers(), body: Buffer.alloc(0), text: String(e.cause?.code ?? e.message), ms: 0 }
  }
}

const home = await call('/')
check('首頁打得開', home.status === 200 && home.text.includes('id="root"'), `${home.status || home.text} ${home.ms}ms`)
const assets = [...home.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
const got = await Promise.all(assets.map((a) => call(a)))
check('程式與樣式檔都載得到', assets.length > 0 && got.every((r) => r.status === 200 && !/text\/html/.test(r.headers.get('content-type') ?? '')), assets.join(' '))

const APIS = ['/auth/me', '/datasets', '/repairs', '/complaints', '/overview/broadcast', '/risk/priority', '/station-levels/kpov', '/process/summary', '/check-inspections']
for (const [i, r] of (await Promise.all(APIS.map((p) => call(`/api/v1${p}`)))).entries()) check(`未登入擋下 ${APIS[i]}`, r.status === 401, String(r.status || r.text))

if (!username) console.log('SKIP 登入後的檢查（沒有輸入帳號）')
else {
  const r = await call('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith('qcm_session='))?.split(';')[0]
  check('登入', r.status === 200 && !!cookie, `${r.status} ${r.ms}ms`)
  if (cookie) {
    const ds = await call('/api/v1/datasets', { headers: { cookie } })
    let keys = []
    try { keys = JSON.parse(ds.text).map((d) => d.key) } catch { /* 下面會判失敗 */ }
    check('讀取線別', ds.status === 200, `${ds.status}，${keys.length} 條線`)
    if (!keys.length) console.log('SKIP 各頁資料（還沒有匯入任何線別）')
    for (const key of keys) {
      const headers = { cookie, 'X-QCM-Dataset': key }
      const rs = await Promise.all(APIS.map((p) => call(`/api/v1${p}`, { headers })))
      const wrong = rs.map((x, i) => [APIS[i], x.status]).filter(([, s]) => s !== 200)
      check(`${key} 各頁資料`, !wrong.length, wrong.length ? JSON.stringify(wrong) : `最慢 ${Math.max(...rs.map((x) => x.ms))}ms`)
    }
    if (keys.length) {
      const x = await call('/api/v1/repairs/export', { headers: { cookie, 'X-QCM-Dataset': keys[0] } })
      check(`${keys[0]} 維修下載 Excel`, (x.status === 200 && x.body.subarray(0, 2).toString() === 'PK') || x.status === 404, `${x.status}${x.status === 404 ? ' 沒有維修紀錄' : ''} ${x.ms}ms`)
    }
    const out = await call('/api/v1/auth/logout', { method: 'POST', headers: { cookie } })
    check('登出', out.status < 300, String(out.status))
  }
}
console.log(`\n${bad ? `有 ${bad} 項失敗` : '全部通過'}`)
process.exitCode = bad ? 1 : 0
