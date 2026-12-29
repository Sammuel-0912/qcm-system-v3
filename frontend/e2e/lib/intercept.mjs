// CDP Fetch 攔截與畫面小工具（06、07 共用）。
import { sleep } from './cdp.mjs'
import { OVERFLOW_OK } from './helpers.mjs'
import { SHOTS } from './env.mjs'

export const q = (v) => JSON.stringify(v)

export const button = (scope, text) =>
  `[...document.querySelectorAll(${q(scope + ' button')})].find(b=>b.innerText.trim()===${q(text)})`
export const textOf = (page, sel) => page.eval(`document.querySelector(${q(sel)})?.innerText ?? ''`)
export const hasRetry = (scope) => `!!(${button(scope, '重試')})`

/**
 * 攔截這個分頁的 API。mode：pass | 500 | 403 | offline；failAuth：是否連 /api/v1/auth/* 一起攔截；
 * only：只攔截符合的網址（不看 failAuth）。fake：[[網址規則, 回應字串或 (url)=>字串]]。
 * delay：{ pattern, ms, body } 讓符合的請求晚一點才回 body。writes 記錄所有非 GET 的 API 請求。
 */
export async function intercept(page) {
  const state = { mode: 'pass', failAuth: false, only: null, fake: [], delay: null, writes: [] }
  page.fetchHandler = (params) => {
    const { requestId } = params
    const { url, method } = params.request
    if (method !== 'GET' && !/\/(presence|auth)\//.test(url)) state.writes.push(`${method} ${url}`)
    const isAuth = /\/api\/v1\/auth\//.test(url)
    const wanted = state.only ? state.only.test(url) : !isAuth || state.failAuth
    const hit = /\/api\//.test(url) && state.mode !== 'pass' && wanted
    const send = (name, args) => page.c(name, { requestId, ...args }).catch(() => {})
    const reply = (code, type, body) =>
      send('Fetch.fulfillRequest', {
        responseCode: code,
        responseHeaders: [{ name: 'content-type', value: type }],
        body: Buffer.from(body).toString('base64'),
      })
    if (state.delay?.pattern.test(url)) {
      const { ms, body } = state.delay
      return setTimeout(() => reply(200, 'application/json', body), ms)
    }
    // 假回應；正在模擬失敗的網址除外
    const fake = state.fake.find(([pattern]) => pattern.test(url))
    if (fake && !(state.mode !== 'pass' && state.only?.test(url))) {
      return reply(200, 'application/json', typeof fake[1] === 'function' ? fake[1](url) : fake[1])
    }
    if (!hit) return send('Fetch.continueRequest', {})
    if (state.mode === 'offline') return send('Fetch.failRequest', { errorReason: 'InternetDisconnected' })
    // 和真的伺服器一樣：未處理的例外回純文字
    return state.mode === '500'
      ? reply(500, 'text/plain; charset=utf-8', 'Internal Server Error')
      : reply(Number(state.mode), 'application/json', '{"detail":"沒有權限"}')
  }
  await page.c('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }] })
  return state
}

/** 錯誤畫面在桌機與手機寬度各存一張，手機不可出現橫向捲動。 */
export async function shots(page, check, name, focus) {
  for (const [w, h] of [[1440, 900], [375, 812]]) {
    await page.setViewport(w, h, w < 500)
    await sleep(500)
    if (focus) await page.eval(`document.querySelector(${q(focus)})?.scrollIntoView({block:'center'})`)
    await sleep(200)
    await page.screenshot(`${SHOTS}/${name}-${w}.png`)
  }
  check(`375 寬錯誤畫面 ${name}：沒有橫向捲動`, await page.eval(OVERFLOW_OK))
  await page.setViewport(1440, 900)
  await sleep(500) // 等版面從手機寬度排回桌面，否則接下來的點擊會按到旁邊
}

