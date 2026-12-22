// 象限配色與語意 — spec.md §2.2 / §8.2，與 gemini-svg.svg 逐字相符。
// 這裡是前端唯一的色碼來源，其他元件不得自行寫死。

export const LEVEL_COLORS: Record<number, string> = {
  0: '#BFFFDA',
  1: '#C5E9FF',
  2: '#F3EA95',
  3: '#FFCCFF',
}

// 同色加深的外框（氣泡圖等需要描邊的地方用）
export const LEVEL_STROKES: Record<number, string> = {
  0: '#22A866',
  1: '#3B93D6',
  2: '#B8A51F',
  3: '#C847C8',
}
