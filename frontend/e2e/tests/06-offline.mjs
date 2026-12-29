// 測試 6：用 CDP Fetch 攔截 API 請求，模擬伺服器 500 與離線（斷線）。
//   A. 資料 API 回 500／斷線（登入狀態檢查 /auth/* 放行）→ 頁面要顯示錯誤訊息、不能空白。
//   B. 連登入狀態檢查 /auth/me 一起 500／斷線 → 不應被當成「未登入」而跳回登入頁（misleading）。
//   C. 取消攔截後重新整理 → 資料要能再次載入。
//   D. 登入狀態：第一次載入失敗顯示重試、登入頁顯示錯誤、已登入者不被踢出、403 才回登入頁。
//   E. 只有一支 API 失敗：該區塊顯示錯誤與重試，不可看起來像 0 筆／沒有資料；按重試可恢復。
import { session, visit, ROOT_READY } from '../lib/helpers.mjs'
import { intercept, shots, q, button, textOf, hasRetry } from '../lib/intercept.mjs'
import { acct, workbookPath, BASE, SUPER } from '../lib/env.mjs'
import { sleep } from '../lib/cdp.mjs'

const HINT = /失敗|錯誤|無法|稍後|重試|重新|連線|網路|離線/
// 原始文字（瀏覽器或伺服器的英文錯誤，直接顯示給使用者）
const RAW = /Failed to fetch|NetworkError|Internal Server Error|Unexpected token|\[object Object\]|undefined/

/** 主要內容區的文字（失敗訊息出現在這裡；不含導覽列與右上角選單）。 */
const mainText = (page) => page.eval(`(document.querySelector('main')||document.body).innerText`).then((t) => (t ?? '').trim())

const AGENT_ON = JSON.stringify({
  enabled: true, model: 'fake', fake: true, maxSteps: 1, dailyLimit: 1, remainingToday: 1, tools: [],
})
export async function run({ br, check }) {
  const { page, contextId } = await session(br, acct('WJ1', 'u0'), 'offline')
  const state = await intercept(page)

  // A：資料 API 失敗
  for (const [label, mode] of [['500', '500'], ['離線', 'offline']]) {
    state.mode = mode
    state.failAuth = false
    for (const route of ['/quality', '/process']) {
      await visit(page, route)
      await sleep(1500)
      const text = await mainText(page)
      const root = await page.eval(ROOT_READY)
      const raw = text.match(RAW)
      check(
        `API ${label}（資料）${route}：頁面有錯誤訊息、不空白、沒有原始錯誤字`,
        root && text.length >= 6 && HINT.test(text) && !raw,
        `路徑=${await page.eval('location.pathname')} 原始字=${raw?.[0] ?? '無'} 主內容=${JSON.stringify(text.slice(0, 160))}`,
      )
    }
  }

  // B：登入狀態檢查也失敗（工作階段還有效，只是伺服器壞掉）
  for (const [label, mode] of [['500', '500'], ['離線', 'offline']]) {
    state.mode = mode
    state.failAuth = true
    await visit(page, '/quality')
    await sleep(1500)
    const path = await page.eval('location.pathname')
    const text = (await page.text()).trim()
    check(
      `API ${label}（含登入狀態檢查）/quality：不應被當成未登入而跳回登入頁`,
      path !== '/login',
      `路徑=${path}，畫面只剩登入表單：${JSON.stringify(text.slice(0, 60))}`,
    )
    const form = await page.eval(`!!document.querySelector('input[type=password]')`)
    check(
      `API ${label}（含登入狀態檢查）/quality：中文錯誤與重試按鈕，不顯示登入表單`,
      !form && HINT.test(text) && !RAW.test(text) && (await page.eval(hasRetry('body'))),
      `登入表單=${form} 畫面=${JSON.stringify(text.slice(0, 120))}`,
    )
  }

  // D1：第一次載入失敗後按重試即可恢復（不重新整理）
  await shots(page, check, 'auth-first-load')
  state.mode = 'pass'
  await page.click(button('body', '重試'))
  check(
    '登入狀態檢查恢復後按「重試」：回到原頁並載入資料',
    (await page.waitFor(`/WJ1站/.test(document.body.innerText)`, 10000)) &&
      (await page.eval('location.pathname')) === '/quality',
    `文字=${JSON.stringify((await page.text()).slice(0, 120))}`,
  )

  // D2：403 才算登入失效
  state.mode = '403'
  state.only = /\/auth\/me/
  await visit(page, '/quality')
  check(
    '登入狀態檢查回 403：回登入頁',
    await page.waitFor(`location.pathname==='/login' && !!document.querySelector('input[type=password]')`, 5000),
    `路徑=${await page.eval('location.pathname')}`,
  )
  state.only = null
  state.mode = 'pass'

  // C：取消攔截 → 恢復正常
  state.mode = 'pass'
  state.failAuth = false
  await page.c('Fetch.disable')
  await visit(page, '/quality')
  const back = await page.waitFor(`/WJ1站/.test(document.body.innerText)`, 10000)
  check('取消攔截後重新整理：資料再次載入', back, `文字=${JSON.stringify((await page.text()).slice(0, 120))}`)

  await page.close()
  await br.disposeContext(contextId)

  await loginWhileBroken(br, check)
  await keepLoadedUser(br, check)
  await partialFailures(br, check)
  await dashboardFailures(br, check)
}

