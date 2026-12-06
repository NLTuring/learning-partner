import type {
  Coverage, Issue, IssueStatus, IssueType, Mood, QuestionStyle, Severity, Skeleton, Stage, StudentAction, Turn, TurnKind,
} from '../../../shared/types'
import type { AnalyzerOutput } from '../roles/types'
import { norm, str, verifyQuote } from './util'

const TYPES: IssueType[] = ['skipped_step', 'jargon', 'no_why', 'factual_error', 'confusion', 'misleading_analogy',
  'vague', 'circular', 'no_example', 'missing_point', 'no_boundary']
const STYLES: QuestionStyle[] = ['why_between', 'what_means', 'why', 'example', 'follow_through', 'difference', 'boundary', 'rephrase']
const STATUSES: IssueStatus[] = ['open', 'resolved', 'self_corrected', 'unresolved']
const COV_RANK: Record<Coverage, number> = { missing: 0, partial: 1, covered: 2 }
const SEV_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 }

export const DEFAULT_STYLE: Record<IssueType, QuestionStyle> = {
  skipped_step: 'why_between', jargon: 'what_means', no_why: 'why', factual_error: 'follow_through',
  confusion: 'difference', misleading_analogy: 'follow_through', vague: 'rephrase', circular: 'rephrase',
  no_example: 'example', missing_point: 'why', no_boundary: 'boundary',
}
const ALT_STYLE: Record<QuestionStyle, QuestionStyle> = {
  why_between: 'why', what_means: 'rephrase', why: 'why_between', example: 'follow_through',
  follow_through: 'why', difference: 'example', boundary: 'example', rephrase: 'example',
}

export const MOOD: Record<StudentAction, Mood> = {
  opening: 'curious', invite: 'curious', backchannel: 'listening', ask: 'confused',
  transfer: 'curious', teach_back: 'reciting', end: 'happy',
}
export const NEXT_STAGE: Record<StudentAction, Stage | null> = {
  opening: 'summary', invite: 'explain', backchannel: null, ask: 'probe', transfer: 'probe', teach_back: 'teach_back', end: 'wrap',
}

/** 助教没给出可用的 confusion 时，程序按漏洞类型生成一句小白口吻的困惑。不含答案。 */
export function confusionFor(i: Issue): string {
  const q = `「${i.quote.text}」`
  const m: Record<IssueType, string> = {
    skipped_step: `老师说${q}，我没听懂中间是怎么一步步发生的`,
    jargon: `老师说${q}，里面有个词我听不懂`,
    no_why: `老师说${q}，可是为什么会这样呢`,
    factual_error: `老师说${q}，我顺着想了一下，好像有点对不上`,
    confusion: `老师说${q}，它和别的东西有什么不一样，我分不清`,
    misleading_analogy: `老师打了个比方${q}，我顺着比方往下想，有点想不通`,
    vague: `老师说${q}，具体是怎样的我还是没概念`,
    circular: `老师说${q}，可我还是不知道这个词本身是什么意思`,
    no_example: `老师说${q}，我想象不出来具体是什么样`,
    missing_point: `听完${q}，我感觉好像还少了点什么`,
    no_boundary: `老师说${q}，是不是所有情况都这样呢`,
  }
  return (i.asked > 0 ? '我还是没太明白：' : '') + m[i.type]
}

export interface Merged { issues: Issue[]; coverage: Record<string, Coverage>; learnedTerms: string[]; idMap: Map<string, string> }

/** 合并助教的输出：校验字段和引文；已解决的漏洞不会被改回 open；覆盖度只升不降。 */
export function mergeAnalysis(
  prev: Issue[], out: AnalyzerOutput, turns: Turn[], skeleton: Skeleton,
  coverage: Record<string, Coverage>, learned: string[],
): Merged {
  const issues = prev.map((i) => ({ ...i }))
  const byId = new Map(issues.map((i) => [i.id, i]))
  const idMap = new Map<string, string>()
  let seq = issues.reduce((m, i) => Math.max(m, Number(i.id.replace(/\D/g, '')) || 0), 0)
  const refs = new Set([...skeleton.points, ...skeleton.steps, ...skeleton.misconceptions].map((x) => x.id))
  const summaryTurn = turns.find((t) => t.who === 'user')?.n

  for (const r of Array.isArray(out.issues) ? out.issues : []) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const rid = str(o.id, 20)
    const status = STATUSES.includes(o.status as IssueStatus) ? (o.status as IssueStatus) : undefined
    const existing = rid ? byId.get(rid) : undefined
    if (existing) {
      idMap.set(rid, existing.id)
      if (status && status !== 'open' && existing.status !== 'resolved' && existing.status !== 'self_corrected') existing.status = status
      if (typeof o.askable === 'boolean') existing.askable = o.askable
      continue
    }
    const type = TYPES.includes(o.type as IssueType) ? (o.type as IssueType) : null
    const quote = verifyQuote(o.quote, turns)
    if (!type || !quote) continue
    if ((type === 'missing_point' || type === 'vague') && quote.turn === summaryTurn) continue
    const nq = norm(quote.text)
    const dup = issues.find((i) => i.type === type && i.quote.turn === quote.turn
      && (norm(i.quote.text).includes(nq) || nq.includes(norm(i.quote.text))))
    if (dup) {
      if (rid) idMap.set(rid, dup.id)
      continue
    }
    let id: string
    if (/^I\d+$/.test(rid)) {
      id = rid
      seq = Math.max(seq, Number(rid.slice(1)))
    } else id = `I${++seq}`
    const issue: Issue = {
      id, type, quote,
      severity: (['high', 'medium', 'low'] as const).find((s) => s === o.severity) ?? 'medium',
      confidence: o.confidence === 'low' ? 'low' : 'high',
      points: (Array.isArray(o.points) ? o.points : []).map((p) => str(p, 10)).filter((p) => refs.has(p)),
      note: str(o.note, 300), askable: o.askable !== false, asked: 0,
      status: status === 'resolved' || status === 'self_corrected' ? status : 'open',
    }
    issues.push(issue)
    byId.set(id, issue)
    if (rid) idMap.set(rid, id)
  }
  issues.sort((a, b) => a.quote.turn - b.quote.turn)

  const cov: Record<string, Coverage> = { ...coverage }
  for (const p of skeleton.points) {
    const v = out.coverage?.[p.id]
    if (v && v in COV_RANK && COV_RANK[v] > COV_RANK[cov[p.id] ?? 'missing']) cov[p.id] = v
  }

  const learnedTerms = [...learned]
  const userText = turns.filter((t) => t.who === 'user').map((t) => t.text).join('\n')
  let added = 0
  for (const t of Array.isArray(out.learned_terms_add) ? out.learned_terms_add : []) {
    const s = str(t, 12)
    if (!s || added >= 2 || learnedTerms.includes(s) || learnedTerms.length >= 30 || !explainedIn(s, userText)) continue
    learnedTerms.push(s)
    added++
  }
  return { issues, coverage: cov, learnedTerms, idMap }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 学习者真的解释过这个词：紧跟着"是/就是/指/负责/能……"，或前面有"叫/称为"。只是提到不算。 */
