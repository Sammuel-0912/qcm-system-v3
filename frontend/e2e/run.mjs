#!/usr/bin/env node
// 瀏覽器 E2E 測試入口：node frontend/e2e/run.mjs
// 流程：建置前端（輸出到暫存目錄）→ 產生假資料 → 啟動後端（127.0.0.1:8013）→ 建帳號與匯入 WJ1～WJ7
//      → 啟動 Chrome（除錯埠 9333，獨立 user-data-dir）→ 跑測試 → 不論成敗都關掉 Chrome 與後端。
// 只用 Node 內建的 fetch／WebSocket 與已安裝的 Chrome，不下載、不安裝任何套件。
import * as E from './lib/env.mjs'
import { Browser, sleep } from './lib/cdp.mjs'
import * as t1 from './tests/01-login.mjs'
import * as t2 from './tests/02-empty-plant.mjs'
import * as t3 from './tests/03-role-sweep.mjs'
import * as t4 from './tests/04-isolation.mjs'
import * as t5 from './tests/05-flows.mjs'
import * as t6 from './tests/06-offline.mjs'
import * as t7 from './tests/07-load-errors.mjs'
import * as t8 from './tests/08-excel-time.mjs'

const started = Date.now()
const results = []

/** 印出 PASS／FAIL；FAIL 附上細節（壓成一行）。 */
function check(name, ok, detail = '') {
  const pass = !!ok
  results.push({ name, pass })
  const line = pass ? `PASS ${name}` : `FAIL ${name}${detail ? ' - ' + String(detail).replace(/\s+/g, ' ').slice(0, 700) : ''}`
  console.log(line)
}

/** 一個測試模組壞掉（例外）也只算一項 FAIL，不影響其他模組。 */
async function runModule(label, mod, ctx) {
  console.log(`\n== ${label}`)
  try {
    await mod.run(ctx)
  } catch (e) {
    check(`${label} 執行錯誤`, false, e.stack || e.message)
  }
}

let backend = null
let chrome = null
let br = null
let fatal = null

try {
  console.log('== 準備假資料（WJ1～WJ8 的 Excel，合成資料）')
  E.prepareFiles()
  if (E.REMOTE) {
    console.log(`== 測試已部署的環境 ${E.BASE}`)
  } else {
    console.log('== 建置前端（輸出到暫存目錄，不動 frontend/dist）')
    E.build()
    console.log(`== 啟動後端 ${E.BASE}`)
    backend = await E.startBackend()
  }
  console.log('== 建帳號、匯入 WJ1～WJ7（WJ8 刻意留空）')
  await E.seed()
  console.log(`== 啟動 Chrome（除錯埠 ${E.CHROME_PORT}）`)
  chrome = await E.startChrome()
  br = await Browser.connect(E.CHROME_PORT)

  const ctx = { br, check }
  // 階段一：彼此獨立（各自的 context），可以同時跑。WJ8 在這階段必須保持沒有資料。
  await Promise.all([
    runModule('1 登入', t1, ctx),
    runModule('2 沒有資料的廠（WJ8）', t2, ctx),
    runModule('3 角色打開每一頁', t3, ctx),
    runModule('4 各廠同時上線的隔離', t4, ctx),
  ])
  // 階段二：會寫入資料（WJ8 匯入、建立維修紀錄），等階段一結束後才跑。
  await Promise.all([runModule('5 真實操作流程', t5, ctx), runModule('6 API 500／離線', t6, ctx)])
  // 階段三：唯讀，看的是清單與篩選，等寫入做完才跑
  await runModule('7 載入失敗與重試', t7, ctx)
  await runModule('8 Excel 時間', t8, ctx)
} catch (e) {
  fatal = e
  check('環境：建置、啟動、造資料', false, e.message)
} finally {
  try {
    br?.close()
  } catch {
    /* ignore */
  }
  await sleep(300)
  E.killTree(chrome)
  E.killTree(backend)
}

const pass = results.filter((r) => r.pass).length
const fail = results.length - pass
const secs = ((Date.now() - started) / 1000).toFixed(0)
console.log(`\n== 摘要：PASS ${pass}  FAIL ${fail}  共 ${results.length} 項，耗時 ${secs} 秒`)
if (fatal) console.log('環境錯誤，後續未執行：' + fatal.message.split('\n')[0])
if (fail) console.log('FAIL 項目：\n' + results.filter((r) => !r.pass).map((r) => '  - ' + r.name).join('\n'))
process.exitCode = fail || fatal ? 1 : 0
