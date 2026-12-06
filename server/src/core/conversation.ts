import {
  DEPTH_LABEL, QUESTION_BUDGET, type CreateSessionBody, type Issue, type PrepareResult, type Skeleton, type Turn, type TurnKind,
} from '../../../shared/types'
import { PROMPT_VERSION } from '../roles/prompts'
import type { AnalyzerOutput } from '../roles/types'
import { carryOverFrom } from './dispute'
import { chunkMaterial, formatChunks } from './material'
import { capAsked, confusionFor, decide, mergeAnalysis, NEXT_STAGE, type Decision } from './select'
import { normalizeSkeleton } from './skeleton'
import { starsOf } from './sessionView'
import { skeletonKey, type Session } from './store'
import { locked, materialFor, own, speak, type Ctx, type Emit } from './context'
import { HttpError, newId, withTimeout } from './util'

async function buildSkeleton(ctx: Ctx, s: Session): Promise<Skeleton> {
  const key = `${ctx.demo ? 'demo' : PROMPT_VERSION}-${skeletonKey(s.concept, s.depth, s.material)}`
  const cached = await ctx.store.getSkeleton(key)
  if (cached) return cached
  let last: unknown
  for (let i = 0; i < 2; i++) {
    try {
      const raw = await withTimeout(ctx.roles.buildSkeleton({
        concept: s.concept, depth: s.depth, duration: s.duration,
        material: s.material ? formatChunks(chunkMaterial(s.material)) : '',
      }), 320000, '备课')
      const sk = normalizeSkeleton(raw, s.concept, DEPTH_LABEL[s.depth])
      await ctx.store.putSkeleton(key, sk)
      return sk
    } catch (e) {
      last = e
    }
  }
  throw last
}

function startSkeleton(ctx: Ctx, s: Session) {
  const task = buildSkeleton(ctx, s)
  ctx.skeletonTasks.set(s.id, task)
  task.catch(() => {}).finally(() => ctx.skeletonTasks.delete(s.id))
}

export async function createSession(ctx: Ctx, userId: string, b: CreateSessionBody): Promise<string> {
  const concept = b.concept.trim()
  if (!concept) throw new HttpError(400, '请先写下要讲的概念')
  const prev = b.retakeOf ? await own(ctx, userId, b.retakeOf) : null
  if (prev && !prev.report) throw new HttpError(409, '上一次讲解还没有报告')
  const s: Session = {
    id: newId(), userId, createdAt: Date.now(), promptVersion: PROMPT_VERSION, demo: ctx.demo,
    concept: prev?.concept ?? concept, material: prev?.material ?? (b.material ?? '').trim(),
    depth: prev?.depth ?? b.depth, persona: b.persona, mode: b.mode,
    duration: prev ? 5 : b.duration, selfRating: b.selfRating,
    stage: 'preparing', turns: [], skeleton: null, issues: [], coverage: {}, learnedTerms: prev ? [...prev.learnedTerms] : [],
    questionBudget: QUESTION_BUDGET[prev ? 5 : b.duration], questionsAsked: 0, transferAsked: false, explainTurns: 0,
    lastStyle: null, currentIssueId: null, retakeOf: prev?.id ?? null, carryOver: prev ? carryOverFrom(prev.report!) : [],
    hints: [], report: null,
  }
  await ctx.store.saveSession(s)
  startSkeleton(ctx, s)
  return s.id
}

export async function prepareSession(ctx: Ctx, userId: string, id: string, force: boolean): Promise<PrepareResult> {
  const s = await own(ctx, userId, id)
  if (s.stage !== 'preparing' && s.stage !== 'failed') return { status: 'ready' }
  if (!ctx.skeletonTasks.has(id)) startSkeleton(ctx, s)
  let sk: Skeleton
  try {
    sk = await ctx.skeletonTasks.get(id)!
  } catch (e) {
    s.stage = 'failed'
    s.failReason = (e as Error).message
    await ctx.store.saveSession(s)
    throw new HttpError(502, `备课没成功：${(e as Error).message}`)
  }
  if (sk.split_suggestion.length && !force && !s.retakeOf) return { status: 'split', split: sk.split_suggestion }
  s.skeleton = sk
  s.coverage = Object.fromEntries(sk.points.map((p) => [p.id, 'missing' as const]))
  s.stage = 'summary'
  await ctx.store.saveSession(s)
  return { status: 'ready' }
}

export async function openSession(ctx: Ctx, userId: string, id: string, emit: Emit) {
  const s = await own(ctx, userId, id)
  if (!s.skeleton || s.stage === 'preparing' || s.stage === 'failed') throw new HttpError(409, '还在备课，请稍等')
  if (s.turns.length) {
    emit({ type: 'stage', stage: s.stage })
    return
  }
  await locked(ctx, id, async () => {
    const turn = await speak(ctx, s, emit, [], s.learnedTerms, { action: 'opening', retakeConfusion: s.carryOver[0] })
    s.turns = [turn]
    await ctx.store.saveSession(s)
  })
}

