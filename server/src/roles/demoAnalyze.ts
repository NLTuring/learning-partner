import type { Coverage, Issue, Quote, Skeleton } from '../../../shared/types'
import { confusionFor, pickIssue } from '../core/select'
import { DEMO_SPLITS, findDemoConcept, GENERIC_COVERAGE, genericSkeleton, type DemoConcept, type DemoRule } from './demoData'
import type { AnalyzeCtx, AnalyzerOutput, EvaluateCtx } from './types'

const VAGUE = /反正|差不多|大概就是|之类的|什么的|就那样|总之就是/
const EXAMPLE = /比如|例如|举个例子|好比|就像|像是|打个比方/
const WHY = /因为|所以|为了|导致|于是|因此|这样就|才能|原因/
const UNSURE = /不确定|不知道|不太清楚|忘了|记不清/
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const explained = (t: string, text: string) =>
  new RegExp(`${esc(t)}.{0,3}(是|就是|指|意思|也就是|叫做|能|可以|负责|用来)`).test(text)

export function demoSkeleton(concept: string, depthLabel: string): Skeleton {
  for (const [re, split] of DEMO_SPLITS) {
    if (re.test(concept.trim())) return { ...genericSkeleton(concept, depthLabel), split_suggestion: split }
  }
  return findDemoConcept(concept)?.skeleton ?? genericSkeleton(concept, depthLabel)
}

/** 取包含 re 的那一句作为引文，保证是原话的子串。 */
export function sentenceWith(text: string, re?: RegExp): string {
  const parts = text.split(/(?<=[。！？!?；;\n])/).map((s) => s.trim()).filter(Boolean)
  const hit = (re && parts.find((p) => re.test(p))) || parts[0] || text
  return hit.slice(0, 40)
}

export const ruleOf = (c: DemoConcept | null, i: Issue): DemoRule | undefined =>
  c?.rules.find((r) => r.type === i.type && r.note === i.note)
const termOf = (i: Issue) => i.note.match(/「(.+?)」/)?.[1]

