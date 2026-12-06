import type { HintLevel, LearnerModel, LessonGraph, Mastery } from '../../../shared/buddy'
import { recall } from './brain'

const DAY = 86400000
const PRIOR = 0.3

export const emptyLearner = (now: number): LearnerModel => ({ mastery: {}, updatedAt: now })

const get = (m: LearnerModel, edge: string, now: number): Mastery =>
  m.mastery[edge] ?? { edge, p: PRIOR, asked: 0, wrong: 0, stability: 1, reviewedAt: now, lastStuck: null }

/**
 * 阿博对"你懂不懂这条关系"的估计。用简化的贝叶斯知识追踪：
 * 观察到一次表现，按"会的人做对的概率 / 不会的人蒙对的概率"更新掌握概率。
 */
const SLIP = 0.1
const GUESS = 0.2
const LEARN = 0.15

export type Observation =
  | { kind: 'taught_right' }   // 你给小问讲对了
  | { kind: 'taught_wrong'; what: string }
  | { kind: 'taught_vague' }
  | { kind: 'asked'; what: string } // 你来问阿博
  | { kind: 'quiz'; correct: boolean } // 小问凭你讲的做题

export function observe(m: LearnerModel, edge: string, o: Observation, now: number): LearnerModel {
  const cur = get(m, edge, now)
  let p = cur.p
  const correct = o.kind === 'taught_right' || (o.kind === 'quiz' && o.correct)
  const wrong = o.kind === 'taught_wrong' || (o.kind === 'quiz' && !o.correct)
  if (correct) p = (p * (1 - SLIP)) / (p * (1 - SLIP) + (1 - p) * GUESS)
  else if (wrong) p = (p * SLIP) / (p * SLIP + (1 - p) * (1 - GUESS))
  else if (o.kind === 'taught_vague') p = p * 0.85
  else if (o.kind === 'asked') p = p * 0.7
  // 每次练习本身也有学会的机会
  p = p + (1 - p) * LEARN
  const r = recall(cur, now)
  const next: Mastery = {
    ...cur, p: Math.min(0.99, Math.max(0.01, p)),
    asked: cur.asked + (o.kind === 'asked' ? 1 : 0),
    wrong: cur.wrong + (wrong ? 1 : 0),
    stability: correct ? Math.min(cur.stability * (1.3 + 1.5 * (1 - r)), 365) : wrong ? Math.max(0.5, cur.stability * 0.5) : cur.stability,
    reviewedAt: now,
    lastStuck: o.kind === 'asked' || o.kind === 'taught_wrong' ? o.what.slice(0, 120) : cur.lastStuck,
  }
  return { mastery: { ...m.mastery, [edge]: next }, updatedAt: now }
}

/** 现在的掌握程度：掌握概率乘以记忆保持率。 */
export const level = (ms: Mastery, now: number) => ms.p * recall(ms, now)

/**
 * 阿博从第几级提示开始：越不会，提示越直接；问得越多，也越往下走一级。
 * 最近发展区的意思是：给刚好够你自己想出来的那一点帮助。
 */
export function startLevel(m: LearnerModel, edges: string[], askedThisTurn: number, now: number): HintLevel {
  // 还没观察过的知识点：先从反问开始，看看他自己能不能想到。
  const seen = edges.map((e) => m.mastery[e]).filter((x): x is Mastery => !!x)
  const lv = seen.length ? Math.min(...seen.map((x) => level(x, now))) : 1
  const base = lv >= 0.5 ? 1 : 2
  return Math.min(4, base + askedThisTurn) as HintLevel
}

/** 薄弱点：按"讲错次数 + 求助次数 + 掌握低"排序。 */
export function weakPoints(m: LearnerModel, g: LessonGraph, now: number, n = 5) {
  const text = new Map(g.edges.map((e) => [e.id, e.text]))
  return Object.values(m.mastery)
    .filter((ms) => text.has(ms.edge))
    .map((ms) => ({ edge: ms.edge, text: text.get(ms.edge)!, level: level(ms, now), asked: ms.asked, wrong: ms.wrong, lastStuck: ms.lastStuck }))
    .filter((w) => w.level < 0.7 || w.wrong > 0)
    .sort((a, b) => a.level - b.level || b.wrong - a.wrong)
    .slice(0, n)
}

/** 什么时候该复习：保持率降到 0.7 时。返回毫秒时间戳。 */
export const dueAt = (ms: Mastery) => ms.reviewedAt + -Math.log(0.7) * ms.stability * DAY
