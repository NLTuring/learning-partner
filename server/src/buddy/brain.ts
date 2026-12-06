import type {
  Belief, BeliefState, BeliefView, Brain, Evidence, LessonGraph, Misconception, QuizItem,
} from '../../../shared/buddy'

const DAY = 86400000

/** 记忆保持率：R = exp(-t / S)。t 是距上次复习的天数，S 是稳定性（天）。 */
export const recall = (b: Pick<Belief, 'stability' | 'reviewedAt'>, now: number) =>
  Math.exp(-Math.max(0, now - b.reviewedAt) / DAY / Math.max(b.stability, 0.01))

/** 低于这个保持率，小问就想不起来了。 */
export const FORGET_AT = 0.5
/** 刚学会时的稳定性：大约 1.4 天后降到一半。 */
const S0 = 2
/** 讲得含糊时记得更不牢。 */
const S_VAGUE = 0.7

export const emptyBrain = (now: number): Brain => ({ beliefs: {}, terms: [], sleeps: 0, updatedAt: now })

/** 开课时给小问预装几条典型错误概念。按核心程度挑，最多 n 条。 */
export function seedMisconceptions(brain: Brain, g: LessonGraph, now: number, n = 1): Brain {
  const core = new Set(g.edges.filter((e) => e.level === 'core').map((e) => e.id))
  const pick = [...g.misconceptions].sort((a, b) => Number(core.has(b.edge)) - Number(core.has(a.edge))).slice(0, n)
  const beliefs = { ...brain.beliefs }
  for (const m of pick) {
    beliefs[m.edge] = {
      edge: m.edge, state: 'wrong', stability: 30, learnedAt: now, reviewedAt: now,
      evidence: null, misconception: m.id, wrongText: m.wrong,
    }
  }
  return { ...brain, beliefs, updatedAt: now }
}

/** 分析器从学生的一句话里抽出的说法。 */
export interface Claim { edge: string; state: BeliefState; misconception?: string | null; wrongText?: string | null }

/**
 * 把学生讲的内容写进小问的大脑。
 * - 讲对：变成正确的认识；如果原来是错的，就替换掉（这是"被讲通了"）。
 * - 讲错：变成错误的认识。小问会信老师的话，即使原来是对的也会被带偏。
 * - 含糊：只有原来什么都不知道时才记一个模糊的印象，不会覆盖已有的认识。
 * - 重复讲已经会的：相当于复习一次，记得更牢。
 */
export function teach(brain: Brain, claims: Claim[], ev: Evidence, now: number): { brain: Brain; changed: { edge: string; from: BeliefState | null; to: BeliefState }[] } {
  const beliefs = { ...brain.beliefs }
  const changed: { edge: string; from: BeliefState | null; to: BeliefState }[] = []
  for (const c of claims) {
    const old = beliefs[c.edge]
    const from = old && recall(old, now) >= FORGET_AT ? old.state : null
    if (c.state === 'vague' && from && from !== 'vague') continue
    if (old && old.state === c.state && c.state === 'right') {
      beliefs[c.edge] = review(old, now)
      // 已经忘了的再讲一遍，相当于重新学会
      if (from === null) changed.push({ edge: c.edge, from, to: c.state })
      continue
    }
    beliefs[c.edge] = {
      edge: c.edge, state: c.state, stability: c.state === 'vague' ? S_VAGUE : S0,
      learnedAt: now, reviewedAt: now, evidence: ev,
      misconception: c.state === 'wrong' ? c.misconception ?? null : null,
      wrongText: c.state === 'wrong' ? c.wrongText ?? null : null,
    }
    if (from !== c.state) changed.push({ edge: c.edge, from, to: c.state })
  }
  return { brain: { ...brain, beliefs, updatedAt: now }, changed }
}

/**
 * 复习一次。离上次越久、当时越快要忘，复习后稳定性涨得越多（间隔效应）。
 * 已经忘了的，复习只能恢复到刚学会的水平。
 */
export function review(b: Belief, now: number): Belief {
  const r = recall(b, now)
  if (r < FORGET_AT) return { ...b, stability: Math.max(b.stability, S0), reviewedAt: now }
  const gain = 1 + 1.5 * (1 - r) + 0.3
  return { ...b, stability: Math.min(b.stability * gain, 365), reviewedAt: now }
}

/**
 * 睡一觉：白天学过、现在还记得的会被巩固（睡眠中的记忆重放）；
 * 已经忘掉的保持原样，第二天会显示为"变暗"。最后整体时间前进 hours 小时。
 */
