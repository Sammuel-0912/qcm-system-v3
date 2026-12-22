/** 橫幅右側的產線線條圖（輸送帶、機械手臂、監控螢幕），純裝飾；較窄的畫面不顯示 */
export function LineArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 150" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 112H580M20 134H580M20 112a11 11 0 0 0 0 22M580 112a11 11 0 0 1 0 22"/>
      <circle cx="40" cy="123" r="6"/>
      <circle cx="80" cy="123" r="6"/>
      <circle cx="120" cy="123" r="6"/>
      <circle cx="160" cy="123" r="6"/>
      <circle cx="200" cy="123" r="6"/>
      <circle cx="240" cy="123" r="6"/>
      <circle cx="280" cy="123" r="6"/>
      <circle cx="320" cy="123" r="6"/>
      <circle cx="360" cy="123" r="6"/>
      <circle cx="400" cy="123" r="6"/>
      <circle cx="440" cy="123" r="6"/>
      <circle cx="480" cy="123" r="6"/>
      <circle cx="520" cy="123" r="6"/>
      <circle cx="560" cy="123" r="6"/>
      <g transform="translate(110 0)">
      <path d="M-16 112h32M-10 112V98h20v14M0 98L-14 58 24 32"/>
      <circle cx="0" cy="98" r="5"/>
      <circle cx="-14" cy="58" r="6"/>
      <circle cx="24" cy="32" r="5"/>
      <path d="M28 36l10 14M38 50l-7 7M38 50l9 4"/>
      </g>
      <g transform="translate(330 0)">
      <path d="M-16 112h32M-10 112V98h20v14M0 98L-14 58 24 32"/>
      <circle cx="0" cy="98" r="5"/>
      <circle cx="-14" cy="58" r="6"/>
      <circle cx="24" cy="32" r="5"/>
      <path d="M28 36l10 14M38 50l-7 7M38 50l9 4"/>
      </g>
      <path d="M170 112V88h32v24M181 88v9h10v-9"/>
      <path d="M245 112V88h32v24M256 88v9h10v-9"/>
      <path d="M392 112V88h32v24M403 88v9h10v-9"/>
      <rect x="455" y="40" width="92" height="56" rx="6"/>
      <path d="M467 82l16-16 13 10 22-24M501 96v16M488 112h26"/>
      <path d="M526 52h9M526 60h9"/>
    </svg>
  )
}
