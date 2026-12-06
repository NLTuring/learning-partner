import { score } from '../../../shared/scoring'
import type { DimKey, Level, Report } from '../../../shared/types'

export type ItemKind = 'error' | 'skipped' | 'unclear' | 'missing'
type Item = Report['errors'][number] | Report['skipped'][number] | Report['unclear'][number] | Report['missing'][number]

export function findItem(r: Report, id: string): { kind: ItemKind; item: Item } | null {
  const lists: [ItemKind, Item[]][] = [['error', r.errors], ['skipped', r.skipped], ['unclear', r.unclear], ['missing', r.missing]]
  for (const [kind, list] of lists) {
    const item = list.find((x) => x.id === id)
    if (item) return { kind, item }
  }
  return null
}

const live = (x: { dispute?: { status: string } }) => x.dispute?.status !== 'retracted'
const NOTE = '（已按异议上调）'

function raise(r: Report, k: DimKey, to: Level) {
  const cur = r.dims[k].level
  if (cur == null || cur >= to) return
  r.dims[k] = { level: to, reason: r.dims[k].reason.replace(NOTE, '') + NOTE }
}

export function rescore(r: Report) {
  r.vetoed = r.errors.some((e) => live(e) && e.severity === 'high' && e.confidence === 'high')
  const s = score(r.dims, r.vetoed)
  r.total = s.total
  r.measured = s.measured
  r.verdict = s.verdict
}

/** 完整性按规则表计算：缺 0 个核心要点 4 级，缺 1 个 3 级，缺 2 个及以上 2 级。只上调，不下调。 */
export function raiseCompleteness(r: Report) {
  const core = r.missing.filter((m) => live(m) && m.level === 'core').length
  raise(r, 'completeness', core >= 2 ? 2 : core === 1 ? 3 : 4)
}

/**
 * 异议成立后，只把相应维度往上调，其余维度保留评审的判断。
 * 讲错、跳步、没讲清这几类最多上调到 3 级，因为评审可能还基于报告里没列出的小问题打了分。
 */
export function applyRetraction(r: Report, kind: ItemKind) {
  if (kind === 'error') {
    raise(r, 'accuracy', r.errors.some((e) => live(e) && e.severity === 'high') ? 2 : 3)
  } else if (kind === 'skipped') {
    raise(r, 'coherence', r.skipped.some((s) => live(s) && !s.filled) ? 2 : 3)
  } else if (kind === 'unclear') {
    raise(r, 'accessibility', 3)
  } else {
    raiseCompleteness(r)
  }
  rescore(r)
}

/** "只讲薄弱点"复讲时，学生从上次没解决的问题开场。只写小白的困惑，不写答案。 */
export function carryOverFrom(r: Report): string[] {
  const out: string[] = []
  for (const e of r.errors) if (live(e)) out.push(`上次老师说「${e.quote.text}」，我顺着想了想，还是有点对不上`)
  for (const s of r.skipped) if (live(s) && !s.filled) out.push(`上次老师说「${s.quote.text}」，中间是怎么一步步发生的，我还是没想明白`)
  for (const u of r.unclear) if (live(u)) out.push(`上次老师说「${u.quote.text}」，具体是怎样的我还是没概念`)
  for (const g of r.gaps) out.push(`上次说到「${g.topic}」，老师也不太确定，我一直惦记着`)
  return out.slice(0, 3)
}
