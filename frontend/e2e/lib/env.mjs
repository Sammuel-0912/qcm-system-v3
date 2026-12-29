// 測試環境的建立與拆除：前端建置、後端啟動、Chrome 啟動、造種子資料，以及一定會執行的清理。
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { sleep } from './cdp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)) // frontend/e2e/lib
export const FRONTEND = path.resolve(here, '../..')
export const BACKEND = path.resolve(FRONTEND, '../backend')
export const TEMP = (
  process.env.E2E_TEMP ||
  'C:/Users/sam60/AppData/Local/Temp/claude/c315b4e9914c1e17/4c9130af-3e95-4601-8a9b-77c4cd59fdb3/scratchpad/e2e-agent'
).replaceAll('\\', '/')
export const DIST = `${TEMP}/dist`
export const SHOTS = `${TEMP}/shots`
export const DATA = `${TEMP}/data`
export const BACKEND_PORT = 8013
export const CHROME_PORT = 9333
/** 設了 E2E_BASE 就測已部署的測試環境：不建置、不啟動後端，帳密由環境變數帶入（見 README）。 */
export const REMOTE = !!process.env.E2E_BASE
export const BASE = (process.env.E2E_BASE || `http://127.0.0.1:${BACKEND_PORT}`).replace(/\/$/, '')
/** 每頁額外等待的毫秒數；測試環境有網路延遲，畫面資料較慢出現。 */
export const EXTRA_WAIT = REMOTE ? 1500 : 0
if (REMOTE) {
  const h = new URL(BASE).hostname
  if (h !== '127.0.0.1' && !/^qcm-v3\.[a-z0-9-]+\.workers\.dev$/.test(h)) throw new Error(`只准測本機或 qcm-v3 測試環境，不接受 ${h}`)
  for (const k of ['E2E_ADMIN_USERNAME', 'E2E_ADMIN_PASSWORD', 'E2E_PASSWORD']) if (!process.env[k]) throw new Error(`缺少環境變數 ${k}`)
}
export const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
export const PLANTS = ['WJ1', 'WJ2', 'WJ3', 'WJ4', 'WJ5', 'WJ6', 'WJ7', 'WJ8']
/** 這些廠匯入假資料；WJ8 刻意不匯入，用來測「沒有資料的廠」。 */
export const SEEDED_PLANTS = ['WJ1', 'WJ2', 'WJ3', 'WJ4', 'WJ5', 'WJ6', 'WJ7']
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const SUPER = REMOTE
  ? { username: process.env.E2E_ADMIN_USERNAME, password: process.env.E2E_ADMIN_PASSWORD }
  : { username: 'e2e-super', password: 'e2e-super-pass-1234' }
export const PASS = REMOTE ? process.env.E2E_PASSWORD : 'e2e-pass-1234' // 測試帳號統一密碼（測試用、只存在本次建立的暫存資料庫）
export const acct = (plant, kind) => ({ username: `${plant}-${kind}`, password: PASS })
export const MANAGER = { username: 'e2e-mgr', password: PASS }

export const log = (...a) => console.log(...a)

function rmrf(p) {
  rmSync(p, { recursive: true, force: true, maxRetries: 3 })
}

export function killTree(child) {
  if (!child || child.exitCode !== null || child.pid === undefined) return
  try {
    execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } catch {
    /* 已經結束 */
  }
}

async function portBusy(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(800) })
    return true
  } catch {
    return false
  }
}

/** 建置前端到 TEMP/dist（不寫 frontend/dist）。 */
export function build() {
  const tsc = path.join(FRONTEND, 'node_modules/typescript/bin/tsc')
  const vite = path.join(FRONTEND, 'node_modules/vite/bin/vite.js')
  const run = (args, what) => {
    try {
      execFileSync(process.execPath, args, { cwd: FRONTEND, stdio: 'pipe', encoding: 'utf8', timeout: 240000 })
    } catch (e) {
      throw new Error(`${what} 失敗：\n${(e.stdout || '') + (e.stderr || '')}`.slice(0, 3000))
    }
  }
  run([tsc, '-b'], 'tsc -b')
  run([vite, 'build', '--outDir', DIST, '--emptyOutDir'], 'vite build')
}

/** 清空 TEMP 下的測試資料，產生假數據庫檔。 */
export function prepareFiles() {
  rmrf(`${TEMP}/e2e.db`)
  rmrf(DATA)
  mkdirSync(DATA, { recursive: true })
  mkdirSync(SHOTS, { recursive: true })
  execFileSync('python', ['-X', 'utf8', path.join(here, 'make_workbooks.py'), BACKEND, DATA], {
    cwd: BACKEND,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    encoding: 'utf8',
  })
}

