import type {
  Coverage, Depth, Duration, Issue, Persona, QuestionStyle, Skeleton, StudentAction, Turn,
} from '../../../shared/types'

/** 助教的原始输出，字段名与提示词里的 JSON 格式一致，由引擎校验后合并。 */
export interface AnalyzerOutput {
  issues?: unknown[]
  coverage?: Record<string, Coverage>
  learned_terms_add?: unknown[]
  next_action?: { type?: string; issue_id?: string; question_style?: string; confusion?: string } | null
}

export interface SkeletonCtx { concept: string; depth: Depth; material: string; duration: Duration }

export interface AnalyzeCtx {
  concept: string; depth: Depth; skeleton: Skeleton; material: string
  issues: Issue[]; learnedTerms: string[]; questionsLeft: number; stage: string
  lastStyle: QuestionStyle | null; carryOver: string[]; turns: Turn[]; currentIssueId: string | null
}

export interface StudentCtx {
  seed: string; persona: Persona; name: string; concept: string; learnedTerms: string[]; turns: Turn[]
  action: StudentAction; confusion?: string; style?: QuestionStyle; transferQuestion?: string
  openConfusions?: string[]; retakeConfusion?: string; aha?: boolean; dontKnow?: boolean
}

export interface HintCtx { concept: string; skeleton: Skeleton; material: string; turns: Turn[]; currentIssue: Issue | null }

export interface EvaluateCtx {
  concept: string; depth: Depth; skeleton: Skeleton; material: string
  issues: Issue[]; outOfScope: string[]; turns: Turn[]; coverage: Record<string, Coverage>
}

export interface RecheckCtx {
  concept: string; depth: Depth; skeleton: Skeleton; material: string; turns: Turn[]
  item: Record<string, unknown>; reason: string
}

export interface RecheckOutput { decision?: string; message?: string }

export interface Roles {
  buildSkeleton(ctx: SkeletonCtx): Promise<unknown>
  analyze(ctx: AnalyzeCtx): Promise<AnalyzerOutput>
  student(ctx: StudentCtx): AsyncIterable<string>
  hint(ctx: HintCtx): Promise<string>
  evaluate(ctx: EvaluateCtx): Promise<unknown>
  recheck(ctx: RecheckCtx): Promise<RecheckOutput>
}

export const STYLE_HINT: Record<QuestionStyle, string> = {
  why_between: '问"中间发生了什么"',
  what_means: '问"这个词是什么意思"',
  why: '问"为什么"',
  example: '请老师举个生活里的例子',
  follow_through: '顺着老师的说法往下推一步，问"那会怎样"（只推老师的说法，不要自己说出结果）',
  difference: '问"它和……有什么不一样"',
  boundary: '问"所有情况都这样吗"',
  rephrase: '请老师不用这个词再说一遍',
}
