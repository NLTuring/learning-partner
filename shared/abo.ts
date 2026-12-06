/**
 * 阿博的两样"学习工具"：
 * - 知识大纲：把这一课（或几课）的资料整理成一棵有层次的提纲，每一条都能回到课本的页码。
 * - 解题模型：理科题抽象成"已知量 → 公式 → 所求量"的一张计算图，学生可以拖滑块改已知量，
 *   看每一步怎么跟着变，再配一张随某个量变化的曲线。抽象的关系变成看得见的。
 */
import type { Subject } from './buddy'

// ---------- 知识大纲 ----------
export interface OutlineNode {
  title: string
  /** 一两句说明。 */
  note: string
  /** 在课本第几页（没有页码时为 null）。 */
  page: number | null
  /** 这一条对应知识图里的哪些关系，点了能看小问对它的掌握。 */
  edges: string[]
  /** 学生容易错的地方，可以没有。 */
  pitfall: string
  children: OutlineNode[]
}
export interface Outline {
  id: string; lessonId: string; createdAt: number
  title: string
  /** 一句话概括这一课在讲什么。 */
  gist: string
  nodes: OutlineNode[]
  /** 这一课和前后知识的联系。 */
  links: string[]
  /** 看完大纲后自测用的几个问题。 */
  check: string[]
}

// ---------- 解题模型 ----------
/** 可调的已知量（滑块）。 */
export interface ModelParam {
  key: string; label: string; unit: string
  value: number; min: number; max: number; step: number
  note: string
}
/** 由公式算出来的量，按顺序就是解题步骤。 */
export interface ModelStep {
  key: string; label: string; unit: string
  /** 公式，只能用已知量和前面步骤的 key。 */
  expr: string
  /** 这一步为什么这么算（用到的规律）。 */
  why: string
}
/** 一张曲线：横轴是某个已知量，纵轴是某个步骤的结果。 */
export interface ModelPlot { x: string; y: string; note: string }
/** 一个约束检查：例如"折射角必须小于 90°"，不满足时提示。 */
export interface ModelCheck { expr: string; op: '<' | '<=' | '>' | '>=' ; value: number; message: string }

export interface SolveModel {
  id: string; lessonId: string; createdAt: number
  subject: Subject
  /** 题目原文（学生贴的题），或者"按这一课出的典型题"。 */
  problem: string
  title: string
  /** 把题目抽象成什么模型，一句话。 */
  idea: string
  params: ModelParam[]
  steps: ModelStep[]
  /** 题目要求的是哪个量（某个 step 的 key）。 */
  target: string
  plots: ModelPlot[]
  checks: ModelCheck[]
  /** 举一反三：改哪个条件会得到什么新题。 */
  variants: string[]
}

export interface AboTools { outlines: Outline[]; models: SolveModel[] }

/** 哪些学科适合做解题模型（有公式、能定量计算）。 */
export const MODEL_SUBJECTS: Subject[] = ['math', 'physics', 'chemistry', 'science', 'biology', 'geography']
