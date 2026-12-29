// 測試 3：每個角色（最高權限、廠管理者、一般使用者、管理層）打開每一條路由。
// 1440x900 全部路由；375x812 手機寬度只跑主要頁面。每頁檢查：未捕捉例外、console.error、5xx、
// #root 有內容、document.scrollingElement 沒有橫向捲動。四個角色各自一個 context，平行執行。
import { session, routes, visit, issues, ROOT_READY, OVERFLOW_OK } from '../lib/helpers.mjs'
import { SUPER, MANAGER, acct } from '../lib/env.mjs'

const MOBILE = ['/home', '/quality', '/process', '/complaints', '/level3', '/ar/photo']
const ROLES = [
  ['超級管理者', SUPER],
  ['廠管理者', acct('WJ1', 'admin')],
  ['一般使用者', acct('WJ1', 'u0')],
  ['管理層', MANAGER],
]

async function sweepRole(br, check, label, account) {
  const { page, contextId } = await session(br, account, label)
  const all = routes()
  for (const route of all) {
    await visit(page, route, { width: 1440, height: 900 })
    const root = await page.eval(ROOT_READY)
    const over = await page.eval(OVERFLOW_OK)
    const bad = issues(page)
    check(
      `角色[${label}] 1440 ${route}`,
      bad.length === 0 && root && over,
      `${bad.join(' | ')}${root ? '' : ' 頁面空白'}${over ? '' : ' 有橫向捲動'}`,
    )
  }
  for (const route of MOBILE) {
    await visit(page, route, { width: 375, height: 812, mobile: true })
    const root = await page.eval(ROOT_READY)
    const over = await page.eval(OVERFLOW_OK)
    const bad = issues(page)
    check(
      `角色[${label}] 375 ${route}`,
      bad.length === 0 && root && over,
      `${bad.join(' | ')}${root ? '' : ' 頁面空白'}${over ? '' : ' 有橫向捲動'}`,
    )
  }
  await page.close()
  await br.disposeContext(contextId)
}

export async function run({ br, check }) {
  await Promise.all(ROLES.map(([label, account]) => sweepRole(br, check, label, account)))
}
