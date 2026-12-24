/** 地區（v2.43 §48、v2.46 §51）：目前只開放華東，其他先顯示、不能選。WJ1～WJ8 都屬於華東。 */
export const ACTIVE_REGION = '華東'

type Region = {
  name: string
  /** 據點地圖上的概略經緯度；沒有的不畫（超出地圖範圍） */
  at?: [lon: number, lat: number]
  /** 名稱放在點的左邊 */
  left?: boolean
}

export const REGIONS: Region[] = [
  { name: '華東', at: [120.6, 31.2] },
  { name: '華南', at: [113.8, 23], left: true },
  { name: '台灣', at: [121.2, 24.6] },
  { name: '華西', at: [106.5, 29.6], left: true },
  { name: '泰國', at: [100.7, 13.7] },
  { name: 'SK' },
  { name: '印度', at: [77.2, 20.5] },
  { name: '美國' },
]
