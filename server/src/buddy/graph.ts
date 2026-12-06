import {
  EDGE_REL_LABEL, NODE_KIND_LABEL, SUBJECT_LABEL,
  type EdgeRel, type KEdge, type KNode, type LessonGraph, type Misconception, type NodeKind, type QuizItem, type Source, type Subject,
} from '../../../shared/buddy'
import { arr, obj, strs } from '../core/skeleton'
import { str } from '../core/util'

const KINDS = Object.keys(NODE_KIND_LABEL) as NodeKind[]
const RELS = Object.keys(EDGE_REL_LABEL) as EdgeRel[]
const SUBJECTS = Object.keys(SUBJECT_LABEL) as Subject[]

export const asSubject = (v: unknown): Subject => SUBJECTS.find((s) => s === v) ?? 'other'

/** 出处里的段号只认真实存在的；页码从段号查。 */
function source(v: unknown, pages: Map<string, number | null>): Source {
  const o = obj(v)
  const chunk = str(o.chunk ?? v, 12)
  return pages.has(chunk) ? { chunk, page: pages.get(chunk) ?? null } : { chunk: '', page: null }
}

/**
 * 校验并规整模型生成的课本知识图：重新编号，丢掉指向不存在节点的边、
 * 指向不存在关系的错误概念和题目，保证至少有一条核心关系。
 */
export function normalizeGraph(raw: unknown, meta: { title: string; subject: Subject; grade: number }, pages: Map<string, number | null>): LessonGraph {
  const r = obj(raw)
  const nodeIds = new Map<string, string>()
  const nodes: KNode[] = []
  for (const n of arr(r.nodes).map(obj)) {
    const label = str(n.label, 30)
    if (!label || nodes.length >= 30) continue
    const id = `N${nodes.length + 1}`
    nodeIds.set(str(n.id, 20) || label, id)
    nodes.push({
      id, kind: KINDS.find((k) => k === n.kind) ?? 'concept', label, text: str(n.text, 160),
      level: n.level === 'minor' ? 'minor' : 'core', source: source(n.source, pages),
    })
  }
  const edgeIds = new Map<string, string>()
  const edges: KEdge[] = []
  for (const e of arr(r.edges).map(obj)) {
    const from = nodeIds.get(str(e.from, 30)), to = nodeIds.get(str(e.to, 30))
    const text = str(e.text, 120)
    if (!from || !to || !text || edges.length >= 40) continue
    const id = `E${edges.length + 1}`
    edgeIds.set(str(e.id, 20) || text, id)
    edges.push({
      id, from, to, rel: RELS.find((x) => x === e.rel) ?? 'property', text,
      level: e.level === 'minor' ? 'minor' : 'core', source: source(e.source, pages),
    })
  }
  if (!edges.length) throw new Error('没能从这一课里整理出知识点之间的关系，请检查导入的内容')
  if (!edges.some((e) => e.level === 'core')) edges[0].level = 'core'

  const mIds = new Map<string, string>()
  const misconceptions: Misconception[] = []
  for (const m of arr(r.misconceptions).map(obj)) {
    const edge = edgeIds.get(str(m.edge, 20))
    const wrong = str(m.wrong, 120)
    if (!edge || !wrong || misconceptions.length >= 8) continue
    const id = `M${misconceptions.length + 1}`
    mIds.set(str(m.id, 20) || wrong, id)
    misconceptions.push({ id, edge, wrong, why: str(m.why, 160) })
  }

  const quiz: QuizItem[] = []
  for (const q of arr(r.quiz).map(obj)) {
    const needs = arr(q.needs).map((x) => edgeIds.get(str(x, 20))).filter((x): x is string => !!x)
    const type = q.type === 'judge' ? 'judge' : q.type === 'short' ? 'short' : 'choice'
    const options = type === 'judge' ? ['对', '错'] : type === 'choice' ? strs(q.options, 5, 60) : []
    let answer = str(q.answer, 200)
    if (type === 'judge') answer = /^(对|正确|true|√|是)$/i.test(answer) ? '对' : '错'
    if (!str(q.q) || !needs.length || !answer || quiz.length >= 12) continue
    if (type === 'choice' && (options.length < 2 || !options.includes(answer))) continue
    const traps: Record<string, string> = {}
    for (const [k, v] of Object.entries(obj(q.traps))) {
      const mid = mIds.get(k)
      const t = str(v, 200)
      if (mid && t && t !== answer && (type !== 'choice' || options.includes(t))) traps[mid] = t
    }
    quiz.push({ id: `Q${quiz.length + 1}`, type, q: str(q.q, 200), options, answer, needs: [...new Set(needs)], traps, explain: str(q.explain, 200) })
  }

  return {
    title: str(r.title, 40) || meta.title, subject: meta.subject, grade: meta.grade,
    summary: str(r.summary, 200), nodes, edges, misconceptions, quiz,
  }
}

/** 给阿博看的知识图文本。 */
export function graphText(g: LessonGraph): string {
  const label = new Map(g.nodes.map((n) => [n.id, n.label]))
  const page = (s: Source) => (s.page ? `（第${s.page}页）` : '')
  return [
    `知识点：`, ...g.nodes.map((n) => `- ${n.id} ${n.label}：${n.text}${page(n.source)}`),
    `关系：`, ...g.edges.map((e) => `- ${e.id}【${label.get(e.from)}→${label.get(e.to)}】${e.text}${page(e.source)}`),
    `常见错误理解：`, ...(g.misconceptions.length ? g.misconceptions.map((m) => `- ${m.id}（关于 ${m.edge}）${m.wrong}`) : ['（无）']),
  ].join('\n')
}