async function loginWhileBroken(br, check) {
  const contextId = await br.newContext()
  const page = await br.newPage(contextId, 'login-500')
  const state = await intercept(page)
  const account = acct('WJ3', 'u0')
  await page.setViewport(1440, 900)
  await page.nav(BASE + '/login', 800)
  await page.waitFor(`!!document.querySelector('input[type=password]')`, 8000)
  state.mode = '500'
  state.only = /\/auth\/me/
  await page.type(`document.querySelector('input[autocomplete=username]')`, account.username)
  await page.type(`document.querySelector('input[type=password]')`, account.password)
  await page.click(button('form', '登入'))
  const shown = await page.waitFor(`/請求失敗/.test(document.querySelector('form')?.innerText ?? '')`, 5000)
  check('登入後讀取帳號失敗：登入頁顯示錯誤訊息', shown, JSON.stringify(await textOf(page, 'form')))
  state.mode = 'pass'
  await page.click(button('form', '登入'))
  check('恢復後再按登入：進入系統', await page.waitFor(`location.pathname!=='/login'`, 8000))
  await page.close()
  await br.disposeContext(contextId)
}

/** 匯入後重新讀帳號資料（refresh）失敗時，已登入的人不可被踢回登入頁。 */
async function keepLoadedUser(br, check) {
  const { page, contextId } = await session(br, acct('WJ2', 'admin'), 'WJ2-keep')
  const state = await intercept(page)
  await visit(page, '/quality')
  await page.click(button('header', '匯入資料'))
  const file = `document.querySelector('input[type=file][accept=".xlsx,.xlsm"]')`
  await page.waitFor(`!!${file}`, 5000)
  state.mode = '500'
  state.only = /\/auth\/me/
  await page.setFiles(file, [workbookPath('WJ2')])
  const imported = await page.waitFor(`document.body.innerText.includes('匯入成功')`, 40000)
  await page.click(button('body', '完成'))
  await sleep(1500)
  const path = await page.eval('location.pathname')
  check(
    '匯入後重新讀帳號回 500：仍在總覽、沒有被登出',
    imported && path === '/quality' && !(await page.eval(`!!document.querySelector('input[type=password]')`)),
    `匯入=${imported} 路徑=${path}`,
  )
  await page.close()
  await br.disposeContext(contextId)
}

/** 只讓一支 API 回 500：進頁面 → 檢查該區塊 → 放行後按重試。 */
async function failOne(page, state, pattern, route) {
  state.mode = '500'
  state.only = pattern
  await visit(page, route)
  await sleep(1200)
}

async function retryIn(page, state, scope, expr) {
  state.mode = 'pass'
  await page.click(button(scope, '重試'))
  return page.waitFor(expr, 10000)
}

