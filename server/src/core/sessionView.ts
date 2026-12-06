import type { ConceptSummary, Coverage, PublicSession, Skeleton, StarInfo } from '../../../shared/types'
import type { Session } from './store'
import { conceptKey } from './util'

/** 只给客户端要点的编号、级别和覆盖度，不给要点内容，免得变成"先看答案再讲"。 */
export const starsOf = (sk: Skeleton | null, cov: Record<string, Coverage>): StarInfo[] =>
  sk ? sk.points.map((p) => ({ id: p.id, level: p.level, coverage: cov[p.id] ?? 'missing' })) : []

export function toPublic(s: Session): PublicSession {
  return {
    id: s.id, concept: s.concept, depth: s.depth, persona: s.persona, mode: s.mode, duration: s.duration,
    selfRating: s.selfRating, stage: s.stage, turns: s.turns, stars: starsOf(s.skeleton, s.coverage),
    learnedTerms: s.learnedTerms, questionsAsked: s.questionsAsked, questionBudget: s.questionBudget,
    transferAsked: s.transferAsked, retakeOf: s.retakeOf, createdAt: s.createdAt, report: s.report, demo: s.demo,
  }
}

export function listConcepts(sessions: Session[]): ConceptSummary[] {
  const map = new Map<string, ConceptSummary>()
  for (const s of sessions) {
    if (!s.turns.length) continue
    const key = conceptKey(s.concept)
    let c = map.get(key)
    if (!c) {
      c = { key, concept: s.concept, sessions: [] }
      map.set(key, c)
    }
    c.sessions.push({
      id: s.id, createdAt: s.createdAt, persona: s.persona, selfRating: s.selfRating, stage: s.stage,
      total: s.report?.total ?? null, measured: s.report?.measured ?? null, verdict: s.report?.verdict ?? null,
    })
  }
  const list = [...map.values()]
  for (const c of list) c.sessions.sort((a, b) => a.createdAt - b.createdAt)
  const last = (c: ConceptSummary) => c.sessions[c.sessions.length - 1].createdAt
  return list.sort((a, b) => last(b) - last(a))
}
