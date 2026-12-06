import type { Brain, LessonGraph } from '../../../shared/buddy'
import type { CurveSeries, MemDoc, MemEvent, MemKind, ReviewItem, WeeklyReport } from '../../../shared/memory'
import { FORGET_AT, recall, review } from './brain'

const DAY = 86400000
/** 情景记忆最多保留多少条，旧的先丢。 */
export const MAX_EVENTS = 2000

export const emptyMem = (id: string): MemDoc => ({ id, events: [] })

export function remember(doc: MemDoc, ev: MemEvent | MemEvent[]): MemDoc {
  const add = Array.isArray(ev) ? ev : [ev]
  const events = [...doc.events, ...add]
  return { ...doc, events: events.length > MAX_EVENTS ? events.slice(events.length - MAX_EVENTS) : events }
}

/** 学生一句话让小问的认识发生了什么变化，写成情景记忆。 */
export function teachEvents(changed: { edge: string; from: string | null; to: string }[], reviewed: string[], g: LessonGraph, lessonId: string, quote: string, at: number): MemEvent[] {
  const text = new Map(g.edges.map((e) => [e.id, e.text]))
  const base = { at, lessonId, lessonTitle: g.title, who: 'xiaowen' as const, quote: quote.slice(0, 120) }
  const out: MemEvent[] = changed.map((c) => {
    const kind: MemKind = c.from === 'wrong' && c.to === 'right' ? 'fixed' : c.to === 'right' ? 'learned' : c.to === 'wrong' ? 'misled' : 'vague'
    return { ...base, kind, edge: c.edge, text: text.get(c.edge) ?? c.edge }
  })
  for (const e of reviewed) if (!changed.some((c) => c.edge === e)) out.push({ ...base, kind: 'reviewed', edge: e, text: text.get(e) ?? e })
  return out
}

/**
 * "忘了"不是某个时刻发生的事，而是保持率慢慢掉到一半以下。
 * 这里按遗忘曲线推算出每条认识跌破一半的时间，补进时间线（标记为推算）。
 */
export function forgetEvents(brain: Brain, g: LessonGraph, lessonId: string, now: number): MemEvent[] {
  const text = new Map(g.edges.map((e) => [e.id, e.text]))
  return Object.values(brain.beliefs)
    .filter((b) => b.evidence && recall(b, now) < FORGET_AT)
    .map((b) => ({
      at: b.reviewedAt + -Math.log(FORGET_AT) * b.stability * DAY, lessonId, lessonTitle: g.title, who: 'xiaowen' as const,
      kind: 'forgot' as const, edge: b.edge, text: (b.state === 'wrong' && b.wrongText) || text.get(b.edge) || b.edge, quote: null, derived: true,
    }))
}

/** 什么时候会忘：保持率降到一半的时刻。 */
export const forgetAt = (b: { stability: number; reviewedAt: number }) => b.reviewedAt + -Math.log(FORGET_AT) * b.stability * DAY

/**
 * 复习队列：学生亲口教过的、对的认识，按"快要忘了"排序。
 * 已经忘了的排最前，其次是两天内会忘的。错的认识不进队列（那是要纠正，不是复习）。
 */
export function reviewQueue(items: { brain: Brain; g: LessonGraph; lessonId: string; bookTitle: string }[], now: number, horizonDays = 2): ReviewItem[] {
  const out: ReviewItem[] = []
  for (const { brain, g, lessonId, bookTitle } of items) {
    const text = new Map(g.edges.map((e) => [e.id, e.text]))
    for (const b of Object.values(brain.beliefs)) {
      if (b.state !== 'right' || !b.evidence || !text.has(b.edge)) continue
      const f = forgetAt(b)
      if (f > now + horizonDays * DAY) continue
      out.push({ lessonId, lessonTitle: g.title, bookTitle, edge: b.edge, text: text.get(b.edge)!, recall: Math.round(recall(b, now) * 100) / 100, forgetAt: f, overdue: f <= now })
    }
  }
  return out.sort((a, b) => a.forgetAt - b.forgetAt)
}

