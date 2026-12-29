// 測試 7：清單頁與管理頁的載入失敗。
//   A. 換篩選後載入失敗：舊條件的資料要藏起來，顯示錯誤與「重試」，重試後篩選仍在。
//   B. 舊條件的回應比新條件晚到：不可蓋掉新的。
//   C. 使用者管理與其他會顯示載入錯誤的頁面／區塊：有「重試」，按了只重新讀資料。
import { session, visit, apiGet } from '../lib/helpers.mjs'
import { intercept, shots, q, button, textOf, hasRetry } from '../lib/intercept.mjs'
import { acct, SUPER } from '../lib/env.mjs'
import { sleep } from '../lib/cdp.mjs'

const has = (expr) => `!!document.querySelector(${q(expr)})`
const mainHas = (re) => `${re}.test(document.querySelector('main')?.innerText ?? '')`
/** 畫面上看得到的表格列（藏起來的不算） */
const ROWS = `[...document.querySelectorAll('main tbody tr')].filter(r=>r.offsetParent).map(r=>r.innerText).join('|')`
/** 有某個選項的下拉選單 */
const selectWith = (value) =>
  `[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value===${q(value)}))`

export async function run({ br, check }) {
  const writes = []
  const open = async (account, name) => {
    const { page, contextId, cookie } = await session(br, account, name)
    const state = await intercept(page)
    const done = async () => {
      writes.push(...state.writes)
      await page.close()
      await br.disposeContext(contextId)
    }
    return { page, state, cookie, done }
  }
  await recordPages(open, check)
  await equipPages(open, check)
  await dashboardOrder(open, check)
  await usersPage(open, check)
  await retryPages(open, check)
  await photoStations(open, check)
  await formsKeepInput(open, check)
  check('按「重試」不會重送任何儲存／送出請求', writes.length === 0, writes.join(' | '))
}

/** 進頁面後讓符合 pattern 的 API 回 500。 */
async function failOn(page, state, pattern, route) {
  state.mode = '500'
  state.only = pattern
  await visit(page, route)
  await sleep(900)
}

async function retry(page, state, scope, expr) {
  state.mode = 'pass'
  state.only = null
  // 先捲到按鈕並等版面定住再量座標，否則上方區塊晚到時會點空
  await page.eval(`(${button(scope, '重試')})?.scrollIntoView({ block: 'center', behavior: 'instant' })`)
  await sleep(400)
  await page.click(button(scope, '重試'))
  return page.waitFor(expr, 8000)
}

