// 各測試共用的小工具：路由清單（直接讀 App.tsx）、登入後的分頁、頁面問題收集、API 對帳。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { BASE, EXTRA_WAIT, FRONTEND, login } from './env.mjs'
import { sleep } from './cdp.mjs'

export const ROOT_READY = `(()=>{const r=document.getElementById('root');return !!r && r.innerText.trim().length>0})()`
export const OVERFLOW_OK = `document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth`

/** 從 frontend/src/App.tsx 讀出所有 <Route path="...">，新增路由會自動納入。 */
export function routes() {
  const src = readFileSync(path.join(FRONTEND, 'src/App.tsx'), 'utf8')
  const out = []
  for (const m of src.matchAll(/<Route\s+path="([^"]+)"/g)) if (!m[1].includes('*')) out.push(m[1])
  return [...new Set(out)]
}

/** 以 API 登入（拿 cookie），再開一個獨立 context 的分頁並注入 cookie。 */
export async function session(br, account, name) {
  const cookie = await login(account.username, account.password)
  const contextId = await br.newContext()
  const page = await br.newPage(contextId, name)
  await page.setCookie('qcm_session', cookie, BASE)
  return { page, contextId, cookie }
}

/** 導到路由，等 #root 有內容，再等資料請求跑完一小段時間。 */
export async function visit(page, route, { width = 1440, height = 900, mobile = false } = {}) {
  await page.setViewport(width, height, mobile)
  page.clearLog()
  await page.nav(BASE + route, 800)
  await page.waitFor(ROOT_READY, 8000)
  await sleep(500 + EXTRA_WAIT)
}

/** 這一頁的問題：未捕捉例外、console.error、5xx。 */
export function issues(page) {
  return [...page.errors, ...page.bad.map((b) => '5xx ' + b)]
}

export async function apiGet(cookie, p, dataset) {
  const headers = { cookie: `qcm_session=${cookie}` }
  if (dataset) headers['X-QCM-Dataset'] = dataset
  const r = await fetch(BASE + p, { headers })
  return { status: r.status, body: r.status === 200 ? await r.json() : await r.text() }
}

/** 數某個序號在某條線的維修紀錄筆數（逐頁讀完，不依賴列表篩選）。 */
export async function countRepairSerial(cookie, dataset, serial) {
  let page = 1
  let n = 0
  for (;;) {
    const r = await apiGet(cookie, `/api/v1/repairs?pageSize=50&page=${page}`, dataset)
    if (r.status !== 200) return { error: `${r.status}` }
    n += r.body.items.filter((i) => i.serialNo === serial).length
    if (page * 50 >= r.body.total) return { count: n }
    page++
  }
}
