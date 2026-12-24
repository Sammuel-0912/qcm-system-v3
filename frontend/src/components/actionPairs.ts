/**
 * 改善對策的「對策內容 ↔ 責任人」一一對應（v2.48，spec §53）。
 *
 * 仍存在 8D 的對策內容、責任人兩個文字欄（和 Excel 同欄）：一組時存原文；兩組以上時兩欄都以
 * 「1. 」「2. 」編號，同號為一組，內容有換行時續行縮兩格。兩欄編號對不起來就當成一組原文，不改動。
 */
export type ActionPair = { content: string; owner: string }

const ITEM = /^(\d+)\.(?: |$)/

function split(text: string): string[] | null {
  const items: string[] = []
  for (const line of text.split('\n')) {
    const m = ITEM.exec(line)
    if (m && Number(m[1]) === items.length + 1) items.push(line.slice(m[0].length))
    else if (items.length === 0) return null
    else items[items.length - 1] += `\n${line.replace(/^ {2}/, '')}`
  }
  return items
}

export function parsePairs(content: string, owner: string): ActionPair[] {
  const contents = split(content)
  const owners = split(owner)
  if (!contents || !owners || contents.length !== owners.length || contents.length < 2) return [{ content, owner }]
  return contents.map((c, i) => ({ content: c, owner: owners[i] }))
}

export function joinPairs(pairs: ActionPair[]): { countermeasure: string; owner: string } {
  if (pairs.length <= 1) return { countermeasure: pairs[0]?.content ?? '', owner: pairs[0]?.owner ?? '' }
  const join = (key: keyof ActionPair) => pairs.map((p, i) => `${i + 1}. ${p[key].replace(/\n/g, '\n  ')}`).join('\n')
  return { countermeasure: join('content'), owner: join('owner') }
}

/** 存檔前：拿掉整列空白的組，並找出只填一邊的組 */
export function finishPairs(content: string, owner: string) {
  const pairs = parsePairs(content, owner)
    .map((p) => ({ content: p.content.trim(), owner: p.owner.trim() }))
    .filter((p) => p.content || p.owner)
  const errors: Record<string, string> = {}
  if (pairs.some((p) => !p.owner)) errors.owner = '每個對策內容都要填責任人'
  if (pairs.some((p) => !p.content)) errors.countermeasure = '每位責任人都要填對策內容'
  return { values: joinPairs(pairs), errors }
}
