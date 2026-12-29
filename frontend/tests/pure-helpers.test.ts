import assert from 'node:assert/strict'
import { test } from 'node:test'

const { parsePairs, joinPairs, finishPairs } = await import('../src/components/actionPairs.ts')
const board = await import('../src/components/PlantBoard.tsx?expose=pct,niceMax,total,mergeKpovs')
const trend = await import('../src/components/CheckTrendPanel.tsx?expose=percent')

test('對策↔責任人：多組、換行、超長內容來回不失真', () => {
  const pairs = [
    { content: '更換治具\n  含縮排\n\n2. 內文裡的編號', owner: '王小明' },
    { content: '長'.repeat(5000), owner: 'A'.repeat(300) },
    ...Array.from({ length: 12 }, (_, i) => ({ content: `c${i}`, owner: `o${i}` })),
  ]
  const joined = joinPairs(pairs)
  assert.deepEqual(parsePairs(joined.countermeasure, joined.owner), pairs)
})

test('Excel 原本就有編號但對不上：當成一組，不改動', () => {
  const content = '1. 拆\n2. 裝\n3. 測'
  assert.deepEqual(parsePairs(content, '王'), [{ content, owner: '王' }])
  assert.deepEqual(finishPairs(content, '王').values, { countermeasure: content, owner: '王' })
  assert.deepEqual(parsePairs('1.5mm 間隙', '王'), [{ content: '1.5mm 間隙', owner: '王' }])
})

test('只填一邊要擋下；整組空白就拿掉', () => {
  assert.ok(finishPairs('做事', '').errors.owner)
  assert.ok(finishPairs('', '王').errors.countermeasure)
  assert.deepEqual(finishPairs('  ', '').errors, {})
  assert.deepEqual(finishPairs('1. a\n2. ', '1. x\n2. ').values, { countermeasure: 'a', owner: 'x' })
})

test('看板：分母為 0、空清單、大數字', () => {
  assert.equal(board.pct(0, 0), '0%')
  assert.equal(board.pct(5, 0), '0%')
  assert.equal(board.pct(1, 3), '33.3%')
  assert.equal(trend.percent(3, 0), '0.0')
  assert.equal(board.niceMax(0), 4)
  for (const v of [1, 4, 5, 21, 99, 1001, 123456789]) {
    const max = board.niceMax(v)
    assert.ok(max >= v && max % 4 === 0 && max <= Math.max(4, v * 2), `${v} -> ${max}`)
  }
  assert.deepEqual(board.total([]).levels, [0, 0, 0, 0])
  assert.deepEqual(board.mergeKpovs([], 'repairs'), [])
})
