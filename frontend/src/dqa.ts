import { useLocation } from 'react-router-dom'

/** DQA 的頁面沿用 MQA，網址多這個前綴；資料和 MQA 完全分開（v2.83，spec §87） */
export const DQA_BASE = '/dqa'

/** 這個網址是不是 DQA 的頁面 */
export function isDqa(pathname: string = globalThis.location?.pathname ?? ''): boolean {
  return pathname.startsWith(`${DQA_BASE}/`)
}

/** base：站內連結的前綴 */
export function useDqa() {
  const dqa = isDqa(useLocation().pathname)
  return { dqa, base: dqa ? DQA_BASE : '' }
}
