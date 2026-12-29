// 測試 5：真實操作流程（用 UI 操作，不直接打 API）：
//   a. 廠管理者（WJ8，沒有資料）用「匯入資料」上傳假 Excel（DOM.setFileInputFiles）
//   b. 一般使用者新增一筆維修紀錄，並用 API 對帳筆數
//   c. 一般使用者在「拍照點檢」上傳一張照片
//   d. 製程清單的分頁（下一頁／上一頁）
//   e. 匯出 Excel 回傳 200
//   f. 雙擊「儲存」只建立一筆（API 對帳）
import { writeFileSync } from 'node:fs'
import { session, visit, apiGet, countRepairSerial, ROOT_READY, issues } from '../lib/helpers.mjs'
import { acct, workbookPath, DATA } from '../lib/env.mjs'
import { sleep } from '../lib/cdp.mjs'

// 1×1 的 PNG（合成資料）
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const PNG_PATH = `${DATA}/e2e-photo.png`

const btnByText = (t) => `[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(t)})`
const btnIncl = (t) => `[...document.querySelectorAll('button')].find(b=>b.innerText.includes(${JSON.stringify(t)}))`

/** 選下拉選單：依顯示文字選 option，再用原生事件通知 React。 */
async function pickSelect(page, selExpr, optionText) {
  return page.eval(
    `(()=>{const el=(${selExpr});if(!el)return false;` +
      `const o=[...el.options].find(x=>x.text.trim()===${JSON.stringify(optionText)});if(!o)return false;` +
      `const d=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value');d.set.call(el,o.value);` +
      `el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`,
  )
}

/** 打開「KPOV × 設備」下拉（按鈕在欄位標籤「KPOV × 設備」底下），用關鍵字篩選後點第一個選項。 */
async function fillRepair(page, serial) {
  await page.click(btnIncl('新增維修紀錄'))
  await page.waitFor(`!!document.getElementById('rc-serialNo')`, 5000)
  await page.type(`document.getElementById('rc-serialNo')`, serial)
  await pickSelect(page, `document.getElementById('rc-station')`, 'WJ1站0')
  const opened = await page.click(
    `(()=>{const bs=[...document.querySelectorAll('button')].filter(b=>b.innerText.includes('請選擇'));` +
      `return bs.find(b=>{let e=b;for(let i=0;i<3&&e;i++,e=e.parentElement){if((e.innerText||'').includes('KPOV × 設備'))return true}return false})})()`,
  )
  const typed = await page.waitFor(`!!document.querySelector('input[aria-label="篩選 KPOV"]')`, 3000)
    && (await page.type(`document.querySelector('input[aria-label="篩選 KPOV"]')`, 'K00108'))
  await sleep(300)
  const picked = await page.click(`document.querySelector('[role=listbox][aria-label="KPOV 清單"] [role=option]')`)
  await sleep(200)
  return { opened, typed, picked }
}