async function partialFailures(br, check) {
  const OVERVIEW = /\/api\/v1\/overview(\?|$)/
  for (const kind of ['u0', 'admin']) {
    const { page, contextId } = await session(br, acct('WJ1', kind), `overview-${kind}`)
    const state = await intercept(page)
    await failOne(page, state, OVERVIEW, '/quality')
    const text = await mainText(page)
    const importButton = await page.eval(`!!(${button('main', '匯入資料')})`)
    check(
      `有資料的廠 ${kind} 總覽讀取失敗：顯示錯誤與重試，不叫人匯入`,
      HINT.test(text) && !/匯入|尚無資料/.test(text) && !importButton && (await page.eval(hasRetry('body'))),
      `主內容=${JSON.stringify(text)}`,
    )
    if (kind === 'u0') await shots(page, check, 'overview-error')
    const ok = await retryIn(page, state, 'body', `/WJ1站/.test(document.body.innerText)`)
    check(`${kind} 總覽按重試：恢復`, ok)
    await page.close()
    await br.disposeContext(contextId)
  }

  const { page, contextId } = await session(br, acct('WJ1', 'u0'), 'partial')
  const state = await intercept(page)
  const LEVELS = 'section[aria-label="站別 Level 分佈"]'
  const MAP = 'section[aria-label="站別風險地圖"]'
  const loaded = (sel) => `!!document.querySelector(${q(sel)})`

  await failOne(page, state, /\/station-levels\/kpov/, '/quality')
  let levels = await textOf(page, LEVELS)
  let map = await textOf(page, MAP)
  check(
    '站別 Level 讀取失敗：顯示錯誤與重試，不是「尚無 KPOV 資料」或 0 項',
    HINT.test(levels) && !/尚無|共 0/.test(levels) && !/載入中|尚無/.test(map) && (await page.eval(hasRetry(LEVELS))),
    `分佈=${JSON.stringify(levels.slice(0, 120))} 地圖=${JSON.stringify(map.slice(0, 80))}`,
  )
  await shots(page, check, 'station-levels-error', LEVELS)
  check(
    '站別 Level 按重試：恢復',
    await retryIn(page, state, LEVELS, loaded(`${LEVELS} .recharts-bar-rectangle`)),
  )

  await failOne(page, state, /\/station-risk/, '/quality')
  map = await textOf(page, MAP)
  check(
    '站別風險讀取失敗：顯示錯誤與重試，站卡不可寫「無預警」',
    HINT.test(map) && !/無預警|載入中/.test(map) && /WJ1站/.test(map) && (await page.eval(hasRetry(MAP))),
    JSON.stringify(map.slice(0, 160)),
  )
  await shots(page, check, 'station-risk-error', MAP)
  check('站別風險按重試：恢復', await retryIn(page, state, MAP, `/站有預警/.test(document.body.innerText)`))

  await failOne(page, state, /\/overview\/broadcast/, '/quality')
  let text = await mainText(page)
  check(
    '廣播讀取失敗（其他區塊正常）：顯示錯誤與重試',
    /廣播：/.test(text) && /WJ1站/.test(text) && (await page.eval(hasRetry('main'))),
    JSON.stringify(text.slice(0, 120)),
  )
  check('廣播按重試：恢復', await retryIn(page, state, 'main', loaded('section[aria-label="廣播"]')))

  // Level 明細與等級歷程
  const quadrant = `[...document.querySelectorAll('g[role=button]')].find(g=>!/，0 項/.test(g.getAttribute('aria-label')))`
  state.mode = '500'
  state.only = /\/api\/v1\/kpov\?/
  await page.click(quadrant)
  await sleep(1200)
  const PANEL = 'aside.max-w-2xl'
  text = await textOf(page, PANEL)
  check(
    'Level 明細讀取失敗：顯示錯誤與重試，不是空清單',
    HINT.test(text) && !/共 0|沒有|尚無/.test(text) && (await page.eval(hasRetry(PANEL))),
    JSON.stringify(text.slice(0, 160)),
  )
  check('Level 明細按重試：恢復', await retryIn(page, state, PANEL, loaded(`${PANEL} tbody tr`)))
  state.mode = '500'
  state.only = /\/history(\?|$)/
  await page.click(`document.querySelector('${PANEL} tbody tr')`)
  const told = await page.waitFor(`[...document.querySelectorAll('[role=alert]')].some(a=>/重試/.test(a.innerText))`, 5000)
  check('點 KPOV 看歷程失敗：有錯誤提示與重試（不是沒反應）', told)
  check('歷程按重試：打開歷程', await retryIn(page, state, '[role=alert]', loaded('aside.max-w-xl')))

  // 紀錄抽屜的等級歷程分頁
  await failOne(page, state, /\/history(\?|$)/, '/process')
  await page.click(`document.querySelector('main tbody tr')`)
  await sleep(800)
  await page.click(`[...document.querySelectorAll('[role=tab]')].find(t=>t.innerText.trim()==='等級歷程')`)
  await sleep(500)
  const failedTab = await page.eval(`[...document.querySelectorAll('[role=alert]')].map(a=>a.innerText).join()`)
  check('紀錄抽屜歷程讀取失敗：顯示錯誤與重試，不是一直載入中', /重試/.test(failedTab), JSON.stringify(failedTab))
  state.mode = 'pass'
  await page.click(`[...document.querySelectorAll('[role=alert] button')].pop()`)
  check(
    '抽屜歷程按重試：恢復',
    await page.waitFor(`!document.querySelector('[role=alert]')`, 8000),
  )
  await page.close()
  await br.disposeContext(contextId)
}