export async function submitTurn(ctx: Ctx, userId: string, id: string, text: string, kind: TurnKind, emit: Emit) {
  const s = await own(ctx, userId, id)
  if (!['summary', 'explain', 'probe', 'teach_back'].includes(s.stage) || !s.skeleton || !s.turns.length) {
    throw new HttpError(409, '现在不能发言')
  }
  const content = text.trim() || (kind === 'done_explaining' ? '我讲完了。' : kind === 'dont_know' ? '这个我不知道。' : '')
  if (!content) throw new HttpError(400, '说点什么吧')
  const sk = s.skeleton

  await locked(ctx, id, async () => {
    const userTurn: Turn = { n: s.turns.length + 1, who: 'user', text: content.slice(0, 2000), at: Date.now(), kind }
    const turns = [...s.turns, userTurn]
    emit({ type: 'user_turn', turn: userTurn })

    let issues = s.issues.map((i) => ({ ...i }))
    const cur = issues.find((i) => i.id === s.currentIssueId)
    if (kind === 'dont_know' && cur?.status === 'open') cur.status = 'unresolved'
    const before = cur?.status

    const explainTurns = s.explainTurns + (s.stage === 'explain' ? 1 : 0)
    const explainChars = turns.filter((t) => t.who === 'user').slice(1).reduce((a, t) => a + t.text.length, 0)
    const decideWith = (a: AnalyzerOutput | null, idMap: Map<string, string>, list: Issue[]) => decide({
      stage: s.stage, kind, analysis: a, idMap, issues: list, skeleton: sk,
      questionsLeft: s.questionBudget - s.questionsAsked, transferAsked: s.transferAsked,
      lastStyle: s.lastStyle, explainTurns, explainChars,
    })
    const say = (d: Decision, learned: string[], aha: boolean, openConfusions?: string[]) => speak(ctx, s, emit, turns, learned, {
      action: d.action, confusion: d.confusion, style: d.style, transferQuestion: d.transferQuestion,
      openConfusions, aha, dontKnow: kind === 'dont_know',
    })
    // 请老师展开、讲解中的简短回应、复述后的道别都不依赖助教的分析：学生先开口，分析同时进行。
    const early = decideWith(null, new Map(), issues)
    const fast = early.action === 'invite' || early.action === 'backchannel' || early.action === 'end'
    const fastTurn = fast ? say(early, s.learnedTerms, false) : null
    fastTurn?.catch(() => {})

    let analysis: AnalyzerOutput | null = null
    try {
      analysis = await withTimeout(ctx.roles.analyze({
        concept: s.concept, depth: s.depth, skeleton: sk, material: materialFor({ ...s, turns }),
        issues, learnedTerms: s.learnedTerms, questionsLeft: s.questionBudget - s.questionsAsked,
        stage: s.stage, lastStyle: s.lastStyle, carryOver: s.carryOver, turns, currentIssueId: s.currentIssueId,
      }), 100000, '助教分析')
    } catch (e) {
      await ctx.store.logBadCase({ kind: 'analyzer_failed', session: s.id, error: (e as Error).message })
    }
    const merged = analysis
      ? mergeAnalysis(issues, analysis, turns, sk, s.coverage, s.learnedTerms)
      : { issues, coverage: s.coverage, learnedTerms: s.learnedTerms, idMap: new Map<string, string>() }
    issues = merged.issues
    capAsked(issues)
    const after = issues.find((i) => i.id === s.currentIssueId)?.status
    const aha = before === 'open' && (after === 'resolved' || after === 'self_corrected')

    const d = fast ? early : decideWith(analysis, merged.idMap, issues)
    emit({
      type: 'progress', stars: starsOf(sk, merged.coverage), learnedTerms: merged.learnedTerms,
      questionsAsked: s.questionsAsked + (d.action === 'ask' ? 1 : 0),
    })
    const openConfusions = d.action === 'teach_back'
      ? issues.filter((i) => i.status === 'open' || i.status === 'unresolved').slice(0, 3).map((i) => i.confusion ?? confusionFor(i))
      : undefined

    let studentTurn: Turn
    try {
      studentTurn = await (fastTurn ?? say(d, merged.learnedTerms, aha, openConfusions))
    } catch (e) {
      await ctx.store.logBadCase({ kind: 'student_failed', session: s.id, error: (e as Error).message })
      emit({ type: 'error', message: `学生走神了，没听清（${(e as Error).message}）。请再发一次。`, rollback: userTurn.n })
      return
    }

    if (d.issue) {
      const i = issues.find((x) => x.id === d.issue!.id)!
      i.asked += 1
      i.confusion = d.confusion
      i.lastStyle = d.style
    }
    s.turns = [...turns, studentTurn]
    s.issues = issues
    s.coverage = merged.coverage
    s.learnedTerms = merged.learnedTerms
    s.explainTurns = explainTurns
    if (d.action === 'ask') {
      s.questionsAsked += 1
      s.lastStyle = d.style ?? null
      s.currentIssueId = d.issue?.id ?? null
    } else if (d.action !== 'backchannel') s.currentIssueId = null
    if (d.action === 'transfer') s.transferAsked = true
    const next = NEXT_STAGE[d.action]
    if (next && next !== s.stage) {
      s.stage = next
      emit({ type: 'stage', stage: next })
    }
    await ctx.store.saveSession(s)
  })
}
