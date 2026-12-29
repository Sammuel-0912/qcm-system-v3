import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const { LevelTimeline } = await import('../src/components/LevelTimeline.tsx')
const { formatLocalDateTime } = await import('../src/utils/datetime.ts')

const score = { method: '目檢', score: 8 }
const data = (effectiveAt: string) => ({
  kpovNo: 'K1', kpovName: '模擬不良', equipmentCode: 'OT1', station: 'WJ1站0', attribute: 'CTP',
  targetId: 't', baseline: { smallY: { score: 3 }, bigY: { score: 3 }, level: 0 },
  events: [{
    type: 'DEGRADE', effectiveAt, transition: 'ESCALATED', levelBefore: 0, levelAfter: 3,
    smallY: score, bigY: score, smallYBefore: score, bigYBefore: score,
    defectDesc: null, improvement: null, repairSerial: 'NIGHT001', repair: null,
  }],
  current: { level: 3 }, target: { level: 0 },
})

test('時間軸日期是當地日期：夜班 03:00 的維修不可顯示成前一天', () => {
  // 台灣 12/02 03:00 發生；清單與明細用 formatLocalDateTime 顯示 12-02
  const at = '2026-12-01T19:00:00+00:00'
  assert.equal(formatLocalDateTime(at).slice(0, 10), '2026-12-02')
  const html = renderToStaticMarkup(createElement(LevelTimeline, { data: data(at) as never }))
  assert.match(html, />2026-12-02</)
})
