import type { ConceptSummary, SessionSummary, Verdict } from '@shared/types'

const DAY = 86_400_000
/** 讲完后隔几天复讲。结果越好隔得越久；连续讲明白，间隔翻倍（最多 8 倍）。 */
const BASE: Record<Verdict, number> = { unclear: 1, partial: 2, mostly: 4, clear: 7 }

export interface ReviewPlan { concept: ConceptSummary; last: SessionSummary; due: number; overdue: number }

export function startOfDay(t: number) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function planOf(c: ConceptSummary, now = Date.now()): ReviewPlan | null {
  const done = c.sessions.filter((s) => s.verdict)
  const last = done[done.length - 1]
  if (!last) return null
  let streak = 0
  for (let i = done.length - 1; i >= 0 && (done[i].verdict === 'clear' || done[i].verdict === 'mostly'); i--) streak++
  const days = BASE[last.verdict!] * 2 ** Math.min(Math.max(streak - 1, 0), 3)
  const due = startOfDay(last.createdAt) + days * DAY
  return { concept: c, last, due, overdue: Math.round((startOfDay(now) - due) / DAY) }
}

/** 今天该复讲的，拖得最久的排前面。 */
export function duePlans(list: ConceptSummary[], now = Date.now()) {
  return list.map((c) => planOf(c, now)).filter((p): p is ReviewPlan => !!p && p.overdue >= 0).sort((a, b) => b.overdue - a.overdue)
}

export function nextPlan(list: ConceptSummary[], now = Date.now()) {
  return list.map((c) => planOf(c, now)).filter((p): p is ReviewPlan => !!p && p.overdue < 0).sort((a, b) => a.due - b.due)[0] ?? null
}

export function relDay(t: number, now = Date.now()) {
  const d = Math.round((startOfDay(t) - startOfDay(now)) / DAY)
  if (d === 0) return '今天'
  if (d === 1) return '明天'
  if (d === -1) return '昨天'
  if (d > 1 && d < 7) return `${d} 天后`
  if (d < -1 && d > -7) return `${-d} 天前`
  return new Date(t).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}
