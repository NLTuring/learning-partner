import type { PublicSession } from '../../../shared/types'
import { PROMPT_VERSION } from '../roles/prompts'
import { applyRetraction, findItem, raiseCompleteness, rescore } from './dispute'
import { buildReport } from './report'
import { toPublic } from './sessionView'
import { locked, materialFor, own, type Ctx } from './context'
import { conceptKey, HttpError, str, withTimeout } from './util'

export async function finishSession(ctx: Ctx, userId: string, id: string): Promise<PublicSession> {
  const s = await own(ctx, userId, id)
  if (s.report) return toPublic(s)
  if (!s.skeleton || !['summary', 'explain', 'probe', 'teach_back', 'wrap', 'grading'].includes(s.stage)) {
    throw new HttpError(409, '现在还不能出报告')
  }
  if (!s.turns.some((t) => t.who === 'user')) throw new HttpError(400, '还没讲呢，先说两句吧')

  return locked(ctx, id, async () => {
    // 停在 grading 说明上次批改时服务重启了，这次重新批改。
    const prevStage = s.stage === 'grading' ? 'wrap' : s.stage
    const outOfScope = (await ctx.store.getProfile(userId)).outOfScope[conceptKey(s.concept)] ?? []
    s.stage = 'grading'
    await ctx.store.saveSession(s)
    let last: unknown
    for (let i = 0; i < 2; i++) {
      try {
        const raw = await withTimeout(ctx.roles.evaluate({
          concept: s.concept, depth: s.depth, skeleton: s.skeleton!, material: materialFor(s, 'all'),
          issues: s.issues, outOfScope, turns: s.turns, coverage: s.coverage,
        }), 420000, '评审')
        const { report, dropped } = buildReport(raw, s, outOfScope, PROMPT_VERSION)
        s.report = report
        s.stage = 'done'
        await ctx.store.saveSession(s)
        if (dropped.length) await ctx.store.logBadCase({ kind: 'quote_not_found', session: s.id, dropped })
        return toPublic(s)
      } catch (e) {
        last = e
      }
    }
    s.stage = prevStage
    await ctx.store.saveSession(s)
    throw new HttpError(502, `评审老师没能写完报告：${(last as Error).message}。可以再试一次。`)
  })
}

export async function disputeItem(ctx: Ctx, userId: string, id: string, itemId: string, reason: string) {
  const s = await own(ctx, userId, id)
  const r = s.report
  const found = r && findItem(r, itemId)
  if (!r || !found) throw new HttpError(404, '找不到这一条')
  if (found.item.dispute) return toPublic(s)
  return locked(ctx, id, async () => {
    let out
    try {
      out = await withTimeout(ctx.roles.recheck({
        concept: s.concept, depth: s.depth, skeleton: s.skeleton!, material: materialFor(s, 'all'), turns: s.turns,
        item: found.item as unknown as Record<string, unknown>, reason,
      }), 130000, '复核')
    } catch (e) {
      throw new HttpError(502, `复核没成功：${(e as Error).message}`)
    }
    const retract = out.decision === 'retract'
    found.item.dispute = {
      status: retract ? 'retracted' : 'maintained', reason,
      message: str(out.message, 200) || (retract ? '你说得对，这一条撤回。' : '我再核查了一遍，这一条还是成立的。'),
    }
    if (retract) applyRetraction(r, found.kind)
    await ctx.store.logBadCase({ kind: 'dispute', session: s.id, item: found.item, decision: found.item.dispute.status })
    await ctx.store.saveSession(s)
    return toPublic(s)
  })
}

export async function excludeItem(ctx: Ctx, userId: string, id: string, itemId: string) {
  const s = await own(ctx, userId, id)
  const r = s.report
  const found = r && findItem(r, itemId)
  if (!r || !found || found.kind !== 'missing') throw new HttpError(404, '找不到这一条')
  const m = r.missing.find((x) => x.id === itemId)!
  return locked(ctx, id, async () => {
    const p = await ctx.store.getProfile(userId)
    const key = conceptKey(s.concept)
    p.outOfScope[key] = [...new Set([...(p.outOfScope[key] ?? []), m.text])]
    await ctx.store.saveProfile(userId, p)
    r.missing = r.missing.filter((x) => x.id !== itemId)
    const pt = r.reveal.points.find((x) => x.id === m.point)
    if (pt) pt.coverage = 'excluded'
    raiseCompleteness(r)
    rescore(r)
    await ctx.store.saveSession(s)
    return toPublic(s)
  })
}

export async function getHint(ctx: Ctx, userId: string, id: string): Promise<string> {
  const s = await own(ctx, userId, id)
  if (!s.skeleton || !['summary', 'explain', 'probe', 'teach_back'].includes(s.stage)) throw new HttpError(409, '现在用不了锦囊')
  let text: string
  try {
    text = await withTimeout(ctx.roles.hint({
      concept: s.concept, skeleton: s.skeleton, material: materialFor(s), turns: s.turns,
      currentIssue: s.issues.find((i) => i.id === s.currentIssueId) ?? null,
    }), 70000, '锦囊')
  } catch (e) {
    throw new HttpError(502, `锦囊没打开：${(e as Error).message}`)
  }
  text = str(text, 60) || '先想想：这件事最开始是由什么引起的？'
  s.hints.push({ at: Date.now(), text })
  await ctx.store.saveSession(s)
  return text
}
