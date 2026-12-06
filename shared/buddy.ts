/**
 * 学习搭子的数据模型：教材 → 课 → 课本知识图；小问的大脑；学生画像。
 * 课本知识图是唯一的"标准答案"，只交给阿博和分析器；小问只拿到自己的大脑。
 */

export type Subject = 'chinese' | 'math' | 'english' | 'physics' | 'chemistry' | 'biology'
  | 'history' | 'geography' | 'politics' | 'science' | 'other'
export const SUBJECT_LABEL: Record<Subject, string> = {
  chinese: '语文', math: '数学', english: '英语', physics: '物理', chemistry: '化学', biology: '生物',
  history: '历史', geography: '地理', politics: '道德与法治', science: '科学', other: '其他',
}
export const GRADE_LABEL = (g: number) =>
  g <= 6 ? `${'一二三四五六'[g - 1]}年级` : g <= 9 ? `初${'一二三'[g - 7]}` : `高${'一二三'[g - 10]}`

/** 教材原文的出处：第几页、哪一段。page 为 null 表示粘贴的文字没有页码。 */
export interface Source { page: number | null; chunk: string }

/** 知识点。kind 覆盖各学科：理科的规律、文科的事实、英语的词汇表达都有位置。 */
export type NodeKind = 'concept' | 'rule' | 'step' | 'fact' | 'term' | 'example'
export const NODE_KIND_LABEL: Record<NodeKind, string> = {
  concept: '概念', rule: '规律/公式', step: '步骤', fact: '事实', term: '词汇/表达', example: '例子',
}
export interface KNode { id: string; kind: NodeKind; label: string; text: string; level: 'core' | 'minor'; source: Source }

/** 知识点之间的关系。text 是这条关系完整的一句话说法，例如"串联电路中电流处处相等"。 */
export type EdgeRel = 'defines' | 'causes' | 'implies' | 'is_a' | 'part_of' | 'property'
  | 'opposite' | 'used_for' | 'example_of' | 'confusable' | 'sequence'
export const EDGE_REL_LABEL: Record<EdgeRel, string> = {
  defines: '是指', causes: '导致', implies: '所以', is_a: '属于', part_of: '组成', property: '特点',
  opposite: '相反', used_for: '用于', example_of: '例如', confusable: '易混', sequence: '然后',
}
export interface KEdge { id: string; from: string; to: string; rel: EdgeRel; text: string; level: 'core' | 'minor'; source: Source }

/** 典型错误概念：把 edge 那句话错误地理解成 wrong。 */
export interface Misconception { id: string; edge: string; wrong: string; why: string }

/** 检验题。needs 是答对必须掌握的关系；traps 是持有某个错误概念时会给出的错误答案。 */
export type QuizType = 'choice' | 'judge' | 'short'
export interface QuizItem {
  id: string; type: QuizType; q: string; options: string[]; answer: string
  needs: string[]; traps: Record<string, string>; explain: string
}

export interface LessonGraph {
  title: string; subject: Subject; grade: number; summary: string
  nodes: KNode[]; edges: KEdge[]; misconceptions: Misconception[]; quiz: QuizItem[]
}

// ---------- 小问的大脑 ----------

/** right：和课本一致；wrong：错误理解；vague：听过但说不清。 */
export type BeliefState = 'right' | 'wrong' | 'vague'
export interface Evidence { turn: number; text: string }
export interface Belief {
  edge: string; state: BeliefState
  /** 记忆稳定性，单位：天。越大忘得越慢。 */
  stability: number
  learnedAt: number; reviewedAt: number
  /** 是哪句话教的。预装的错误概念为 null。 */
  evidence: Evidence | null
  misconception: string | null
  /** 学生讲错但不是已知错误概念时，记下小问理解成了什么。 */
  wrongText: string | null
}
export interface Brain { beliefs: Record<string, Belief>; terms: string[]; sleeps: number; updatedAt: number }