export async function run({ br, check }) {
  writeFileSync(PNG_PATH, PNG)
  // a. WJ8 廠管理者匯入
  const admin = await session(br, acct('WJ8', 'admin'), 'WJ8-admin')
  await visit(admin.page, '/quality')
  const clicked = await admin.page.click(btnByText('匯入資料'))
  const dialogFile = `document.querySelector('input[type=file][accept=".xlsx,.xlsm"]')`
  const inputReady = await admin.page.waitFor(`!!${dialogFile}`, 5000)
  const set = clicked && inputReady && (await admin.page.setFiles(dialogFile, [workbookPath('WJ8')]))
  const done = set && (await admin.page.waitFor(`document.body.innerText.includes('匯入成功')`, 40000))
  const me = await apiGet(admin.cookie, '/api/v1/auth/me')
  check(
    'a. 廠管理者 WJ8 用「匯入資料」上傳 Excel 成功',
    !!done && JSON.stringify(me.body).includes('WJ8-SIM-L1'),
    `點擊=${clicked} 可選檔=${inputReady} 成功訊息=${done} 頁面=${(await admin.page.text()).slice(0, 120)}`,
  )
  await admin.page.close()
  await br.disposeContext(admin.contextId)

  // b. 一般使用者新增維修紀錄（WJ1）
  const u = await session(br, acct('WJ1', 'u0'), 'WJ1-user')
  const up = u.page
  await visit(up, '/process')
  const serial = `E2E-REP-${Date.now()}`
  const f1 = await fillRepair(up, serial)
  await up.click(btnByText('儲存'))
  await sleep(2000)
  const rep = await countRepairSerial(u.cookie, 'WJ1-SIM-L1', serial)
  check('b. 一般使用者新增一筆維修紀錄（API 對帳為 1 筆）', rep.count === 1, `${JSON.stringify(rep)} 表單步驟=${JSON.stringify(f1)} 畫面錯誤=${(await up.text()).match(/請選擇 KPOV|必填|失敗/)?.[0] ?? ''}`)

  // d. 清單分頁
  await visit(up, '/process')
  const firstRow = `(document.querySelector('main table tbody tr')||{}).innerText||''`
  const row0 = await up.eval(firstRow)
  const hasNext = await up.eval(`!!${btnByText('下一頁')} && !${btnByText('下一頁')}.disabled`)
  if (hasNext) {
    await up.click(btnByText('下一頁'))
    const moved = await up.waitFor(`(((document.querySelector('main table tbody tr')||{}).innerText||'')!==${JSON.stringify(row0)})`, 5000)
    await up.click(btnByText('上一頁'))
    const back = await up.waitFor(`(((document.querySelector('main table tbody tr')||{}).innerText||'')===${JSON.stringify(row0)})`, 5000)
    check('d. 製程清單：下一頁換頁、上一頁回到第一頁', moved && back, `換頁=${moved} 回頁=${back}`)
  } else {
    check('d. 製程清單：下一頁換頁、上一頁回到第一頁', false, '找不到可按的「下一頁」')
  }

  // c. 拍照點檢（/ar/photo）
  await visit(up, '/ar/photo')
  await pickSelect(up, `document.querySelector('select[aria-label="station"],select[name="station"],select[id="station"]')`, 'WJ1站0')
  await sleep(800)
  const photoInput = `[...document.querySelectorAll('input[type=file]')].find(i=>!i.disabled)`
  const photoReady = await up.waitFor(`!!${photoInput}`, 5000)
  const photoSet = photoReady && (await up.setFiles(photoInput, [PNG_PATH]))
  const photoOk = photoSet && (await up.waitFor(`/上傳成功|已上傳|完成/.test(document.body.innerText)`, 15000))
  check('c. 一般使用者拍照點檢：上傳一張照片後顯示完成', !!photoOk, `有上傳欄=${photoReady} 送出=${photoSet} 頁面=${(await up.text()).slice(0, 160)}`)

  // e. 匯出 Excel 回傳 200（Level 3 頁）
  await visit(up, '/level3')
  up.clearLog()
  const href = await up.eval(`(([...document.querySelectorAll('a')].find(a=>a.innerText.trim()==='匯出 Excel'))||{}).href||''`)
  const status = href ? await up.eval(`fetch(${JSON.stringify(href)},{credentials:'include'}).then(r=>r.status)`) : null
  await up.click(`[...document.querySelectorAll('a')].find(a=>a.innerText.trim()==='匯出 Excel')`)
  await sleep(1500)
  check('e. 匯出 Excel 回傳 200', status === 200 && issues(up).length === 0, `連結=${href} 狀態=${status} 問題=${issues(up).join(' | ')}`)

  // f. 雙擊儲存只建立一筆
  await visit(up, '/process')
  const serial2 = `E2E-DBL-${Date.now()}`
  const f2 = await fillRepair(up, serial2)
  await up.doubleClick(btnByText('儲存'))
  await sleep(2500)
  const dbl = await countRepairSerial(u.cookie, 'WJ1-SIM-L1', serial2)
  check('f. 雙擊「儲存」只建立一筆維修紀錄', dbl.count === 1, `${JSON.stringify(dbl)} 表單步驟=${JSON.stringify(f2)}`)

  await up.close()
  await br.disposeContext(u.contextId)
}