async function recordPages(open, check) {
  for (const [route, api, label, marker] of [
    ['/process', 'repairs', '製程', 'WJ1'],
    ['/complaints', 'complaints', '客訴', 'FAKE-ROW'],
  ]) {
    const { page, state, cookie, done } = await open(acct('WJ1', 'u0'), `rec-${api}`)
    const PATTERN = new RegExp(`/api/v1/${api}\\?`)
    const real = (await apiGet(cookie, `/api/v1/${api}?page=1`, 'WJ1-SIM-L1')).body
    // 測試資料沒有客訴，清單用假的一筆
    if (api === 'complaints') {
      const item = { id: 1, seq: 1, serialNo: marker, station: 'S', due: null }
      Object.assign(real, { items: [item], total: 1 })
      state.fake = [[PATTERN, JSON.stringify(real)]]
    }
    await visit(page, route)
    await page.waitFor(`(${ROWS}).includes(${q(marker)})`, 8000)
    const before = await page.eval(ROWS)

    state.mode = '500'
    state.only = PATTERN
    await page.setValue(selectWith('overdue_open'), 'planned')
    await sleep(900)
    const rows = await page.eval(ROWS)
    const text = await textOf(page, 'main')
    const link = await page.eval(`!!document.querySelector('a[href*="/export"]')`)
    check(
      `${label}清單換篩選後讀取失敗：舊資料列、圓餅、下載連結都不顯示`,
      before.includes(marker) && rows === '' && !/完成率|結案率|第 1|共 \d+ 筆/.test(text) && !link,
      `列=${JSON.stringify(rows.slice(0, 80))} 連結=${link} 主內容=${JSON.stringify(text.slice(0, 120))}`,
    )
    check(`${label}清單失敗時有錯誤與重試`, /請求失敗/.test(text) && (await page.eval(hasRetry('main'))))
    if (api === 'repairs') await shots(page, check, 'process-filter-error')
    const back = await retry(page, state, 'main', `!${mainHas('/請求失敗/')} && ${has('main tbody tr')}`)
    const kept = await page.eval(`${selectWith('overdue_open')}.value`)
    check(`${label}清單按重試：恢復且篩選保留`, back && kept === 'planned', `篩選=${kept}`)

    // B：舊條件慢回應
    for (const item of real.items) Object.assign(item, { serialNo: 'STALE-ROW', defectDesc: 'STALE-ROW', item: 'STALE-ROW' })
    await visit(page, route)
    state.delay = { pattern: /due=planned/, ms: 2500, body: JSON.stringify(real) }
    await page.setValue(selectWith('overdue_open'), 'planned')
    await sleep(300)
    await page.setValue(selectWith('overdue_open'), 'overdue_open')
    await sleep(3500)
    const after = await page.eval(ROWS)
    check(`${label}清單：舊篩選的慢回應不蓋掉新結果`, real.items.length > 0 && !after.includes('STALE-ROW'), after.slice(0, 120))
    state.delay = null
    await done()
  }
}

/** 設備庫在測試環境沒有資料，用假回應；列的內容帶著查詢的值。 */
function equipBody(kind, url) {
  const u = new URL(url)
  const picked = u.searchParams.get(kind === 'kpiv' ? 'productFactory' : 'line') ?? 'ALL'
  const options = ['F1', 'F2', 'F3'].map((v) => ({ value: v, label: v, count: 1 }))
  const base = { plant: 'WJ1', canImport: false, history: [], version: null }
  if (kind === 'kpiv') {
    const row = {
      rowNo: 1, productFactory: picked, line: 'L1', spu: 'S', station: `ROW-${picked}`, deviceName: 'D', deviceNo: 'N1',
      param: 'P', grade: 1, gradeText: null, deviceGrade: 1, remark: null,
    }
    return JSON.stringify({
      ...base,
      options: { productFactories: options, spus: options, lines: options },
      stats: { devices: 7, params: 7, grades: { 1: 7 }, ungraded: 0 },
      rows: [row],
    })
  }
  const row = {
    rowNo: 1, line: picked, deviceNo: 'N1', model: 'M', modelDesc: null, processUnit: `ROW-${picked}`, category: null,
    kpov: 'K', kpovNo: 'K1', smallY: 1, smallYRaw: null, bigY: 1, bigYRaw: null, ccScReason: null,
    computedLevel: 0, filledLevel: null, filledLevelValue: null, result: 'match',
  }
  return JSON.stringify({
    ...base,
    options: { lines: options, units: options, devices: options },
    stats: { rows: 7, devices: 7, levels: { 0: 7 }, results: { match: 7, mismatch: 0, unrated: 0, unfilled: 0, unreadable: 0 } },
    rows: [row],
  })
}

