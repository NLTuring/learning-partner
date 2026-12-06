import type { ModelCheck, ModelParam, ModelPlot, ModelStep, OutlineNode, SolveModel } from '../../../shared/abo'
import type { LessonGraph } from '../../../shared/buddy'
import { evaluate, parse, VAR_KEY, varsOf } from '../../../shared/expr'
import { arr, obj, strs } from '../core/skeleton'
import { str } from '../core/util'

/**
 * 校验阿博生成的大纲和解题模型。模型的输出不可信：编号、页码、公式都要查，
 * 公式必须能用默认参数算出有限的数，否则整份作废、让上层报错，不把坏模型交给学生。
 */

const num = (v: unknown, d = NaN) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : d)

export function normalizeOutline(raw: unknown, g: LessonGraph, pages: Set<number>): { title: string; gist: string; nodes: OutlineNode[]; links: string[]; check: string[] } {
  const r = obj(raw)
  const edges = new Set(g.edges.map((e) => e.id))
  // 模型按 e1/E1 写编号都认
  const edgeId = (v: unknown) => {
    const s = str(v, 8).toUpperCase()
    return edges.has(s) ? s : null
  }
  let count = 0
  const node = (v: unknown, depth: number): OutlineNode | null => {
    const o = obj(v)
    const title = str(o.title, 40)
    if (!title || count >= 60) return null
    count++
    const p = num(o.page)
    return {
      title, note: str(o.note, 200), page: Number.isInteger(p) && pages.has(p) ? p : null,
      edges: [...new Set(arr(o.edges).map(edgeId).filter((x): x is string => !!x))],
      pitfall: str(o.pitfall, 120),
      children: depth >= 2 ? [] : arr(o.children).map((c) => node(c, depth + 1)).filter((x): x is OutlineNode => !!x).slice(0, 8),
    }
  }
  const nodes = arr(r.nodes).map((n) => node(n, 0)).filter((x): x is OutlineNode => !!x).slice(0, 10)
  if (!nodes.length) throw new Error('阿博没能整理出大纲，请再试一次')
  return { title: str(r.title, 40) || g.title, gist: str(r.gist, 160) || g.summary, nodes, links: strs(r.links, 4, 120), check: strs(r.check, 5, 120) }
}

const OPS = new Set(['<', '<=', '>', '>='])

export function normalizeModel(raw: unknown): Omit<SolveModel, 'id' | 'lessonId' | 'createdAt' | 'subject' | 'problem'> {
  const r = obj(raw)
  const keys = new Set<string>()
  const key = (v: unknown) => {
    const k = str(v, 16)
    if (!VAR_KEY.test(k) || keys.has(k) || ['pi', 'e'].includes(k)) return null
    keys.add(k)
    return k
  }

  const params: ModelParam[] = []
  for (const p of arr(r.params).map(obj)) {
    if (params.length >= 6) break
    const k = key(p.key)
    if (!k) continue
    let min = num(p.min), max = num(p.max), value = num(p.value)
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
      if (!Number.isFinite(value)) continue
      // 没给范围：在默认值两侧各放一倍
      min = value > 0 ? 0 : value * 2 - 1
      max = value > 0 ? value * 2 : 1
    }
    if (!Number.isFinite(value)) value = (min + max) / 2
    value = Math.min(max, Math.max(min, value))
    let step = num(p.step)
    if (!(step > 0) || step > max - min) step = niceStep(max - min)
    params.push({ key: k, label: str(p.label, 20) || k, unit: str(p.unit, 12), value, min, max, step, note: str(p.note, 80) })
  }
  if (!params.length) throw new Error('解题模型里没有可以调的已知量')

  const env: Record<string, number> = Object.fromEntries(params.map((p) => [p.key, p.value]))
  const steps: ModelStep[] = []
  for (const s of arr(r.steps).map(obj)) {
    if (steps.length >= 8) break
    const expr = str(s.expr, 240)
    const k = key(s.key)
    if (!k || !expr) continue
    let ast
    try {
      ast = parse(expr)
    } catch (e) {
      throw new Error(`第 ${steps.length + 1} 步的公式「${expr}」写错了：${(e as Error).message}`)
    }
    const unknown = [...varsOf(ast)].filter((v) => !Object.prototype.hasOwnProperty.call(env, v))
    if (unknown.length) throw new Error(`第 ${steps.length + 1} 步用到了还没定义的「${unknown.join('、')}」`)
    const v = evaluate(ast, env)
    if (!Number.isFinite(v)) throw new Error(`第 ${steps.length + 1} 步「${expr}」按默认值算不出有效结果`)
    env[k] = v
    steps.push({ key: k, label: str(s.label, 24) || k, unit: str(s.unit, 12), expr, why: str(s.why, 160) })
  }
  if (!steps.length) throw new Error('解题模型里没有计算步骤')

  const stepKeys = new Set(steps.map((s) => s.key))
  const paramKeys = new Set(params.map((p) => p.key))
  const t = str(r.target, 16)
  const target = stepKeys.has(t) ? t : steps[steps.length - 1].key

  const plots: ModelPlot[] = arr(r.plots).map(obj)
    .map((p) => ({ x: str(p.x, 16), y: str(p.y, 16), note: str(p.note, 80) }))
    .filter((p) => paramKeys.has(p.x) && stepKeys.has(p.y)).slice(0, 2)
  // 没给曲线就画"所求量随第一个已知量"的
  if (!plots.length) plots.push({ x: params[0].key, y: target, note: '' })

  const checks: ModelCheck[] = []
  for (const c of arr(r.checks).map(obj)) {
    const expr = str(c.expr, 120), op = str(c.op, 2), value = num(c.value)
    if (!expr || !OPS.has(op) || !Number.isFinite(value) || checks.length >= 4) continue
    try {
      if ([...varsOf(parse(expr))].some((v) => !Object.prototype.hasOwnProperty.call(env, v))) continue
    } catch {
      continue
    }
    checks.push({ expr, op: op as ModelCheck['op'], value, message: str(c.message, 80) || '这组数据不符合实际' })
  }

  return {
    title: str(r.title, 40) || '解题模型', idea: str(r.idea, 200), params, steps, target, plots, checks,
    variants: strs(r.variants, 4, 120),
  }
}

/** 滑块步长：范围的 1/100 左右，取 1、2、5 × 10^n。 */
export function niceStep(range: number) {
  const raw = range / 100
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : 5) * p
}

/** 一组参数下算出每一步的值。某一步算不出来（例如除以 0）就是 NaN。 */
export function runModel(m: Pick<SolveModel, 'params' | 'steps'>, values: Record<string, number>) {
  const env: Record<string, number> = {}
  for (const p of m.params) env[p.key] = Number.isFinite(values[p.key]) ? values[p.key] : p.value
  for (const s of m.steps) {
    try {
      env[s.key] = evaluate(parse(s.expr), env)
    } catch {
      env[s.key] = NaN
    }
  }
  return env
}