export function explainedIn(term: string, text: string): boolean {
  const t = esc(term)
  return new RegExp(`${t}([^。！？\\n]{0,4}(是|就是|指|叫做|意思|负责|用来)|[，,]?(能|可以))|(叫|叫做|称为)[^，。！？]{0,3}${t}`).test(text)
}

/** 同一个漏洞最多追问 2 次，第 2 次还没补上就标为"未解决"。 */
export function capAsked(issues: Issue[]) {
  for (const i of issues) if (i.status === 'open' && i.asked >= 2) i.status = 'unresolved'
}

export function pickIssue(issues: Issue[], skeleton: Skeleton): Issue | null {
  const core = new Set(skeleton.points.filter((p) => p.level === 'core').map((p) => p.id))
  const isCore = (i: Issue) => i.points.some((p) => core.has(p) || /^[SM]\d/.test(p))
  const cands = issues.filter((i) => i.status === 'open' && i.askable && i.asked < 2)
  cands.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]
    || Number(isCore(b)) - Number(isCore(a)) || a.quote.turn - b.quote.turn)
  return cands[0] ?? null
}

export function styleFor(i: Issue, last: QuestionStyle | null, suggested?: string): QuestionStyle {
  let s = STYLES.includes(suggested as QuestionStyle)
    ? (suggested as QuestionStyle)
    : i.lastStyle ? ALT_STYLE[i.lastStyle] : DEFAULT_STYLE[i.type]
  if (s === last) s = ALT_STYLE[s]
  return s
}

export interface DecideIn {
  stage: Stage; kind: TurnKind; analysis: AnalyzerOutput | null; idMap: Map<string, string>
  issues: Issue[]; skeleton: Skeleton; questionsLeft: number; transferAsked: boolean
  lastStyle: QuestionStyle | null; explainTurns: number; explainChars: number
}
export interface Decision { action: StudentAction; issue?: Issue; style?: QuestionStyle; confusion?: string; transferQuestion?: string }

/** 决定学生下一步做什么。助教只建议问哪个漏洞，阶段推进由程序决定。 */
export function decide(d: DecideIn): Decision {
  if (d.stage === 'summary') return { action: 'invite' }
  if (d.stage === 'teach_back') return { action: 'end' }
  if (d.stage === 'explain' && d.kind !== 'done_explaining' && d.explainTurns < 4 && d.explainChars < 300) {
    return { action: 'backchannel' }
  }
  if (d.stage === 'probe' && d.transferAsked) return { action: 'teach_back' }
  if (d.questionsLeft > 0) {
    const na = d.analysis?.next_action
    let issue: Issue | null = null
    let confusion = ''
    let suggested: string | undefined
    if (na?.type === 'ask' && na.issue_id) {
      const id = d.idMap.get(na.issue_id) ?? na.issue_id
      const i = d.issues.find((x) => x.id === id)
      if (i && i.status === 'open' && i.askable && i.asked < 2) {
        issue = i
        confusion = str(na.confusion, 160)
        suggested = na.question_style
      }
    }
    issue ??= pickIssue(d.issues, d.skeleton)
    if (issue) {
      return { action: 'ask', issue, style: styleFor(issue, d.lastStyle, suggested), confusion: confusion || confusionFor(issue) }
    }
  }
  const tq = d.skeleton.transfer_questions[0]?.q
  if (!d.transferAsked && tq) return { action: 'transfer', transferQuestion: tq }
  return { action: 'teach_back' }
}