/** 给界面看的大脑快照：每条关系当前记得多少（0~1）。 */
export interface BeliefView { edge: string; state: BeliefState; recall: number; fading: boolean; label: string }

// ---------- 学生画像（阿博心里的你） ----------
export interface Mastery {
  edge: string
  /** 估计掌握的概率 0~1。 */
  p: number
  /** 问过阿博几次、讲错几次。 */
  asked: number; wrong: number
  stability: number; reviewedAt: number
  lastStuck: string | null
}
export interface LearnerModel { mastery: Record<string, Mastery>; updatedAt: number }

// ---------- 教材与课 ----------
export interface PageText { page: number | null; text: string }
export interface BookChunk { id: string; page: number | null; text: string }
export interface Book {
  id: string; userId: string; title: string; subject: Subject; grade: number; createdAt: number
  chunks: BookChunk[]
  /** 内置示例教材的编号：阿博已经备好课，不占免费版的课本和课数额度。 */
  sample?: string
}
export type LessonStatus = 'draft' | 'preparing' | 'ready' | 'failed'
export interface Lesson {
  id: string; userId: string; bookId: string; order: number; title: string; chunkIds: string[]
  status: LessonStatus; error: string | null; graph: LessonGraph | null; createdAt: number
  sample?: boolean
}
export interface BookSummary {
  id: string; title: string; subject: Subject; grade: number; createdAt: number; pages: number; sample: boolean
  lessons: { id: string; title: string; status: LessonStatus; progress: number; due: boolean }[]
}

// ---------- 学习过程 ----------
export type Who = 'user' | 'xiaowen' | 'abo'
export type XMood = 'idle' | 'listening' | 'thinking' | 'curious' | 'confused' | 'aha' | 'happy' | 'sleepy'
export type XAction = 'greet' | 'ack' | 'aha' | 'ask_vague' | 'ask_gap' | 'doubt' | 'ready' | 'off_topic'
export interface BTurn {
  n: number; who: Who; to?: 'xiaowen' | 'abo'; text: string; at: number
  mood?: XMood; action?: XAction; hintLevel?: HintLevel; edges?: string[]
}
export interface QuizRecord { at: number; results: QuizResultView[]; score: number }
export interface QuizResultView {
  item: string; q: string; type: QuizType; options: string[]; answer: string; correct: boolean
  outcome: 'correct' | 'misconception' | 'unsure' | 'dont_know'; rightAnswer: string; explain: string
  because: string; quotes: Evidence[]
}
export interface WeakView { edge: string; text: string; level: number; asked: number; wrong: number; lastStuck: string | null }
export interface StudyView {
  lessonId: string; title: string; subject: Subject; grade: number
  nodes: { id: string; label: string; kind: NodeKind; level: 'core' | 'minor' }[]
  edges: { id: string; from: string; to: string; rel: EdgeRel; level: 'core' | 'minor' }[]
  brain: BeliefView[]; weak: WeakView[]; turns: BTurn[]; quizzes: QuizRecord[]
  progress: number; sleeps: number; demo: boolean
}
export type BuddyEvent =
  | { type: 'user_turn'; turn: BTurn }
  | { type: 'start'; who: 'xiaowen' | 'abo'; n: number; mood?: XMood; hintLevel?: HintLevel }
  | { type: 'delta'; text: string }
  | { type: 'end'; turn: BTurn }
  | { type: 'brain'; brain: BeliefView[]; changed: { edge: string; from: BeliefState | null; to: BeliefState }[]; progress: number }
  | { type: 'weak'; weak: WeakView[] }
  /** 刚说的那句作废（阿博说得太直白，换个说法重说）。 */
  | { type: 'retract'; n: number }
  | { type: 'error'; message: string; rollback?: number }
  | { type: 'done' }

export type HintLevel = 1 | 2 | 3 | 4
export const HINT_LEVEL_LABEL: Record<HintLevel, string> = { 1: '反问', 2: '指出该看哪里', 3: '打个比方', 4: '给出关键一步' }
