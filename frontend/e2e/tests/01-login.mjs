// 測試 1：登入、錯誤密碼、登出、cookie 被刪後導回登入頁。
import { BASE, SUPER } from '../lib/env.mjs'
import { ROOT_READY, visit, issues } from '../lib/helpers.mjs'

export async function run({ br, check }) {
  const ctxId = await br.newContext()
  const p = await br.newPage(ctxId, 'login')
  await p.setViewport(1440, 900)
  const path = () => p.eval('location.pathname')
  const inputs = `document.querySelectorAll('input')`
  const submit = `document.querySelector('button[type=submit]')`

  await p.nav(BASE + '/login', 800)
  await p.waitFor(`!!document.querySelector('input[type=password]')`)
  const loginPageOk = await p.eval(ROOT_READY)
  check('登入頁：畫面有內容', loginPageOk, '登入頁是空白的')

  // 1. 錯誤密碼 → 顯示錯誤、留在登入頁
  await p.type(`${inputs}[0]`, SUPER.username)
  await p.type(`${inputs}[1]`, 'wrong-pass-999')
  await p.click(submit)
  const shown = await p.waitFor(`document.body.innerText.includes('帳號或密碼錯誤')`, 6000)
  const stillLogin = (await path()) === '/login'
  check('登入：錯誤密碼顯示「帳號或密碼錯誤」並留在登入頁', shown && stillLogin, `提示出現=${shown} 路徑=${await path()}`)

  // 2. 正確密碼 → 進入系統
  await p.setValue(`${inputs}[1]`, SUPER.password)
  await p.click(submit)
  const entered = await p.waitFor(`location.pathname!=='/login'`, 10000)
  check('登入：正確密碼進入系統', entered, `路徑仍為 ${await path()}`)
  await p.waitFor(ROOT_READY, 8000)
  check('登入：登入後頁面有內容、沒有例外', (await p.eval(ROOT_READY)) && issues(p).length === 0, issues(p).join(' | '))

  // 3. 登出 → 回到登入頁
  // 右上角使用者選單：按鈕文字是顯示名稱（不是帳號），結尾是「▾」
  const menuOpened = await p.click(
    `[...document.querySelectorAll('button')].find(b=>b.innerText.trim().endsWith('▾'))`,
  )
  const logoutBtn = `[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='登出')`
  const hasLogout = await p.waitFor(`!!${logoutBtn}`, 4000)
  if (menuOpened && hasLogout) await p.click(logoutBtn)
  const backToLogin = await p.waitFor(`location.pathname==='/login'`, 6000)
  check('登出：按登出後回到登入頁', menuOpened && hasLogout && backToLogin, `選單=${menuOpened} 登出鈕=${hasLogout} 路徑=${await path()}`)

  // 4. 登出後直接打開受保護頁面 → 導回登入頁
  await p.nav(BASE + '/quality', 800)
  const guarded = await p.waitFor(`location.pathname==='/login'`, 6000)
  check('登出後開受保護頁面：導回登入頁', guarded, `路徑=${await path()}`)

  // 5. 登入後 cookie 被刪，重新整理（導頁）→ 導回登入頁
  await p.setValue(`${inputs}[0]`, SUPER.username)
  await p.setValue(`${inputs}[1]`, SUPER.password)
  await p.click(submit)
  await p.waitFor(`location.pathname!=='/login'`, 10000)
  await visit(p, '/quality')
  await p.c('Network.deleteCookies', { name: 'qcm_session', url: BASE })
  await p.nav(BASE + '/quality', 800)
  const afterDelete = await p.waitFor(`location.pathname==='/login'`, 8000)
  check('cookie 被刪後重新導頁：回到登入頁', afterDelete, `路徑=${await p.eval('location.pathname')}`)

  await p.close()
  await br.disposeContext(ctxId)
}