async function equipPages(open, check) {
  for (const [kind, route, param, count] of [
    ['kpiv', '/equip-levels/params', 'productFactory', /7 台|項參數/],
    ['qc', '/equip-levels/qc', 'line', /7 台|不一致排最前面/],
  ]) {
    const { page, state, done } = await open(SUPER, `equip-${kind}`)
    const PATTERN = new RegExp(`/equip-levels/${kind}`)
    state.fake = [[PATTERN, (url) => equipBody(kind, url)]]
    await visit(page, route)
    const select = selectWith('F1')
    const loaded = await page.waitFor(`(${ROWS}).includes('ROW-ALL')`, 8000)

    state.mode = '500'
    state.only = PATTERN
    await page.setValue(select, 'F1')
    await sleep(900)
    const rows = await page.eval(ROWS)
    const text = await textOf(page, 'main')
    check(
      `設備 ${kind} 換篩選後讀取失敗：舊列與台數不顯示，有錯誤與重試`,
      loaded && !rows.includes('ROW-') && !count.test(text) && /請求失敗/.test(text) && (await page.eval(hasRetry('main'))),
      `列=${JSON.stringify(rows.slice(0, 80))} 主內容=${JSON.stringify(text.slice(0, 200))}`,
    )
    if (kind === 'kpiv') await shots(page, check, 'equip-filter-error')
    const back = await retry(page, state, 'main', `(${ROWS}).includes('ROW-F1')`)
    const kept = await page.eval(`${select}.value`)
    check(`設備 ${kind} 按重試：恢復且篩選保留`, back && kept === 'F1', `篩選=${kept}`)

    state.delay = { pattern: new RegExp(`${param}=F2`), ms: 2500, body: equipBody(kind, `http://x/?${param}=F2`) }
    await page.setValue(select, 'F2')
    await sleep(300)
    await page.setValue(select, 'F3')
    await sleep(3500)
    const after = await page.eval(ROWS)
    check(`設備 ${kind}：舊篩選的慢回應不蓋掉新結果`, after.includes('ROW-F3') && !after.includes('ROW-F2'), after.slice(0, 120))
    await done()
  }
}

/** 點檢看板原本也沒擋晚到的回應。 */
async function dashboardOrder(open, check) {
  const { page, state, cookie, done } = await open(SUPER, 'dash-order')
  await visit(page, '/level3/dashboard')
  const dataset = await page.eval(`document.querySelector('header select')?.value ?? 'WJ1-SIM-L1'`)
  const real = (await apiGet(cookie, '/api/v1/check-inspections', dataset)).body
  const row = {
    id: 999999, station: 'STALE-ROW', equipmentCode: 'E', checkContent: 'c', status: 'ok',
    inspectedAt: new Date().toISOString(), photoUrl: '/none', note: null,
  }
  state.delay = { pattern: /check-inspections\?.*status=ok/, ms: 2500, body: JSON.stringify({ ...real, items: [row] }) }
  const select = selectWith('warn')
  await page.setValue(select, 'ok')
  await sleep(300)
  await page.setValue(select, 'warn')
  await sleep(3500)
  const rows = await page.eval(ROWS)
  check('點檢看板：舊篩選的慢回應不蓋掉新結果', !rows.includes('STALE-ROW'), rows.slice(0, 120))
  await done()
}

async function usersPage(open, check) {
  const { page, state, done } = await open(SUPER, 'users')
  await failOn(page, state, /\/api\/v1\/users/, '/admin/users')
  const text = await textOf(page, 'main')
  check(
    '使用者管理讀取失敗：顯示錯誤與重試，不是一直載入中',
    /請求失敗/.test(text) && !/載入中/.test(text) && (await page.eval(hasRetry('main'))),
    JSON.stringify(text.slice(0, 160)),
  )
  await shots(page, check, 'users-error')
  check('使用者管理按重試：列出帳號', await retry(page, state, 'main', `(${ROWS}).includes('WJ1-u0')`))
  await done()
}

