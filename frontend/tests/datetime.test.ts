import assert from 'node:assert/strict'
import { test } from 'node:test'

const { formatLocalDateTime, localInputToIso, recordDate, recordMoment, recordTime } = await import('../src/utils/datetime.ts')

test('UTC 轉 UTC+8：跨日、跨月、跨年、午夜', () => {
  assert.equal(formatLocalDateTime('2026-10-09T02:31:06+00:00'), '2026-10-09 10:31:06')
  assert.equal(formatLocalDateTime('2026-10-09T16:00:00+00:00'), '2026-10-10 00:00:00')
  assert.equal(formatLocalDateTime('2026-10-09T15:59:59+00:00'), '2026-10-09 23:59:59')
  assert.equal(formatLocalDateTime('2026-12-31T17:30:00+00:00'), '2027-01-01 01:30:00')
  assert.equal(formatLocalDateTime('2028-02-28T20:00:00Z'), '2028-02-29 04:00:00')
})

test('無法解析的值原樣顯示，不出現 NaN', () => {
  for (const value of ['', 'abc', '待定', '2026-13-40T00:00:00Z'])
    assert.equal(formatLocalDateTime(value), value)
})

test('datetime-local 轉 ISO：夜班跨日', () => {
  assert.equal(localInputToIso('2026-10-10T00:30'), '2026-10-09T16:30:00.000Z')
  assert.equal(localInputToIso('2027-01-01T07:59'), '2026-12-31T23:59:00.000Z')
  assert.equal(localInputToIso(''), undefined)
  assert.equal(localInputToIso('abc'), undefined)
})

test('recordDate：有時分的換成當地日期（20:00、03:00、08:00、午夜前後）', () => {
  assert.equal(recordDate('2026-10-09T12:00:00+00:00'), '2026-10-09') // 當地 20:00
  assert.equal(recordDate('2026-10-08T19:00:00+00:00'), '2026-10-09') // 當地 03:00
  assert.equal(recordDate('2026-10-09T00:00:00.000001+00:00'), '2026-10-09') // 當地 08:00
  assert.equal(recordDate('2026-10-08T16:00:00+00:00'), '2026-10-09') // 當地 00:00
  assert.equal(recordDate('2026-10-09T15:59:59+00:00'), '2026-10-09') // 當地 23:59
  assert.equal(recordTime('2026-10-09T00:00:00.000001+00:00'), '2026-10-09 08:00:00')
  assert.equal(recordTime('2026-10-09T12:00:00+00:00'), '2026-10-09 20:00:00')
})

test('只填日期：保留日期、不冒出 08:00，時刻從當地 00:00 算', () => {
  for (const value of ['2026-10-09', '2026-10-09T00:00:00+00:00', '2026-10-09T00:00:00Z']) {
    assert.equal(recordDate(value), '2026-10-09')
    assert.equal(recordTime(value), '2026-10-09')
    assert.equal(recordMoment(value), Date.parse('2026-10-08T16:00:00Z'))
  }
})

test('recordDate：空值與無法解析的值', () => {
  for (const value of [null, undefined, '']) assert.equal(recordDate(value), null)
  for (const value of ['abc', '2026-13-40', '2026-13-40T00:00:00Z'])
    assert.equal(recordDate(value)?.startsWith(value.slice(0, 10)), true)
})

test('系統時間（點檢時段）的 UTC 午夜是真的 08:00，不可當成只有日期', () => {
  assert.equal(formatLocalDateTime('2026-10-09T00:00:00+00:00'), '2026-10-09 08:00:00')
})
