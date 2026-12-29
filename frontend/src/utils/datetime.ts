const pad = (n: number) => String(n).padStart(2, '0')

/** 只填日期的紀錄：後端存成 UTC 午夜整點（真的是 08:00 的會多 1 微秒）；也接受 `YYYY-MM-DD` */
const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\+00:00|Z))?$/

function dateOnly(value: string): string | null {
  const day = DATE_ONLY.exec(value)?.[1]
  return day && !Number.isNaN(new Date(day).getTime()) ? day : null
}

// 以下三個只給「紀錄」的時間用。點檢時段等系統時間的 UTC 午夜是真的 08:00，用 formatLocalDateTime。

/** 紀錄的日期 `YYYY-MM-DD`；只填日期的不換時區；無法解析的原樣回傳 */
export function recordDate(value: string): string
export function recordDate(value: string | null | undefined): string | null
export function recordDate(value: string | null | undefined): string | null {
  if (!value) return null
  return dateOnly(value) ?? formatLocalDateTime(value).slice(0, 10)
}

/** 紀錄的日期與時間；只填日期的只顯示日期 */
export function recordTime(value: string): string {
  return dateOnly(value) ?? formatLocalDateTime(value)
}

/** 比較先後用的時刻（毫秒）；只填日期的從當地那一天 00:00 算起，和後端一致 */
export function recordMoment(value: string): number {
  const day = dateOnly(value)
  return new Date(day ? `${day}T00:00:00` : value).getTime()
}

/**
 * 後端時間一律是帶時區的 UTC（例：2026-10-09T02:31:06+00:00），
 * 這裡轉成瀏覽器本地時間 `YYYY-MM-DD HH:mm:ss`。不可直接截字串，否則顯示的是 UTC。
 */
export function formatLocalDateTime(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  )
}

/** `<input type="datetime-local">` 的值（本地時間、不帶時區）轉成帶時區的 ISO，供後端以 UTC 比較 */
export function localInputToIso(value: string): string | undefined {
  if (!value) return undefined
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}
