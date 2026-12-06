import type { BookChunk, EdgeRel, LessonGraph, Subject } from '../../../../shared/buddy'
import { normalizeGraph } from '../graph'

/**
 * 内置示例教材。内容按课程标准的知识点自己编写，不是照搬某个版本的课本。
 * 每一课直接写好知识图（相当于阿博已经备好课），用户打开软件就能学，不用先导入。
 */
export interface SamplePoint { label: string; text: string; rel: EdgeRel; minor: boolean }
export interface SampleQuiz { type: 'judge' | 'choice'; q: string; options: string[]; answer: string; needs: number[]; traps: Record<number, string> }
export interface SampleLessonSrc {
  title: string; intro: string; points: SamplePoint[]
  /** [第几条知识点（从 1 数）, 学生常见的错误说法, 为什么会这样想]。第一条会预装进小问的大脑。 */
  wrong: [number, string, string][]
  quiz: SampleQuiz[]
}
export interface SampleBookSrc { id: string; title: string; subject: Subject; grade: number; lessons: SampleLessonSrc[] }

export interface SampleBook {
  id: string; title: string; subject: Subject; grade: number; chunks: BookChunk[]
  lessons: { title: string; chunkIds: string[]; graph: LessonGraph }[]
}

/** 一条知识点：短标签 + 学生能复述的一句话。 */
export const p = (label: string, text: string, rel: EdgeRel = 'property', minor = false): SamplePoint => ({ label, text, rel, minor })

/** 判断题。trap：持有第几条错误说法的学生会答反。 */
export const j = (q: string, answer: boolean, needs: number[], trap?: number): SampleQuiz => ({
  type: 'judge', q, options: ['对', '错'], answer: answer ? '对' : '错', needs,
  traps: trap ? { [trap]: answer ? '错' : '对' } : {},
})

/** 单选题。answer 和 traps 的值都是选项下标。 */
export const c = (q: string, options: string[], answer: number, needs: number[], traps: Record<number, number> = {}): SampleQuiz => ({
  type: 'choice', q, options, answer: options[answer], needs,
  traps: Object.fromEntries(Object.entries(traps).map(([m, i]) => [m, options[i]])),
})

const kindOf = (pt: SamplePoint) =>
  pt.rel === 'example_of' ? 'example' : pt.rel === 'sequence' ? 'step' : /[=＝]|公式|等于.+[乘除]/.test(pt.text) ? 'rule' : 'concept'

const topic = (title: string) => title.replace(/^(第\s*\S+?[课节章单元]|unit\s*\d+)\s*/i, '').slice(0, 12) || title.slice(0, 12)

export function buildSample(b: SampleBookSrc): SampleBook {
  const chunks: BookChunk[] = []
  const add = (page: number, text: string) => {
    const id = `C${chunks.length + 1}`
    chunks.push({ id, page, text })
    return id
  }
  const lessons = b.lessons.map((l, k) => {
    // 每课占两页，页码给阿博的第 2 级提示用（"去看看第 7 页"）
    const page = 4 + k * 3
    const first = add(page, l.title)
    const intro = add(page, l.intro)
    const half = Math.ceil(l.points.length / 2)
    const src = l.points.map((pt, i) => add(i < half ? page : page + 1, `${pt.text}。`))
    const raw = {
      title: l.title, summary: l.intro,
      nodes: [
        { id: 'n0', kind: 'concept', label: topic(l.title), text: l.intro, level: 'core', source: intro },
        ...l.points.map((pt, i) => ({
          id: `n${i + 1}`, kind: kindOf(pt), label: pt.label, text: pt.text, level: pt.minor ? 'minor' : 'core', source: src[i],
        })),
      ],
      edges: l.points.map((pt, i) => ({
        id: `e${i + 1}`, from: 'n0', to: `n${i + 1}`, rel: pt.rel, text: pt.text, level: pt.minor ? 'minor' : 'core', source: src[i],
      })),
      misconceptions: l.wrong.map(([e, wrong, why], i) => ({ id: `m${i + 1}`, edge: `e${e}`, wrong, why })),
      quiz: l.quiz.map((q) => ({
        type: q.type, q: q.q, options: q.options, answer: q.answer, needs: q.needs.map((n) => `e${n}`),
        traps: Object.fromEntries(Object.entries(q.traps).map(([m, v]) => [`m${m}`, v])),
        explain: l.points[q.needs[0] - 1]?.text ?? '',
      })),
    }
    const graph = normalizeGraph(raw, { title: l.title, subject: b.subject, grade: b.grade }, new Map(chunks.map((x) => [x.id, x.page])))
    // 规整后不能丢东西，丢了说明示例写错了（编号越界、答案不在选项里……）
    if (graph.edges.length !== l.points.length || graph.misconceptions.length !== l.wrong.length || graph.quiz.length !== l.quiz.length) {
      throw new Error(`示例教材《${b.title}》${l.title} 有写错的知识点、错误说法或题目`)
    }
    return { title: l.title, chunkIds: [first, intro, ...src], graph }
  })
  return { id: b.id, title: b.title, subject: b.subject, grade: b.grade, chunks, lessons }
}
