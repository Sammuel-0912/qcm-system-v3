import { useLocation } from 'react-router-dom'

/** DQA 的頁面沿用 MQA，網址多這個前綴（v2.75，spec §79） */
export const DQA_BASE = '/dqa'
export const NO_DATA = '沒有資料'
/** 停用按鈕的說明 */
export const BLANK_HINT = 'DQA 目前是空白畫面，還不能新增或匯入資料'

/** 這個網址是不是空白模式：畫面同 MQA，但不讀也不寫任何資料 */
export function isBlank(pathname: string = globalThis.location?.pathname ?? ''): boolean {
  return pathname.startsWith(`${DQA_BASE}/`)
}

/** base：站內連結的前綴；off：空白模式下停用按鈕用的屬性 */
export function useBlank() {
  const blank = isBlank(useLocation().pathname)
  return { blank, base: blank ? DQA_BASE : '', off: blank ? { disabled: true, title: BLANK_HINT } : {} }
}
