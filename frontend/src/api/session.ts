/**
 * 登入狀態與目前資料集（spec §15 RBAC）。
 *
 * - 登入靠後端設定的 httpOnly cookie（qcm_session），前端碰不到權杖，fetch 同源會自動帶上。
 * - 目前選的資料集（一條線，例：WJ1-DCS-PM1）記在 localStorage，每個 API 請求以
 *   header `X-QCM-Dataset` 帶給後端；瀏覽器直接下載的網址（匯出 Excel）改用 `?dataset=`。
 * - DQA 的頁面（/dqa/…）另帶 `X-QCM-Module: dqa`（下載用 `&module=dqa`），後端讀寫 DQA 自己的資料；
 *   選的線也和 MQA 分開記（v2.83，spec §87）。
 * - 任何 API 回 401（未登入或登入失效）時發出 `qcm:unauthorized` 事件，由 AuthProvider 導回登入頁。
 */
import { isDqa } from '../dqa'

export type DataModule = 'mqa' | 'dqa'
const DATASET_KEY: Record<DataModule, string> = { mqa: 'qcm.dataset', dqa: 'qcm.dataset.dqa' }
export const DATASET_HEADER = 'X-QCM-Dataset'
export const MODULE_HEADER = 'X-QCM-Module'
export const UNAUTHORIZED_EVENT = 'qcm:unauthorized'

const currentDataset: Record<DataModule, string | null> = { mqa: null, dqa: null }

/** 目前網址讀寫的是哪個模塊的資料 */
export const currentModule = (): DataModule => (isDqa() ? 'dqa' : 'mqa')

function readStored(module: DataModule): string | null {
  try {
    return window.localStorage.getItem(DATASET_KEY[module])
  } catch {
    return null
  }
}

export function getDataset(module: DataModule = currentModule()): string | null {
  if (currentDataset[module] === null) currentDataset[module] = readStored(module)
  return currentDataset[module]
}

export function setDataset(key: string | null, module: DataModule = currentModule()) {
  currentDataset[module] = key
  try {
    if (key) window.localStorage.setItem(DATASET_KEY[module], key)
    else window.localStorage.removeItem(DATASET_KEY[module])
  } catch {
    // 無法存取瀏覽器儲存時只是不記住選擇
  }
}

/** 所有 API 請求都走這裡：帶上資料集 header；401 時通知登入頁。 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const dataset = getDataset()
  if (dataset && !headers.has(DATASET_HEADER)) headers.set(DATASET_HEADER, dataset)
  if (isDqa()) headers.set(MODULE_HEADER, 'dqa')
  const res = await fetch(input, { ...init, headers, credentials: 'same-origin' })
  if (res.status === 401 && !input.includes('/auth/login')) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
  }
  return res
}

/** 直接下載用的網址：帶不了 header，把資料集與模塊放進查詢參數。 */
export function withDataset(url: string): string {
  const dataset = getDataset()
  const extra = [dataset && `dataset=${encodeURIComponent(dataset)}`, isDqa() && 'module=dqa'].filter(Boolean).join('&')
  if (!extra) return url
  return `${url}${url.includes('?') ? '&' : '?'}${extra}`
}
