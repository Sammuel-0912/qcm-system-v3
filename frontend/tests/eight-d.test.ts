import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { computeLevel, deriveVerdicts, toForm } = await import('../src/components/EightDForm.tsx')

const scores = ['1', '5', '6', '10']
const fool = ['', 'V', 'v', 'X']
const monitor = ['', '智能', '人工', '無']

/** 直接載入後端的兩個純函式檔，確認前後端同一套判定 */
const PY = `
import importlib.util, json, sys
def load(name):
    spec = importlib.util.spec_from_file_location(name, sys.argv[1] + "/" + name + ".py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
R = load("eight_d_rules")
out = []
for level, f, m, mgmt, tech in json.load(sys.stdin):
    x = R.x_level(f, m)
    v = R.mgmt_verdict(level, x)
    out.append([x or "", v or "", R.effectiveness(v, mgmt, [tech]) or "",
                R.improve_verdict(level, x) or ""])
print(json.dumps(out))
`

test('8D 自動判定與後端 eight_d_rules.py 一致（全部組合）', () => {
  const cases: [number | null, string, string, string, string][] = []
  for (const level of [null, 0, 1, 2, 3])
    for (const f of fool)
      for (const m of monitor)
        for (const mgmt of ['', '  ', '措施'])
          for (const tech of ['', '技術']) cases.push([level, f, m, mgmt, tech])
  const dir = fileURLToPath(new URL('../../backend/app/services', import.meta.url))
  const py = spawnSync('python', ['-X', 'utf8', '-c', PY, dir], {
    input: JSON.stringify(cases),
    encoding: 'utf8',
  })
  assert.equal(py.status, 0, py.stderr)
  const expected = JSON.parse(py.stdout)
  cases.forEach(([level, f, m, mgmt, tech], i) => {
    const out = deriveVerdicts(
      {
        kpiv_foolproof_before: f, kpiv_monitor_before: m,
        kpiv_foolproof_after: f, kpiv_monitor_after: m,
        mgmt_measure: mgmt, tech_kpiv_smart: tech,
      },
      { before: level, after: level },
    )
    const got = [out.kpiv_level_before, out.mgmt_verdict, out.effectiveness, out.verdict]
    assert.deepEqual(got, expected[i], JSON.stringify(cases[i]))
  })
})

test('Level：偵測度 5／6 是分界，缺值不給 Level', () => {
  const table = scores.map((s) => scores.map((b) => computeLevel(s, b)))
  assert.deepEqual(table, [[0, 0, 1, 1], [0, 0, 1, 1], [2, 2, 3, 3], [2, 2, 3, 3]])
  assert.equal(computeLevel('', '3'), null)
  assert.equal(computeLevel('3', ''), null)
})

test('編輯舊紀錄：算得出來就自動判定，算不出來且相關欄位沒改才保留原值', () => {
  const initial = { ...toForm(null), verdict: '舊判定', effectiveness: 'OK', mgmt_measure: '流程優化' }
  const kept = deriveVerdicts(initial, { before: 3, after: 3 }, initial)
  assert.deepEqual([kept.verdict, kept.effectiveness], ['舊判定', 'OK'])
  // Excel 沒填監控方式：Level 0～2 一樣判得出來
  const judged = deriveVerdicts(initial, { before: 2, after: 0 }, initial)
  assert.deepEqual([judged.mgmt_verdict, judged.effectiveness, judged.verdict], ['必填', 'OK', 'OK'])
  const broken = { ...initial, verdict: '#NAME?' }
  assert.equal(deriveVerdicts(broken, { before: 3, after: 3 }, broken).verdict, '')
})
