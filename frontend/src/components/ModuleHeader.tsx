import { Link } from 'react-router-dom'

import logo from '../assets/delta-logo-white.png'
import { ACTIVE_REGION, REGIONS } from '../regions'
import { UserMenu } from './SessionControls'

/** 模塊頁頁首（v2.43，spec §48）：Delta logo｜平台名稱、地區、使用者選單 */
export function ModuleHeader() {
  return (
    <header className="bg-[#0076D6] text-white">
      <div className="flex flex-wrap items-center gap-x-10 gap-y-2.5 px-6 py-3">
        <Link to="/home" title="回模塊頁" className="flex items-center gap-3 whitespace-nowrap">
          <img src={logo} alt="DELTA" className="h-7 w-auto sm:h-8" />
          <span aria-hidden className="h-6 w-px bg-white/60" />
          <span className="text-lg font-bold sm:text-2xl">品質風險智控平台</span>
        </Link>
        <div className="order-last flex w-full flex-wrap items-center gap-x-4 gap-y-2 xl:order-none xl:w-auto">
          <span id="region-label" className="text-lg font-bold">
            地區
          </span>
          <ul aria-labelledby="region-label" className="flex flex-wrap gap-2">
            {REGIONS.map(({ name: r }) => {
              const active = r === ACTIVE_REGION
              return (
                <li key={r}>
                  <button
                    type="button"
                    disabled={!active}
                    aria-pressed={active}
                    title={active ? '目前地區' : `${r}尚未開放`}
                    className={`min-w-[3.75rem] rounded border px-3 py-1 text-sm ${
                      active
                        ? 'cursor-default border-white bg-white font-bold text-[#0067A9]'
                        : 'cursor-not-allowed border-slate-300/50 bg-slate-400/40 text-white/60'
                    }`}
                  >
                    {r}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="ml-auto">
          <UserMenu onBlue />
        </div>
      </div>
    </header>
  )
}
