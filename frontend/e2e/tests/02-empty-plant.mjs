// 測試 2：WJ8 沒有匯入任何資料，使用者打開 App.tsx 每一條路由：要有明確訊息、不空白、不當機。
import { session, routes, visit, issues, ROOT_READY } from '../lib/helpers.mjs'
import { acct } from '../lib/env.mjs'

const RAW_JUNK = /undefined|NaN|\[object Object\]|\bnull\b/

export async function run({ br, check }) {
  const { page, contextId } = await session(br, acct('WJ8', 'u0'), 'WJ8-user')
  for (const route of routes()) {
    await visit(page, route)
    const text = (await page.text()).trim()
    const bad = issues(page)
    const root = await page.eval(ROOT_READY)
    const junk = text.match(RAW_JUNK)
    check(
      `空廠 WJ8 ${route}：有訊息、無例外、無原始錯誤字樣`,
      root && text.length >= 6 && bad.length === 0 && !junk,
      `路徑=${await page.eval('location.pathname')} 文字=${JSON.stringify(text.slice(0, 80))} 問題=${bad.join(' | ')} 原始字=${junk?.[0] ?? ''}`,
    )
  }
  await page.close()
  await br.disposeContext(contextId)
}
