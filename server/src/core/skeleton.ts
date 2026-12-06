import type { Skeleton } from '../../../shared/types'
import { str } from './util'

const TYPES = ['mechanism', 'definition', 'principle', 'method'] as const
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
export const strs = (v: unknown, n: number, max = 120) => arr(v).map((x) => str(x, max)).filter(Boolean).slice(0, n)

/** 校验并规整备课老师的输出：截断长度、重新编号，保证至少有一个核心要点。 */
export function normalizeSkeleton(raw: unknown, concept: string, depthLabel: string): Skeleton {
  const r = obj(raw)
  const points = arr(r.points).map(obj).filter((p) => str(p.text)).slice(0, 7).map((p, i) => ({
    id: `P${i + 1}`,
    level: p.level === 'minor' ? ('minor' as const) : ('core' as const),
    text: str(p.text, 120),
    source: str(p.source, 30) || '通用知识',
    ...(p.confidence === 'low' ? { confidence: 'low' as const } : {}),
  }))
  if (!points.length) throw new Error('知识骨架没有要点')
  if (!points.some((p) => p.level === 'core')) points[0].level = 'core'

  return {
    concept,
    type: TYPES.find((t) => t === r.type) ?? 'mechanism',
    depth: depthLabel,
    definition: str(r.definition, 160),
    points,
    steps: arr(r.steps).map(obj).map((s) => str(s.text, 120)).filter(Boolean).slice(0, 8)
      .map((text, i) => ({ id: `S${i + 1}`, text })),
    prerequisites: strs(r.prerequisites, 8),
    misconceptions: arr(r.misconceptions).map(obj).filter((m) => str(m.wrong) && str(m.fact)).slice(0, 5)
      .map((m, i) => ({ id: `M${i + 1}`, wrong: str(m.wrong, 120), fact: str(m.fact, 160) })),
    confusables: arr(r.confusables).map(obj).filter((c) => str(c.concept)).slice(0, 4)
      .map((c) => ({ concept: str(c.concept, 30), difference: str(c.difference, 160) })),
    boundaries: strs(r.boundaries, 4),
    examples: arr(r.examples).map(obj).filter((e) => str(e.text)).slice(0, 4)
      .map((e) => ({ text: str(e.text, 120), limits: str(e.limits, 120) })),
    transfer_questions: arr(r.transfer_questions).map(obj).filter((t) => str(t.q)).slice(0, 3)
      .map((t) => ({ q: str(t.q, 120), answer_points: strs(t.answer_points, 5) })),
    conflicts: strs(r.conflicts, 4, 200),
    split_suggestion: strs(r.split_suggestion, 4, 30),
  }
}
