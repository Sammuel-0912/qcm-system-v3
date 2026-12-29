// 測試 8：Excel 的 20:00 是廠區時間；清單、明細、時間軸與日期篩選都要是同一天（WJ7 的修護報表全是 20:00）。
import { session, visit, apiGet } from '../lib/helpers.mjs'
import { acct } from '../lib/env.mjs'
import { q } from '../lib/intercept.mjs'
import { sleep } from '../lib/cdp.mjs'

export async function run({ br, check }) {
  const { page, contextId, cookie } = await session(br, acct('WJ7', 'u0'), 'excel-time')
  const list = await apiGet(cookie, '/api/v1/repairs?pageSize=50&page=1', 'WJ7-SIM-L1')
  // 找一筆有出現在時間軸上的維修
  let found = null
  for (const r of list.body.items ?? []) {
    if (!r.kpovNo || !r.equipmentCode) continue
    const h = await apiGet(
      cookie,
      `/api/v1/kpov/${encodeURIComponent(r.kpovNo)}/${encodeURIComponent(r.equipmentCode)}/history`,
      'WJ7-SIM-L1',
    )
    if (h.body.events?.some((e) => e.repairSerial === r.serialNo)) {
      found = r
      break
    }
  }
  check('時間：找得到出現在時間軸上的 Excel 維修', found, `${list.status}`)
  if (found) {
    // 瀏覽器與後端同一台機器，時區為 UTC+8：UTC 12:00 就是廠區 20:00
    const day = found.testedAt.slice(0, 10)
    check('時間：API 回傳 20:00（廠區）＝12:00 UTC', /T12:00:00\+00:00$/.test(found.testedAt), found.testedAt)
    const api = await apiGet(
      cookie,
      `/api/v1/repairs?pageSize=50&page=1&occurredFrom=${day}&occurredTo=${day}`,
      'WJ7-SIM-L1',
    )
    check('時間：用那一天篩選找得到', api.body.items?.some((r) => r.id === found.id), `${api.status} ${day}`)
    await visit(page, '/process')
    const row = `[...document.querySelectorAll('main tbody tr')].find(t=>t.innerText.includes(${q(found.serialNo)}))`
    await page.waitFor(row, 8000)
    const listText = await page.eval(`(${row})?.innerText ?? ''`)
    check('時間：清單顯示同一天 20:00', listText.includes(`${day} 20:00`), listText)
    await page.click(`(${row}).querySelector('td')`)
    await page.click(`(${row}).querySelector('button') ?? (${row})`)
    const dialog = `document.querySelector('[role=dialog]')`
    await page.waitFor(dialog, 8000)
    await sleep(800)
    const detail = await page.eval(`${dialog}?.innerText ?? ''`)
    check('時間：明細顯示同一天 20:00', detail.includes(`${day} 20:00:00`), detail.slice(0, 400))
    await page.click(`[...${dialog}.querySelectorAll('button')].find(b=>/歷程|時間軸/.test(b.innerText))`)
    await page.waitFor(`${dialog}.innerText.includes(${q(found.serialNo)})`, 8000)
    await sleep(500)
    const shown = await page.eval(
      `(()=>{const li=[...${dialog}.querySelectorAll('li')].find(l=>l.innerText.includes(${q(found.serialNo)}));` +
        `return li?.innerText ?? ${dialog}.innerText})()`,
    )
    check('時間：時間軸顯示同一天', shown.includes(day), shown.slice(0, 400))
  }
  await page.close()
  await br.disposeContext(contextId)
}