export function demoAnalyze(ctx: AnalyzeCtx): AnalyzerOutput {
  const c = findDemoConcept(ctx.concept)
  const user = ctx.turns.filter((t) => t.who === 'user')
  const last = user[user.length - 1]
  const all = user.map((t) => t.text).join('\n')
  const issues: Issue[] = ctx.issues.map((i) => ({ ...i }))
  let seq = issues.reduce((m, i) => Math.max(m, Number(i.id.slice(1)) || 0), 0)
  type New = Pick<Issue, 'type' | 'severity' | 'points' | 'quote' | 'note'>
  const add = (p: New) => issues.push({ ...p, id: `I${++seq}`, asked: 0, status: 'open', askable: true, confidence: 'high' })
  const has = (type: string, n?: number) => issues.some((i) => i.type === type && (n == null || i.quote.turn === n))
  const q = (re?: RegExp): Quote => ({ turn: last.n, text: sentenceWith(last.text, re) })

  const cur = issues.find((i) => i.id === ctx.currentIssueId && i.status === 'open')
  if (cur && last && last.kind !== 'dont_know') {
    const rule = ruleOf(c, cur)
    const ok = rule ? rule.resolve.test(last.text) : last.text.length >= (cur.type === 'jargon' || cur.type === 'no_example' ? 8 : 18)
    if (ok) cur.status = cur.type === 'factual_error' ? 'self_corrected' : 'resolved'
  }

  if (last) {
    for (const r of c?.rules ?? []) {
      if (!r.match.test(last.text) || issues.some((i) => ruleOf(c, i) === r)) continue
      if (r.unless?.test(r.type === 'skipped_step' ? all : last.text)) continue
      add({ type: r.type, severity: r.severity, points: r.points, quote: q(r.match), note: r.note })
    }
    let used = false
    const g = (cond: boolean, p: () => New) => {
      if (!used && cond) {
        add(p())
        used = true
      }
    }
    g(VAGUE.test(last.text) && !has('vague', last.n), () => ({ type: 'vague', severity: 'medium', points: [], quote: q(VAGUE), note: '含糊带过，没说清具体是怎样' }))
    const words = [...last.text.matchAll(/[「“"]([^」”"]{2,8})[」”"]|\b([A-Za-z][A-Za-z0-9+]{1,9})\b/g)].map((m) => m[1] ?? m[2])
    const term = [...(c?.terms ?? []), ...words].find((t) => t && last.text.includes(t) && !/^(ok|ai|app)$/i.test(t)
      && !ctx.learnedTerms.includes(t) && !explained(t, all) && !issues.some((i) => i.type === 'jargon' && termOf(i) === t))
    g(!!term, () => ({ type: 'jargon', severity: 'medium', points: [], quote: q(new RegExp(esc(term!))), note: `用了术语「${term}」，没有解释` }))
    const subst = user.slice(1)
    const usedQuotes = new Set(issues.map((i) => i.quote.text))
    g(subst.length >= 2 && subst.reduce((a, t) => a + t.text.length, 0) >= 80 && !EXAMPLE.test(all) && !has('no_example'), () => {
      const cands = [...subst].sort((a, b) => b.text.length - a.text.length)
      const t = cands.find((x) => !usedQuotes.has(sentenceWith(x.text))) ?? last
      return { type: 'no_example', severity: 'medium', points: [], quote: { turn: t.n, text: sentenceWith(t.text) }, note: '全程没有具体例子' }
    })
    g(last.n !== user[0].n && last.text.length >= 15 && !WHY.test(all) && !has('no_why') && !has('factual_error', last.n),
      () => ({ type: 'no_why', severity: 'low', points: [], quote: q(), note: '只说了是什么，没说为什么' }))
  }

  const coverage: Record<string, Coverage> = {}
  const covRe = c?.coverage ?? GENERIC_COVERAGE
  for (const p of ctx.skeleton.points) {
    const re = covRe[p.id]
    if (!re) continue
    const hits = user.filter((t) => re.test(t.text))
    coverage[p.id] = hits.some((t) => t.n !== user[0]?.n) ? 'covered' : hits.length ? 'partial' : 'missing'
  }
  const learned = [...new Set([...(c?.terms ?? []), ...issues.filter((i) => i.type === 'jargon').map((i) => termOf(i) ?? '')])]
    .filter((t) => t && all.includes(t) && !ctx.learnedTerms.includes(t) && explained(t, all))

  let next: AnalyzerOutput['next_action'] = null
  const pick = ctx.questionsLeft > 0 ? pickIssue(issues, ctx.skeleton) : null
  if (pick) {
    const rule = ruleOf(c, pick)
    const term = pick.type === 'jargon' ? termOf(pick) : undefined
    next = {
      type: 'ask', issue_id: pick.id,
      confusion: rule?.probe && pick.asked === 0 ? `@@${rule.probe}` : term && pick.asked === 0 ? `老师说的「${term}」是什么意思，我听不懂` : confusionFor(pick),
    }
  }
  return { issues, coverage, learned_terms_add: learned, next_action: next }
}

export function demoEvaluate(ctx: EvaluateCtx): unknown {
  const c = findDemoConcept(ctx.concept)
  const user = ctx.turns.filter((t) => t.who === 'user')
  const of = (...types: string[]) => ctx.issues.filter((i) => types.includes(i.type))
  const done = (i: Issue) => i.status === 'resolved' || i.status === 'self_corrected'
  const errs = of('factual_error', 'confusion', 'misleading_analogy')
  const open = errs.filter((i) => !done(i))
  const fixed = errs.filter(done)
  const skips = of('skipped_step', 'no_why').filter((i) => !(done(i) && i.asked === 0))
  const unclear = of('vague', 'circular', 'jargon', 'no_example').filter((i) => !done(i))
  const missing = ctx.skeleton.points.filter((p) => (ctx.coverage[p.id] ?? 'missing') === 'missing' && !ctx.outOfScope.includes(p.text))
  const coreMissing = missing.filter((p) => p.level === 'core').length
  const topicOf = (q: string) =>
    q.match(/「(.+?)」/)?.[1] ?? q.match(/你说(.+?)[，,]/)?.[1] ?? q.replace(/[？?].*$/, '').slice(-16)
  const gaps = user.filter((t) => UNSURE.test(t.text)).slice(0, 3).map((t) => ({
    quote: { turn: t.n, text: sentenceWith(t.text, UNSURE) },
    topic: topicOf(ctx.turns.find((x) => x.n === t.n - 1)?.text ?? '') || ctx.concept,
  }))
  const strengths: { quote: Quote; why: string }[] = []
  for (const i of ctx.issues.filter((x) => x.asked > 0 && done(x))) {
    const r = ruleOf(c, i)
    const t = r && user.find((u) => u.n > i.quote.turn && r.resolve.test(u.text))
    if (t) strengths.push({ quote: { turn: t.n, text: sentenceWith(t.text, r.resolve) }, why: '被追问后马上补上了关键的一步' })
  }
  for (const t of user.slice(1)) {
    if (strengths.length >= 3) break
    if (EXAMPLE.test(t.text)) strengths.push({ quote: { turn: t.n, text: sentenceWith(t.text, EXAMPLE) }, why: '举了具体的例子，小白更容易想象' })
    else if (WHY.test(t.text) && t.text.length >= 12) strengths.push({ quote: { turn: t.n, text: sentenceWith(t.text, WHY) }, why: '讲了原因，不只是结论' })
  }
  const asked = ctx.issues.filter((i) => i.asked > 0)
  const ratio = asked.length ? asked.filter(done).length / asked.length : -1
  const usedExample = EXAMPLE.test(user.map((t) => t.text).join(''))
  const lv = (x: number) => ({ level: x, reason: '' })
  const dims = {
    accuracy: { ...lv(open.filter((i) => i.severity === 'high').length >= 2 ? 1 : open.length ? 2 : fixed.length ? 3 : 4), reason: open.length ? `有 ${open.length} 处讲错，追问后没改正` : fixed.length ? '讲错过，但被追问后改正了' : '没发现讲错的地方' },
    completeness: { ...lv(coreMissing >= 2 ? 2 : coreMissing === 1 ? 3 : 4), reason: coreMissing ? `有 ${coreMissing} 个核心要点没讲到` : '核心要点都讲到了' },
    coherence: { ...lv(skips.some((i) => !done(i)) ? 2 : skips.length ? 3 : 4), reason: skips.length ? (skips.some((i) => !done(i)) ? '有跳步，追问后还没补上' : '有跳步，被追问后补上了') : '步骤接得上' },
    accessibility: { ...lv(unclear.length >= 3 ? 2 : unclear.length ? 3 : 4), reason: unclear.length ? `有 ${unclear.length} 处术语或说法不够清楚` : '小白基本能听懂' },
    examples: { ...lv(usedExample ? 3 : user.length >= 4 ? 2 : 1), reason: usedExample ? '有例子或比方' : '没有具体例子' },
    responsiveness: ratio < 0 ? { level: null, reason: '这次没有追问' } : { ...lv(ratio >= 0.99 ? 4 : ratio >= 0.5 ? 3 : ratio > 0 ? 2 : 1), reason: `追问 ${asked.length} 次，答上 ${asked.filter(done).length} 次` },
  }
  const good = strengths.length ? '有讲得好的地方' : ''
  const bad = open.length ? '有讲错的地方没改正' : skips.some((i) => !done(i)) ? '有步骤跳过了' : coreMissing ? '漏讲了核心要点' : unclear.length ? '个别地方没讲清' : ''
  return {
    verdict: bad ? `${[good, bad].filter(Boolean).join('，但')}。` : '讲得很顺，没发现明显问题。',
    dimensions: dims,
    errors: open.map((i) => ({ quote: i.quote, problem: i.note, correction: ruleOf(c, i)?.correction ?? '请对照资料核实这一句', basis: '通用知识', severity: i.severity, confidence: 'high' })),
    self_corrected: fixed.map((i) => ({ quote: i.quote, note: '被追问后改正了' })),
    skipped_steps: skips.map((i) => {
      const r = ruleOf(c, i)
      return { quote: i.quote, from: r?.from ?? '说出结论', to: r?.to ?? '为什么会这样', missing: r?.missing ?? '中间的原因和过程', where_novice_stuck: '小白不知道中间发生了什么', filled_after_question: done(i) }
    }),
    unclear: unclear.map((i) => ({ quote: i.quote, problem: i.note, suggestion: i.type === 'no_example' ? '举一个生活里的例子' : i.type === 'jargon' ? `先用大白话解释「${termOf(i)}」` : '把这句话说具体：谁、做了什么、结果怎样' })),
    missing: missing.map((p) => ({ point: p.id, severity: p.level === 'core' ? 'medium' : 'low' })),
    gaps, strengths: strengths.slice(0, 4),
    next_steps: [open.length ? '回看资料里讲错的那一部分' : skips.length ? '把跳过的那一步拆开，慢慢讲一遍' : '换"较真同学"再讲一次，挑战一下', '做一次 5 分钟复讲，只讲薄弱点'],
    review_card: open[0] ? { front: `「${open[0].quote.text}」这句话对吗？`, back: ruleOf(c, open[0])?.correction ?? '对照资料核实' }
      : { front: `用一句话说说：${ctx.concept}是什么？`, back: ctx.skeleton.definition },
    notes: ['演示模式：这份报告由简单规则生成，只用来体验流程。在 .env 里配置大模型后才是真正的评审。'],
  }
}