export function workbookPath(plant) {
  return `${DATA}/${plant}-SIM-L1-數據庫-1229.xlsx`
}

/** 啟動後端；回傳 child。 */
export async function startBackend() {
  if (await portBusy(BACKEND_PORT)) throw new Error(`${BACKEND_PORT} 埠已被占用，為避免誤觸，本測試不接管`)
  const logFile = `${TEMP}/backend.log`
  const out = openSync(logFile, 'w')
  const child = spawn(
    'python',
    ['-X', 'utf8', '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
    {
      cwd: BACKEND,
      stdio: ['ignore', out, out],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        QCM_DATABASE_URL: `sqlite:///${TEMP}/e2e.db`,
        QCM_DATA_DIR: TEMP,
        QCM_STATIC_DIR: DIST,
        QCM_ADMIN_USERNAME: SUPER.username,
        QCM_ADMIN_PASSWORD: SUPER.password,
        QCM_JWT_SECRET: 'e2e-only-jwt-secret-0123456789abcdef',
      },
    },
  )
  child.on('exit', (code) => {
    child.exitedWith = code
  })
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) {
      throw new Error(`後端啟動即結束（code ${child.exitCode}），見 ${logFile}：\n${tail(logFile)}`)
    }
    try {
      const r = await fetch(`${BASE}/api/v1/auth/me`, { signal: AbortSignal.timeout(1000) })
      if (r.status === 401) return child
    } catch {
      /* 還沒起來 */
    }
    await sleep(400)
  }
  killTree(child)
  throw new Error(`後端 60 秒內沒有就緒，見 ${logFile}：\n${tail(logFile)}`)
}

function tail(file) {
  try {
    return readFileSync(file, 'utf8').split('\n').slice(-25).join('\n')
  } catch {
    return '(無 log)'
  }
}

export async function login(username, password) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (r.status !== 200) throw new Error(`登入 ${username} 失敗：${r.status}`)
  const sc = r.headers.getSetCookie().find((c) => c.startsWith('qcm_session='))
  return sc.split(';')[0].slice('qcm_session='.length)
}

/** 建帳號（沿用 prodsim/simulate.py 的 POST /api/v1/users）與匯入 WJ1～WJ7 的假資料。 */
export async function seed() {
  const token = await login(SUPER.username, SUPER.password)
  const su = { cookie: `qcm_session=${token}` }
  const mk = async (body) => {
    const r = await fetch(`${BASE}/api/v1/users`, {
      method: 'POST',
      headers: { ...su, 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: body.username, ...body }),
    })
    if (r.status !== 201 && r.status !== 409) throw new Error(`建帳號 ${body.username} 失敗：${r.status} ${await r.text()}`)
  }
  await mk({ ...MANAGER, role: 'manager' })
  for (const p of PLANTS) {
    await mk({ ...acct(p, 'admin'), password: PASS, role: 'plant_admin', plant: p })
    await mk({ ...acct(p, 'u0'), password: PASS, role: 'user', plant: p })
  }
  for (const p of SEEDED_PLANTS) {
    const cookie = `qcm_session=${await login(acct(p, 'admin').username, PASS)}`
    const buf = readFileSync(workbookPath(p))
    const form = new FormData()
    form.append('file', new File([buf], `${p}-SIM-L1-數據庫-1229.xlsx`, { type: XLSX }))
    const r = await fetch(`${BASE}/api/v1/import`, {
      method: 'POST',
      headers: { cookie, 'X-QCM-Dataset': `${p}-SIM-L1` },
      body: form,
    })
    if (r.status !== 200) throw new Error(`匯入 ${p} 失敗：${r.status} ${(await r.text()).slice(0, 300)}`)
  }
}

/** 啟動 Chrome（獨立 user-data-dir、固定除錯埠 9333）。 */
export async function startChrome() {
  if (await portBusy(CHROME_PORT)) throw new Error(`${CHROME_PORT} 埠已被占用，為避免誤觸，本測試不接管`)
  const prof = `${TEMP}/chrome-prof`
  rmrf(prof)
  const child = spawn(
    CHROME,
    [
      `--remote-debugging-port=${CHROME_PORT}`,
      `--user-data-dir=${prof}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-gpu',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  )
  return child
}

export function writeText(file, text) {
  writeFileSync(file, text)
}

export { existsSync }