/**
 * 未来 days 天每天还记得几条：一条线是不复习，一条线是每次快忘时复习一次。
 * 只算学生亲口教过的、对的认识。
 */
export function forecast(brains: Brain[], now: number, days = 7) {
  const beliefs = brains.flatMap((b) => Object.values(b.beliefs)).filter((b) => b.state === 'right' && b.evidence)
  const out: { day: number; none: number; reviewed: number }[] = []
  for (let d = 0; d <= days; d++) {
    const t = now + d * DAY
    let none = 0, reviewed = 0
    for (const b of beliefs) {
      if (recall(b, t) >= FORGET_AT) none++
      // 模拟按提醒复习：每次跌到 0.7 时复习一次
      let x = { ...b }
      for (let guard = 0; guard < 30; guard++) {
        const due = x.reviewedAt + -Math.log(0.7) * x.stability * DAY
        if (due > t || due < now) break
        x = review(x, due)
      }
      if (recall(x, t) >= FORGET_AT) reviewed++
    }
    out.push({ day: d, none, reviewed })
  }
  return out
}

/** 几条认识未来一周每半天的保持率，画遗忘曲线用。挑稳定性差别大的几条，对比更明显。 */
export function curves(items: { brain: Brain; g: LessonGraph; lessonId: string }[], now: number, n = 4): CurveSeries[] {
  const all = items.flatMap(({ brain, g, lessonId }) => {
    const text = new Map(g.edges.map((e) => [e.id, e.text]))
    return Object.values(brain.beliefs).filter((b) => b.evidence && text.has(b.edge)).map((b) => ({ b, lessonId, label: (b.state === 'wrong' && b.wrongText) || text.get(b.edge)! }))
  }).sort((a, z) => z.b.stability - a.b.stability)
  const pick = all.length <= n ? all : [all[0], all[Math.floor(all.length / 3)], all[Math.floor((all.length * 2) / 3)], all[all.length - 1]].slice(0, n)
  return pick.map(({ b, lessonId, label }) => ({
    lessonId, edge: b.edge, label, state: b.state, stability: Math.round(b.stability * 10) / 10,
    points: Array.from({ length: 15 }, (_, i) => Math.round(recall(b, now + (i / 2) * DAY) * 100) / 100),
  }))
}

export function weekly(events: MemEvent[], from: number, to: number, extra: Pick<WeeklyReport, 'lessons' | 'weak' | 'next'>): WeeklyReport {
  const inRange = events.filter((e) => e.at >= from && e.at < to)
  const count = (k: MemEvent['kind']) => inRange.filter((e) => e.kind === k).length
  const counts = {
    learned: count('learned'), fixed: count('fixed'), misled: count('misled'), forgot: count('forgot'),
    reviewed: count('reviewed'), asked: count('asked'), consolidated: count('consolidated'),
  }
  const quiz = { count: count('quiz_right') + count('quiz_wrong') + count('self_right') + count('self_wrong'), right: count('quiz_right') + count('self_right') }
  const parts: string[] = []
  if (counts.learned + counts.fixed) parts.push(`这周你教会了小问 ${counts.learned + counts.fixed} 条知识`)
  if (counts.fixed) parts.push(`其中 ${counts.fixed} 条是把他原来的错误想法讲通了`)
  if (counts.misled) parts.push(`有 ${counts.misled} 次讲得不对，把小问带偏了`)
  if (counts.forgot) parts.push(`${counts.forgot} 条没及时复习，小问已经忘了`)
  if (extra.next.length) parts.push(`下周最该先复习的是"${extra.next[0].text}"`)
  return { from, to, counts, quiz, ...extra, summary: parts.length ? `${parts.join('，')}。` : '这周还没有学习记录。' }
}
