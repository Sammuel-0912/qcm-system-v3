import type { KpivDeviceLevel } from '../api/client'

// 顏色照盤查表「定義」頁；那張圖 4、5 級同色，這裡把 5 級加深才分得出來
const TONES: Record<number, string> = {
  1: 'bg-[#BFFFDA] text-emerald-900 ring-emerald-300',
  2: 'bg-[#C5E8FF] text-sky-900 ring-sky-300',
  3: 'bg-[#F3EA96] text-yellow-900 ring-yellow-400',
  4: 'bg-[#FFCCFF] text-fuchsia-900 ring-fuchsia-300',
  5: 'bg-fuchsia-700 text-white ring-fuchsia-800',
}
const PLAIN = 'bg-slate-100 text-slate-600 ring-slate-200'

/** 設備參數管理等級 1～5 級的標籤（v2.34，spec §39）；未判定、未盤查為灰色 */
export function KpivParamTag({ level, text }: { level: number | null; text: string }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        (level !== null && TONES[level]) || PLAIN
      }`}
    >
      {text}
    </span>
  )
}

/** 一台設備的最高等級，例：「3級 中風險」 */
export function KpivDeviceTag({ device }: { device: KpivDeviceLevel }) {
  const { level, risk, audited } = device
  return <KpivParamTag level={level} text={!audited ? '未盤查' : level === null ? '未判定' : `${level}級 ${risk}`} />
}

/** 一台設備的各項參數與等級 */
export function KpivParamList({ params }: { params: KpivDeviceLevel['params'] }) {
  if (params.length === 0) return <span className="text-xs text-slate-500">盤查表沒有這一站</span>
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700">
      {params.map((p, n) => (
        <li key={n} className="whitespace-nowrap">
          {p.param} <KpivParamTag level={p.level} text={p.level === null ? '未判定' : `${p.level}級`} />
        </li>
      ))}
    </ul>
  )
}
