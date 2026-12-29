// 測試 4：WJ1～WJ7 的一般使用者在各自的 context 同時上線。每人打開幾個會列出站別的頁面，
// 頁面文字裡不可以出現其他廠的站別前綴（例如 WJ3 的人看到「WJ5站」就是資料外洩）。
// 同時要求至少看得到自己廠的站別，避免因為沒有資料而空轉通過。
import { session, visit, ROOT_READY } from '../lib/helpers.mjs'
import { acct, SEEDED_PLANTS, PLANTS } from '../lib/env.mjs'

const PAGES = ['/home', '/quality', '/process', '/complaints', '/risk', '/level3', '/ar/dashboard', '/ar/photo']

async function oneUser(br, check, plant) {
  const { page, contextId } = await session(br, acct(plant, 'u0'), `${plant}-user`)
  const seen = []
  for (const route of PAGES) {
    await visit(page, route)
    await page.waitFor(ROOT_READY, 6000)
    seen.push(await page.text())
  }
  const all = seen.join('\n')
  const others = PLANTS.filter((p) => p !== plant)
  const leaked = others.filter((p) => all.includes(`${p}站`))
  check(`隔離 ${plant}：頁面看不到其他廠的站別`, leaked.length === 0, `看到 ${leaked.join(',')} 的站別`)
  const own = all.includes(`${plant}站`)
  check(`隔離 ${plant}：看得到自己廠的站別（確認資料有載入）`, own, '所有頁面都沒有自己廠的站別，無法判斷隔離')
  await page.close()
  await br.disposeContext(contextId)
}

export async function run({ br, check }) {
  await Promise.all(SEEDED_PLANTS.map((p) => oneUser(br, check, p)))
}