export function sleep(brain: Brain, now: number, hours = 10): { brain: Brain; consolidated: string[]; faded: string[] } {
  const beliefs: Record<string, Belief> = {}
  const consolidated: string[] = []
  for (const [k, b] of Object.entries(brain.beliefs)) {
    const sameDay = now - b.learnedAt < DAY
    if (sameDay && recall(b, now) >= FORGET_AT && b.evidence) {
      beliefs[k] = { ...b, stability: b.stability * 1.8 }
      consolidated.push(k)
    } else beliefs[k] = { ...b }
  }
  // 时间前进：把所有复习时间往前挪，等价于过去了 hours 小时。
  const shift = hours * 3600000
  for (const b of Object.values(beliefs)) {
    b.reviewedAt -= shift
    b.learnedAt -= shift
  }
  const faded = Object.values(beliefs).filter((b) => recall(b, now) < FORGET_AT).map((b) => b.edge)
  return { brain: { ...brain, beliefs, sleeps: brain.sleeps + 1, updatedAt: now }, consolidated, faded }
}

/** 小问此刻想得起来的认识。 */
export function active(brain: Brain, now: number): Belief[] {
  return Object.values(brain.beliefs).filter((b) => recall(b, now) >= FORGET_AT)
}

export function view(brain: Brain, g: LessonGraph, now: number): BeliefView[] {
  const text = new Map(g.edges.map((e) => [e.id, e.text]))
  return Object.values(brain.beliefs).map((b) => {
    const r = recall(b, now)
    return {
      edge: b.edge, state: b.state, recall: Math.round(r * 100) / 100, fading: r < FORGET_AT,
      label: b.state === 'wrong' && b.wrongText ? b.wrongText : text.get(b.edge) ?? b.edge,
    }
  })
}

// ---------- 小测：小问只凭自己的大脑作答 ----------

export type QuizOutcome = 'correct' | 'misconception' | 'unsure' | 'dont_know'
export interface QuizResult {
  item: string; outcome: QuizOutcome; answer: string; correct: boolean
  /** 答错或不会的原因：缺了哪条关系 / 被哪个错误概念带偏。 */
  missing: string[]; wrongBy: string | null
  /** 小问据此作答的那些认识，和学生的哪句话有关。 */
  basedOn: { edge: string; evidence: Evidence | null }[]
}

/**
 * 判定小问会怎么答。规则：
 * 1. 题目需要的某条关系被小问理解错了 → 按错误概念答（题目给了对应的陷阱答案时用它）。
 * 2. 需要的关系全都"记得且正确" → 答对。
 * 3. 有的只是模糊印象 → 选择/判断题会猜（这里按答错处理，并标记"不确定"），简答题说不清。
 * 4. 缺了需要的关系 → 不会。
 */
export function answer(brain: Brain, item: QuizItem, misconceptions: Misconception[], now: number): QuizResult {
  const act = new Map(active(brain, now).map((b) => [b.edge, b]))
  const basedOn = item.needs.filter((e) => act.has(e)).map((e) => ({ edge: e, evidence: act.get(e)!.evidence }))
  for (const e of item.needs) {
    const b = act.get(e)
    if (b?.state !== 'wrong') continue
    const trap = (b.misconception && item.traps[b.misconception]) || Object.values(item.traps)[0] || wrongPick(item)
    return { item: item.id, outcome: 'misconception', answer: trap, correct: false, missing: [], wrongBy: b.misconception ?? e, basedOn }
  }
  const missing = item.needs.filter((e) => !act.has(e))
  if (missing.length) return { item: item.id, outcome: 'dont_know', answer: '', correct: false, missing, wrongBy: null, basedOn }
  const vague = item.needs.filter((e) => act.get(e)!.state === 'vague')
  if (vague.length) {
    return { item: item.id, outcome: 'unsure', answer: item.type === 'short' ? '' : wrongPick(item), correct: false, missing: vague, wrongBy: null, basedOn }
  }
  void misconceptions
  return { item: item.id, outcome: 'correct', answer: item.answer, correct: true, missing: [], wrongBy: null, basedOn }
}

/** 选择题选一个不是正确答案的选项；判断题给相反的判断。 */
function wrongPick(item: QuizItem): string {
  if (item.type === 'judge') return item.answer === '对' ? '错' : '对'
  return item.options.find((o) => o !== item.answer) ?? ''
}

/** 挑小测题：优先考小问已经"学过"的关系，没学过的也考一点，看出漏讲。 */
export function pickQuiz(brain: Brain, g: LessonGraph, n = 3): QuizItem[] {
  const touched = new Set(Object.keys(brain.beliefs))
  const score = (q: QuizItem) => q.needs.filter((e) => touched.has(e)).length / Math.max(q.needs.length, 1)
  return [...g.quiz].sort((a, b) => score(b) - score(a)).slice(0, n)
}