/** [名稱, 帳號, 路由, 失敗的 API, 恢復後要看到的內容, 失敗時不可出現的字] */
const PAGES = [
  ['匯入歷程', SUPER, '/admin/imports', /import\/history/, mainHas('/SIM/'), /載入中|還沒有匯入/],
  ['產線設定', acct('WJ1', 'admin'), '/admin/settings', /\/api\/v1\/settings/, mainHas('/班別名稱|系統預設/'), /載入中/],
  ['風險權重設定', SUPER, '/admin/risk', /risk\/settings/, mainHas('/滿分/'), /載入中/],
  ['主管成對比較', SUPER, '/admin/risk-compare', /risk\/pair/, mainHas('/先處理$|比完了/m'), /載入中|比完了/],
  ['本週優先處理清單', acct('WJ1', 'u0'), '/risk', /risk\/priority/, mainHas('/門檻/'), /載入中|沒有項目/],
  ['Level 3 管理', acct('WJ1', 'u0'), '/level3', /\/api\/v1\/level3/, mainHas('/已上傳照片|沒有 Level 3/'), /載入中|沒有 Level 3/],
  ['KPOV 總表', SUPER, '/admin/kpov-master', /kpov-master\/versions/, mainHas('/尚未匯入總表|生效中/'), /載入中|尚未匯入總表/],
  ['KPOV 字典', SUPER, '/kpov-dictionary', /kpov-master/, mainHas('/還沒有匯入 KPOV 總表|找不到|共 /'), /找不到/],
  ['拍照點檢', acct('WJ1', 'u0'), '/ar/photo', /check-items/, mainHas('/請選擇站別/') + ` && !${mainHas('/請求失敗/')}`, /沒有高風險點檢項目/],
  ['管理層看板', SUPER, '/quality', /overview\/plants/, has('[data-kpi]'), /載入中/],
  ['點檢監控', acct('WJ1', 'u0'), '/quality', /check-monitor/, mainHas('/平均完成|沒有 Level 3 點檢項目/'), /稍後會自動重試/],
  ['AI 助理狀態', SUPER, '/agent', /agent\/status/, mainHas('/未啟用|每週|本週/'), /載入中|還沒有執行紀錄/],
]

async function retryPages(open, check) {
  for (const [name, account, route, pattern, loaded, wrong] of PAGES) {
    const { page, state, done } = await open(account, `retry-${route}`)
    await failOn(page, state, pattern, route)
    const text = await textOf(page, 'main')
    check(
      `${name}讀取失敗：有錯誤與重試`,
      /請求失敗|載入失敗/.test(text) && !wrong.test(text) && (await page.eval(hasRetry('main'))),
      JSON.stringify(text.slice(0, 200)),
    )
    if (name === '管理層看板') await shots(page, check, 'plant-board-error')
    if (name === '點檢監控') await shots(page, check, 'check-monitor-error', 'section[aria-label="Level 3 項目點檢監控"]')
    check(`${name}按重試：恢復`, await retry(page, state, 'main', loaded))
    await done()
  }

  // 匯入歷程的線別篩選、KPOV 字典打到一半的關鍵字，重試後都還在
  const { page, state, done } = await open(SUPER, 'keep-filter')
  // 測試環境沒有匯入 KPOV 總表，給假的版本資訊讓搜尋欄出現
  state.fake = [[/\/api\/v1\/kpov-master$/, JSON.stringify({ version: { label: 'v1' }, processCategories: [] })]]
  await failOn(page, state, /kpov-master\/search/, '/kpov-dictionary?q=K00001')
  const typed = await page.eval(`!!document.getElementById('kpov-q')`)
  if (typed) await page.setValue(`document.getElementById('kpov-q')`, '還沒送出的字')
  await retry(page, state, 'main', `!${mainHas('/請求失敗/')}`)
  const value = await page.eval(`document.getElementById('kpov-q')?.value ?? null`)
  const url = await page.eval('location.search')
  check(
    'KPOV 字典重試後搜尋條件與打到一半的字保留',
    typed && url.includes('K00001') && value === '還沒送出的字',
    `欄位=${value} 網址=${url}`,
  )
  await done()
}

