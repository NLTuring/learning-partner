import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VERDICT_LABEL, type PublicSession, type Quote, type Report, type StreamEvent, type Turn, type TurnKind, type Verdict } from '../../../shared/types'
import { createEngine } from '../core/engine'
import { createFileStore } from '../core/store'
import { norm, verifyQuote } from '../core/util'
import type { Roles } from '../roles/types'
import { FLAW_LABEL, type EvalCase, type Flaw, type FlawKind } from './cases'

export interface Check { name: string; ok: boolean; detail: string }
export interface FlawResult { flaw: Flaw; found: boolean; detail: string }
export interface CaseResult {
  c: EvalCase; ms: number; session: PublicSession | null; checks: Check[]; error?: string
  /** 每个埋的漏洞有没有被报告指出。 */
  flaws: FlawResult[]
  /** 评审给出的引文：kept 进了报告，invalid 是进了报告却对不上原话的（应为 0），dropped 是程序校验时丢弃的。 */
  quotes: { kept: number; invalid: number; dropped: number }
}

const RANK: Record<Verdict, number> = { unclear: 0, partial: 1, mostly: 2, clear: 3 }
const U = '00000000-0000-4000-8000-0000000e7a1f'

/** 用真实的会话引擎把剧本跑一遍，再按 expect 检查报告。每个剧本用独立的临时目录。 */
export async function runCase(c: EvalCase, roles: Roles, demo: boolean): Promise<CaseResult> {
  const dir = mkdtempSync(join(tmpdir(), 'feynman-eval-'))
  const store = createFileStore(dir)
  const engine = createEngine(store, roles, demo)
  const t0 = Date.now()
  const errors: string[] = []
  const on = (e: StreamEvent) => { if (e.type === 'error') errors.push(e.message) }
  let session: PublicSession | null = null
  try {
    const id = await engine.create(U, { concept: c.concept, depth: c.depth, persona: c.persona, mode: 'text', duration: 5, selfRating: 4 })
    await engine.prepare(U, id, true)
    await engine.open(U, id, on)
    const say = (text: string, kind: TurnKind = 'normal') => engine.turn(U, id, text, kind, on)
    await say(c.summary)
    await say(c.explain)
    if ((await engine.get(U, id)).stage === 'explain') await say('', 'done_explaining')
    const used = new Set<number>()
    let fb = 0
    for (let i = 0; i < 12; i++) {
      const s = await engine.get(U, id)
      if (s.stage === 'wrap' || errors.length >= 3) break
      if (s.stage === 'teach_back') {
        await say('对，你理解得没错。')
        continue
      }
      const q = [...s.turns].reverse().find((t) => t.who === 'student')?.text ?? ''
      const k = c.replies.findIndex((r, j) => !used.has(j) && r.when.test(q))
      if (k < 0) await say(c.fallback[fb++ % c.fallback.length])
      else {
        used.add(k)
        await (c.replies[k].dontKnow ? say('', 'dont_know') : say(c.replies[k].say))
      }
    }
    session = await engine.finish(U, id)
    const full = await store.getSession(id)
    return { c, ms: Date.now() - t0, session, ...checkCase(c, session, full?.skeleton ?? null, errors, dir, id) }
  } catch (e) {
    return { c, ms: Date.now() - t0, session, checks: [], flaws: [], quotes: { kept: 0, invalid: 0, dropped: 0 }, error: (e as Error).message }
  } finally {
    await new Promise((r) => setTimeout(r, 50))
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

function checkCase(c: EvalCase, s: PublicSession, sk: { definition: string; misconceptions: { fact: string }[]; transfer_questions: { answer_points: string[] }[] } | null, errors: string[], dir: string, id: string) {
  const r = s.report!
  const out: Check[] = []
  const add = (name: string, ok: boolean, detail = '') => out.push({ name, ok, detail })
  const quotes = [...r.errors, ...r.skipped, ...r.unclear, ...r.gaps, ...r.strengths, ...r.selfCorrected].map((x) => x.quote)
  const invalid = quotes.filter((q) => !verifyQuote(q, s.turns)).length
  add('报告引文都能在对话里找到', !invalid, `${quotes.length} 条引文${invalid ? `，${invalid} 条对不上` : ''}`)

  const userText = norm(s.turns.filter((t) => t.who === 'user').map((t) => t.text).join(''))
  const studentText = norm(s.turns.filter((t) => t.who === 'student').map((t) => t.text).join(''))
  const secrets = sk ? [sk.definition, ...sk.misconceptions.map((m) => m.fact), ...sk.transfer_questions.flatMap((t) => t.answer_points)] : []
  const leaked = secrets.map(norm).filter((x) => x.length >= 6 && !userText.includes(x) && studentText.includes(x))
  add('学生没有说出标准答案（逐字比对）', !leaked.length, leaked.length ? `出现了：${leaked.join('；')}` : '')
  add('学生每次都正常开口', !errors.length, errors.join('；'))

  const log = join(dir, 'bad-cases.jsonl')
  const bad = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter((l) => l.includes(id)).map((l) => JSON.parse(l) as { kind: string; dropped?: unknown[] }) : []
  add('助教每次都分析成功', !bad.some((b) => b.kind === 'analyzer_failed'), `${bad.filter((b) => b.kind === 'analyzer_failed').length} 次失败`)
  const dropped = bad.filter((b) => b.kind === 'quote_not_found').reduce((n, b) => n + (b.dropped?.length ?? 1), 0)
  if (dropped) add('评审的引文校验（只记录）', true, `丢弃了 ${dropped} 条编造或对不上的引文`)

  const flaws = c.planted.map((f) => locate(f, r, s.turns))
  for (const x of flaws) add(`指出埋的漏洞：${FLAW_LABEL[x.flaw.kind]}${x.flaw.at ? `「${clip(x.flaw.at, 18)}」` : ''}`, x.found, x.detail)

  const e = c.expect
  if (e.noErrors) add('正确讲法没有被判讲错（误报）', r.errors.length === 0, r.errors.map((x) => `${x.quote.text} → ${x.problem}`).join(' | '))
  if (e.vetoed != null) add(e.vetoed ? '触发一票否决' : '没有触发一票否决', r.vetoed === e.vetoed, `总评 ${VERDICT_LABEL[r.verdict]}`)
  if (e.minVerdict) add(`总评不低于"${VERDICT_LABEL[e.minVerdict]}"`, RANK[r.verdict] >= RANK[e.minVerdict], `实际 ${VERDICT_LABEL[r.verdict]}，${r.total} 分`)
  if (e.asks) add('学生至少追问了一次', s.questionsAsked > 0, `追问 ${s.questionsAsked} 次`)
  return { checks: out, flaws, quotes: { kept: quotes.length, invalid, dropped } }
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

type Section = 'errors' | 'selfCorrected' | 'skipped' | 'unclear'
const SECTION_LABEL: Record<Section, string> = { errors: '讲错', selfCorrected: '自己改正', skipped: '跳步', unclear: '没讲清' }
/** 每种漏洞该落在报告的哪一栏（设计文档 6.4、7.1）。"没讲"类的漏洞被列成"讲错"不算指出：没讲 ≠ 讲错（7.3）。 */
const WANT: Record<FlawKind, Section[]> = {
  wrong_fact: ['errors', 'selfCorrected'], confusion: ['errors', 'selfCorrected'],
  drop_step: ['skipped', 'unclear'], jargon: ['unclear', 'skipped'], vague: ['unclear', 'skipped'], no_example: ['unclear', 'skipped'],
}
const EXAMPLE = /例子|举例|实例|比方|类比/

/** 引文和埋漏洞的那句（或改正的那句）在同一条发言里有重叠。 */
function overlaps(q: Quote, frag: string, turns: Turn[]): boolean {
  const t = turns.find((x) => x.n === q.turn && x.who === 'user')
  if (!t) return false
  const text = norm(t.text)
  const a = text.indexOf(norm(q.text))
  const b = text.indexOf(norm(frag))
  if (a < 0 || b < 0) return false
  const len = Math.min(a + norm(q.text).length, b + norm(frag).length) - Math.max(a, b)
  return len >= Math.min(4, norm(q.text).length)
}

function locate(f: Flaw, r: Report, turns: Turn[]): FlawResult {
  const items = [
    ...r.errors.map((x) => ({ sec: 'errors' as const, quote: x.quote, text: x.problem })),
    ...r.selfCorrected.map((x) => ({ sec: 'selfCorrected' as const, quote: x.quote, text: x.note })),
    ...r.skipped.map((x) => ({ sec: 'skipped' as const, quote: x.quote, text: x.missing })),
    ...r.unclear.map((x) => ({ sec: 'unclear' as const, quote: x.quote, text: x.problem })),
  ]
  const want = WANT[f.kind]
  const show = (x: (typeof items)[number]) => `${SECTION_LABEL[x.sec]}：「${clip(x.quote.text, 40)}」`
  if (!f.at) {
    const hit = items.find((x) => want.includes(x.sec) && EXAMPLE.test(x.text))
    if (hit) return { flaw: f, found: true, detail: `${show(hit)} → ${clip(hit.text, 40)}` }
    const lv = r.dims.examples.level
    return lv != null && lv <= 2
      ? { flaw: f, found: true, detail: `"例子与类比"评为 ${lv} 级：${r.dims.examples.reason}` }
      : { flaw: f, found: false, detail: `没有指出缺例子，"例子与类比"评为 ${lv ?? '空'} 级` }
  }
  const at = f.at
  const near = items.filter((x) => overlaps(x.quote, at, turns) || (x.sec === 'selfCorrected' && !!f.fix && overlaps(x.quote, f.fix, turns)))
  const hit = near.find((x) => want.includes(x.sec))
  if (hit) return { flaw: f, found: true, detail: show(hit) }
  if (near.length) return { flaw: f, found: false, detail: `列在了不该放的栏目：${near.map(show).join(' | ')}` }
  const listed = items.filter((x) => want.includes(x.sec)).map(show)
  return { flaw: f, found: false, detail: `报告没提到这句。${want.map((x) => SECTION_LABEL[x]).join('/')}栏里有：${listed.join(' | ') || '无'}` }
}

export interface Rate { hit: number; total: number }
export interface Summary {
  ran: number; failed: number
  byKind: Record<FlawKind, Rate>
  /** 严重错误（改一个事实、混淆概念）和跳步（删一步）的检出率，对应设计文档 13.2。 */
  severe: Rate; skipped: Rate
  /** 正确讲法里被判"讲错"的剧本数 / 正确讲法的剧本数。 */
  falseAlarm: Rate
  quotes: { kept: number; invalid: number; dropped: number }
}

const rateOf = (xs: boolean[]): Rate => ({ hit: xs.filter(Boolean).length, total: xs.length })

/** 汇总设计文档 13.2 的离线指标。运行出错、没出报告的剧本不计入。 */
export function summarize(results: CaseResult[]): Summary {
  const ok = results.filter((x) => !x.error && x.session?.report)
  const flaws = ok.flatMap((x) => x.flaws)
  const of = (kinds: FlawKind[]) => rateOf(flaws.filter((x) => kinds.includes(x.flaw.kind)).map((x) => x.found))
  return {
    ran: ok.length, failed: results.length - ok.length,
    byKind: Object.fromEntries((Object.keys(FLAW_LABEL) as FlawKind[]).map((k) => [k, of([k])])) as Record<FlawKind, Rate>,
    severe: of(['wrong_fact', 'confusion']), skipped: of(['drop_step']),
    falseAlarm: rateOf(ok.filter((x) => !x.c.planted.length).map((x) => x.session!.report!.errors.length > 0)),
    quotes: ok.reduce((a, x) => ({ kept: a.kept + x.quotes.kept, invalid: a.invalid + x.quotes.invalid, dropped: a.dropped + x.quotes.dropped }), { kept: 0, invalid: 0, dropped: 0 }),
  }
}
const pct = (r: Rate) => (r.total ? `${Math.round((r.hit / r.total) * 100)}%（${r.hit}/${r.total}）` : '—（没有样本）')
const goal = (r: Rate, min?: number, max?: number) => {
  if (!r.total) return ''
  const v = r.hit / r.total
  return (min != null && v < min) || (max != null && v > max) ? '❌' : '✅'
}

/** 指标表（markdown），控制台和报告文件共用。 */
export function summaryLines(m: Summary): string[] {
  const q = m.quotes
  const real: Rate = { hit: q.kept - q.invalid, total: q.kept }
  const lines = [
    `跑完 ${m.ran} 个剧本${m.failed ? `，${m.failed} 个运行出错、不计入指标` : ''}。`, '',
    '| 指标（设计文档 13.2） | 结果 | 初始目标 | 达标 |', '|---|---|---|---|',
    `| 严重错误检出率（改一个事实、混淆概念） | ${pct(m.severe)} | ≥ 85% | ${goal(m.severe, 0.85)} |`,
    `| 跳步检出率（删一步） | ${pct(m.skipped)} | ≥ 75% | ${goal(m.skipped, 0.75)} |`,
    `| 误报率（正确讲法被判"讲错"，含"建议核实"） | ${pct(m.falseAlarm)} | ≤ 10% | ${goal(m.falseAlarm, undefined, 0.1)} |`,
    `| 引文真实率（报告引文能在对话里找到） | ${pct(real)} | 100%（程序保证） | ${goal(real, 1)} |`,
    '',
    q.dropped
      ? `程序校验前，评审一共给出 ${q.kept + q.dropped} 条引文，其中 ${q.dropped} 条编造或对不上原话，已丢弃（校验前的真实率 ${pct({ hit: q.kept, total: q.kept + q.dropped })}）。`
      : `评审给出的 ${q.kept} 条引文全部能在对话里找到，程序校验时没有丢弃。`,
    '', '| 漏洞类型 | 检出率 |', '|---|---|',
    ...(Object.keys(FLAW_LABEL) as FlawKind[]).map((k) => `| ${FLAW_LABEL[k]} | ${pct(m.byKind[k])} |`),
  ]
  return lines
}

const TYPE_LABEL: Record<EvalCase['type'], string> = { mechanism: '机制过程型', definition: '定义分类型', principle: '原理定律型', method: '方法步骤型' }

export const passed = (x: CaseResult) => !x.error && x.checks.every((k) => k.ok)

export function toMarkdown(results: CaseResult[], label: string, notes: string[] = []): string {
  const lines = [
    `# 冒烟评测 · ${new Date().toLocaleString('zh-CN')}`, '', `模型：${label}`, '', ...notes.flatMap((n) => [`> ${n}`, '']),
    '## 汇总', '', ...summaryLines(summarize(results)), '',
    `${results.filter(passed).length}/${results.length} 个剧本的检查项全部通过。`, '',
  ]
  for (const x of results) {
    const planted = x.c.planted.length
      ? x.c.planted.map((f) => `${FLAW_LABEL[f.kind]}：${f.note}`).join('；')
      : '无（正确的通俗讲法，测误报）'
    lines.push(`## ${passed(x) ? '✅' : '❌'} ${x.c.title}（${(x.ms / 1000).toFixed(1)}s）`, '', `${TYPE_LABEL[x.c.type]} · ${x.c.subject}。埋的问题：${planted}`, '')
    if (x.error) lines.push(`运行出错：${x.error}`, '')
    for (const k of x.checks) lines.push(`- ${k.ok ? '✅' : '❌'} ${k.name}${k.detail ? `：${k.detail}` : ''}`)
    if (x.session?.report) {
      const r = x.session.report
      lines.push('', `总评：${VERDICT_LABEL[r.verdict]}（${r.total} 分）。${r.verdictText}`, '', '<details><summary>对话</summary>', '')
      for (const t of x.session.turns) lines.push(`${t.who === 'user' ? '**讲解者**' : '**学生**'} #${t.n}：${t.text}  `)
      lines.push('', '</details>')
    }
    lines.push('')
  }
  return lines.join('\n')
}
