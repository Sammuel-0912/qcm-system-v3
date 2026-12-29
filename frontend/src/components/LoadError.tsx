/** 載入失敗：紅框訊息加「重試」按鈕；不要讓失敗看起來像「沒有資料」 */
export function LoadError({ message, onRetry, busy = false }: { message: string; onRetry: () => void; busy?: boolean }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="shrink-0 rounded-md bg-[#0086DB] px-3 py-1.5 font-medium text-white hover:bg-[#0072BB] disabled:opacity-60"
      >
        {busy ? '重試中…' : '重試'}
      </button>
    </div>
  )
}