async function photoStations(open, check) {
  const { page, state, cookie, done } = await open(acct('WJ1', 'u0'), 'stations')
  const { stations } = (await apiGet(cookie, '/api/v1/check-items', 'WJ1-SIM-L1')).body
  const [first, second] = stations
  await visit(page, `/ar/photo?station=${encodeURIComponent(first)}`)
  const items = `document.querySelectorAll('main ul li').length`
  const loaded = await page.waitFor(`${items} > 0`, 8000)
  state.mode = '500'
  state.only = /check-items/
  await page.setValue(`document.getElementById('station')`, second)
  await sleep(900)
  check(
    '拍照點檢換站後讀取失敗：不顯示前一站的點檢項目',
    loaded && (await page.eval(items)) === 0 && (await page.eval(hasRetry('main'))),
    `項目=${await page.eval(items)}`,
  )
  await shots(page, check, 'photo-station-error')
  const back = await retry(page, state, 'main', `!${mainHas('/請求失敗/')}`)
  const kept = await page.eval(`document.getElementById('station').value`)
  check('拍照點檢按重試：站別保留', back && kept === second, `站=${kept}`)

  // 前一站的回應晚到
  const stale = (await apiGet(cookie, `/api/v1/check-items?station=${encodeURIComponent(second)}`, 'WJ1-SIM-L1')).body
  for (const item of stale.items) item.checkContent = 'STALE-ITEM'
  await visit(page, `/ar/photo?station=${encodeURIComponent(first)}`)
  state.delay = {
    pattern: new RegExp(`station=${encodeURIComponent(second)}(&|$)`),
    ms: 2500,
    body: JSON.stringify(stale),
  }
  await page.setValue(`document.getElementById('station')`, second)
  await sleep(300)
  await page.setValue(`document.getElementById('station')`, first)
  await sleep(3500)
  const list = await textOf(page, 'main ul')
  check('拍照點檢：前一站的慢回應不蓋掉目前的站', stale.items.length > 0 && !!list && !list.includes('STALE-ITEM'), list)
  await done()
}

async function formsKeepInput(open, check) {
  const { page, state, done } = await open(acct('WJ1', 'u0'), 'forms')
  const byText = (text) => `[...document.querySelectorAll('button')].find(b=>b.innerText.includes(${q(text)}))`
  const retryButton = `[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='重試').pop()`
  const alerts = `[...document.querySelectorAll('[role=alert]')].map(a=>a.innerText).join()`
  const press = async () => {
    if (!(await page.eval(`!!(${retryButton})`))) return false
    state.mode = 'pass'
    state.only = null
    await page.click(retryButton)
    return page.waitFor(`!(${retryButton})`, 8000)
  }
  const fail = (pattern) => {
    state.mode = '500'
    state.only = pattern
  }

  // 紀錄明細
  await visit(page, '/process')
  fail(/\/api\/v1\/repairs\/\d+$/)
  await page.click(`document.querySelector('main tbody tr')`)
  await sleep(900)
  check('紀錄明細讀取失敗：有錯誤與重試', /重試/.test(await page.eval(alerts)), await page.eval(alerts))
  await shots(page, check, 'record-detail-error')
  check('紀錄明細按重試：恢復', (await press()) && (await page.waitFor(`!!(${byText('8D')})`, 8000)))

  // 8D 編輯：偵測方式選項失敗，已輸入的內容要保留
  fail(/records\/form-options/)
  await page.click(`[...document.querySelectorAll('button')].find(b=>/^(編輯 8D|＋ 新增 8D)$/.test(b.innerText.trim()))`)
  await sleep(900)
  const area = `[...document.querySelectorAll('textarea')].find(t=>!t.disabled && !t.readOnly)`
  await page.setValue(area, '還沒存的內容')
  const shown = /重試/.test(await page.eval(alerts))
  const recovered = await press()
  const value = await page.eval(`(${area})?.value`)
  check('8D 編輯選項讀取失敗：可重試且已輸入內容保留', shown && recovered && value === '還沒存的內容', `值=${value}`)

  // 新增紀錄表單
  await visit(page, '/process')
  fail(/records\/form-options/)
  await page.click(byText('新增維修紀錄'))
  await sleep(900)
  const told = /重試/.test(await page.eval(alerts))
  const ok = await press()
  check('新增紀錄表單選項讀取失敗：可重試並顯示表單', told && ok && (await page.waitFor(has('#rc-serialNo'), 8000)))
  await done()
}