async function dashboardFailures(br, check) {
  const { page, contextId } = await session(br, SUPER, 'super-500')
  const state = await intercept(page)
  const DASH = '/level3/dashboard'

  await failOne(page, state, /check-inspections\/trend/, DASH)
  let text = await mainText(page)
  check(
    '點檢趨勢讀取失敗：顯示錯誤與重試，不出現 0 次／0.0%',
    HINT.test(text) && !/異常 0 次|漏點檢 0 次|(?<![\d.])0\.0%|期間內沒有/.test(text.split('站別良率總覽')[0]) && (await page.eval(hasRetry('main'))),
    JSON.stringify(text.slice(0, 200)),
  )
  await shots(page, check, 'trend-error')
  check('點檢趨勢按重試：恢復', await retryIn(page, state, 'main', `/高風險點檢異常趨勢/.test(document.querySelector('main').innerText)`))

  await failOne(page, state, /check-inspections\/stats/, DASH)
  text = await mainText(page)
  check(
    '點檢良率讀取失敗：顯示錯誤與重試，不是「尚無點檢紀錄」',
    HINT.test(text) && !/尚無點檢紀錄|沒有符合/.test(text) && (await page.eval(hasRetry('main'))),
    JSON.stringify(text.slice(0, 200)),
  )
  await shots(page, check, 'dashboard-error')
  check(
    '點檢看板按重試：恢復',
    await retryIn(page, state, 'main', `/站別良率總覽/.test(document.querySelector('main').innerText)`),
  )

  await failOne(page, state, /count-import/, DASH)
  await page.click(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='匯入歷史點檢數量')`)
  await sleep(1000)
  const DIALOG = '[role=dialog]'
  text = await textOf(page, DIALOG)
  check(
    '匯入數量摘要讀取失敗：顯示錯誤與重試，不是「0 次」「尚未匯入」',
    HINT.test(text) && !/0 次|尚未匯入/.test(text) && (await page.eval(hasRetry(DIALOG))),
    JSON.stringify(text),
  )
  await shots(page, check, 'count-import-error')
  check('匯入數量摘要按重試：恢復', await retryIn(page, state, DIALOG, `/尚未匯入/.test(document.body.innerText)`))

  // 測試環境沒啟用 AI 助理：回假的啟用狀態，只讓紀錄清單失敗
  state.fake = [[/\/agent\/status/, AGENT_ON], [/\/agent\/runs/, '[]']]
  await failOne(page, state, /\/agent\/runs/, '/agent')
  text = await mainText(page)
  check(
    'AI 助理紀錄讀取失敗：顯示錯誤與重試，不是「還沒有執行紀錄」',
    HINT.test(text) && !/還沒有執行紀錄/.test(text) && (await page.eval(hasRetry('main'))),
    JSON.stringify(text.slice(0, 200)),
  )
  check('AI 助理紀錄按重試：恢復', await retryIn(page, state, 'main', `/還沒有執行紀錄/.test(document.body.innerText)`))
  await page.close()
  await br.disposeContext(contextId)
}
