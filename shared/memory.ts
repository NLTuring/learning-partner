/**
 * 记忆系统对外的数据：给"记忆中心"页面和学习周报用。
 * 三类记忆：
 * - 工作记忆：这一节课正在说的最近几句话，阿博和小问回话时只看这几句。
 * - 情景记忆：什么时候、在哪一课、因为哪句话发生了什么（学会、讲通、被带偏、遗忘、巩固……）。
 * - 语义记忆：小问脑子里一条条的认识，以及阿博对"你懂什么"的估计。
 */
import type { BeliefState, WeakView } from './buddy'

export type MemKind =
  | 'learned' | 'fixed' | 'misled' | 'vague' | 'reviewed'
  | 'asked' | 'quiz_right' | 'quiz_wrong' | 'self_right' | 'self_wrong'
  | 'consolidated' | 'forgot' | 'prompted' | 'outlined' | 'modeled'
export const MEM_KIND_LABEL: Record<MemKind, string> = {
  learned: '学会了', fixed: '讲通了错误想法', misled: '被带偏了', vague: '只听了个大概', reviewed: '复习了一遍',
  asked: '你问了阿博', quiz_right: '小测答对', quiz_wrong: '小测答错', self_right: '你答对了', self_wrong: '你答错了',
  consolidated: '睡觉时记牢了', forgot: '忘了', prompted: '小问主动来问', outlined: '阿博整理了大纲', modeled: '阿博建了解题模型',
}

export interface MemEvent {
  at: number; lessonId: string; lessonTitle: string; kind: MemKind
  /** 小问的记忆（他学到了什么）还是阿博的记忆（他记下你的情况）。 */
  who: 'xiaowen' | 'abo'
  edge: string | null; text: string
  /** 是你哪句话引起的。 */
  quote: string | null
  /** 推算出来的事件（例如按遗忘曲线算出的"忘了"），不是当时记下的。 */
  derived?: boolean
}
export interface MemDoc { id: string; events: MemEvent[] }

export interface ReviewItem {
  lessonId: string; lessonTitle: string; bookTitle: string; edge: string; text: string
  /** 小问现在还记得多少，0~1。 */
  recall: number
  /** 降到一半（记不起来）的时间。 */
  forgetAt: number
  overdue: boolean
}
export interface CurveSeries { lessonId: string; edge: string; label: string; state: BeliefState; stability: number; points: number[] }

export interface MemoryOverview {
  now: number
  working: { lessonTitle: string | null; turns: { who: 'user' | 'xiaowen' | 'abo'; text: string }[] }
  episodic: { total: number; week: number }
  semantic: { beliefs: number; right: number; wrong: number; vague: number; fading: number; lessons: number }
  learner: { tracked: number; weak: (WeakView & { lessonId: string; lessonTitle: string })[] }
  /** 未来 7 天，每天还记得几条（不复习 / 按提醒复习），按遗忘曲线推算。 */
  forecast: { day: number; none: number; reviewed: number }[]
  /** 几条认识的遗忘曲线：未来 7 天每半天的保持率。 */
  curves: CurveSeries[]
  queue: ReviewItem[]
  timeline: MemEvent[]
}

export interface WeeklyReport {
  from: number; to: number
  counts: Record<'learned' | 'fixed' | 'misled' | 'forgot' | 'reviewed' | 'asked' | 'consolidated', number>
  quiz: { count: number; right: number }
  lessons: { lessonId: string; title: string; progress: number }[]
  weak: { text: string; lessonTitle: string }[]
  next: ReviewItem[]
  summary: string
}
export type WeeklyReply = { locked: false; report: WeeklyReport } | { locked: true; preview: { learned: number; fixed: number; forgot: number } }
