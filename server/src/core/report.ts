import { score } from '../../../shared/scoring'
import {
  DIMENSIONS, type Confidence, type DimKey, type DimScore, type Level, type Quote, type Report, type RevealPoint, type Severity,
} from '../../../shared/types'
import { arr, obj, strs } from './skeleton'
import type { Session } from './store'
import { norm, str, verifyQuote } from './util'

const sev = (v: unknown): Severity => (v === 'high' || v === 'low' ? v : 'medium')
const conf = (v: unknown): Confidence => (v === 'low' ? 'low' : 'high')

/**
 * 把评审老师的输出变成报告：逐条校验引文（校验不过的丢弃并返回，供记入坏例库），
 * 按规则表约束等级，由程序计算总分和总评。
 */
export function buildReport(raw: unknown, s: Session, outOfScope: string[], promptVersion: string) {
  const r = obj(raw)
  const sk = s.skeleton!
  const dropped: unknown[] = []

  function items<T>(key: string, max: number, prefix: string, make: (o: Record<string, unknown>, quote: Quote, id: string) => T | null) {
    const out: T[] = []
    for (const x of arr(r[key])) {
      const o = obj(x)
      const quote = verifyQuote(o.quote, s.turns)
      if (!quote) {
        dropped.push({ section: key, item: o })
        continue
      }
      const v = make(o, quote, `${prefix}${out.length + 1}`)
      if (v) out.push(v)
      if (out.length >= max) break
    }
    return out
  }

  const errors = items('errors', 6, 'err', (o, quote, id) => {
    const problem = str(o.problem, 200)
    return problem ? {
      id, quote, problem, correction: str(o.correction, 240), basis: str(o.basis, 40) || '通用知识',
      severity: sev(o.severity), confidence: conf(o.confidence),
    } : null
  })
  const selfCorrected = items('self_corrected', 4, 'fix', (o, quote, id) => ({ id, quote, note: str(o.note, 200) }))
  const skipped = items('skipped_steps', 5, 'skip', (o, quote, id) => ({
    id, quote, from: str(o.from, 40), to: str(o.to, 40), missing: str(o.missing, 200),
    stuck: str(o.where_novice_stuck, 160), filled: o.filled_after_question === true,
  }))
  const sameSpot = (a: Quote, b: Quote) =>
    a.turn === b.turn && (norm(a.text).includes(norm(b.text)) || norm(b.text).includes(norm(a.text)))
  // 同一句话已经判为讲错，就不再在"没讲清"里重复一遍。
  const unclear = items('unclear', 5, 'unc', (o, quote, id) => ({
    id, quote, problem: str(o.problem, 200), suggestion: str(o.suggestion, 200),
  })).filter((u) => !errors.some((e) => sameSpot(e.quote, u.quote)))
  const gaps = items('gaps', 4, 'gap', (o, quote, id) => ({ id, quote, topic: str(o.topic, 60) }))
  const strengths = items('strengths', 4, 'good', (o, quote, id) => ({ id, quote, why: str(o.why, 160) }))

  const excluded = new Set(outOfScope)
  const missing: Report['missing'] = []
  for (const x of arr(r.missing)) {
    const pid = str(obj(x).point, 10)
    const p = sk.points.find((pt) => pt.id === pid)
    if (!p || excluded.has(p.text) || missing.some((m) => m.point === pid)) continue
    missing.push({ id: `miss${missing.length + 1}`, point: pid, text: p.text, level: p.level })
  }

  const rd = obj(r.dimensions)
  const dims = {} as Record<DimKey, DimScore>
  for (const d of DIMENSIONS) {
    const o = obj(rd[d.key])
    const lv = Number(o.level)
    const level = o.level != null && Number.isInteger(lv) && lv >= 1 && lv <= 4 ? (lv as Level) : null
    if (level == null && d.key !== 'responsiveness') throw new Error(`评审没有给出"${d.label}"的等级`)
    dims[d.key] = { level, reason: str(o.reason, 160) }
  }

  const vetoed = errors.some((e) => e.severity === 'high' && e.confidence === 'high')
  const cap = (k: DimKey, max: Level, why: string) => {
    const cur = dims[k].level
    if (cur != null && cur > max) dims[k] = { level: max, reason: `${dims[k].reason}（按规则调整：${why}）` }
  }
  if (vetoed) cap('accuracy', 2, '有未改正的严重错误')
  const coreMissing = missing.filter((m) => m.level === 'core').length
  if (coreMissing >= 2) cap('completeness', 2, `缺 ${coreMissing} 个核心要点`)
  else if (coreMissing === 1) cap('completeness', 3, '缺 1 个核心要点')

  const { total, measured, verdict } = score(dims, vetoed)

  const missingIds = new Set(missing.map((m) => m.point))
  const points: RevealPoint[] = sk.points.map((p) => ({
    ...p,
    coverage: excluded.has(p.text) ? 'excluded'
      : missingIds.has(p.id) ? 'missing'
      : s.coverage[p.id] === 'covered' ? 'covered' : 'partial',
  }))
  const rc = obj(r.review_card)

  const report: Report = {
    verdict, verdictText: str(r.verdict, 160) || '讲完啦，下面是具体的诊断。', total, measured, vetoed, dims,
    errors, selfCorrected, skipped, unclear, missing, gaps, strengths,
    nextSteps: strs(r.next_steps, 3, 160),
    reviewCard: str(rc.front) && str(rc.back) ? { front: str(rc.front, 120), back: str(rc.back, 200) } : null,
    notes: [...strs(r.notes, 4, 200), ...sk.conflicts.map((c) => `资料和通用知识不一致，请核实：${c}`)],
    reveal: { definition: sk.definition, points, steps: sk.steps },
    createdAt: Date.now(), promptVersion, demo: s.demo,
  }
  return { report, dropped }
}
