import { GRADE_LABEL, SUBJECT_LABEL, type BTurn, type HintLevel, type LessonGraph, type Subject, type XAction } from '../../../shared/buddy'
import type { LLMClient, Msg } from '../roles/llm'
import { fill, type createPromptLoader } from '../roles/prompts'
import { graphText as graphOf } from './graph'

type Prompts = ReturnType<typeof createPromptLoader>

export interface GraphCtx { title: string; subject: Subject; grade: number; material: string }
export interface LessonsCtx { subject: Subject; grade: number; material: string }
export interface AnalyzeCtx {
  lesson: LessonGraph; brain: string; transcript: string; latest: string; turn: number
  /** 小问此刻想得起来的认识：关系编号 → 状态。给演示角色用。 */
  states: Record<string, 'right' | 'wrong' | 'vague'>
}
export interface XiaowenCtx {
  title: string; grade: number; beliefs: string; terms: string[]; turns: BTurn[]
  action: XAction | 'quiz' | 'after_sleep'; vars: Record<string, string>
}
export interface AboCtx {
  lesson: LessonGraph; material: string; learner: string; brain: string; transcript: string
  question: string; level: HintLevel; extra: string
}

export interface OutlineCtx { lesson: LessonGraph; material: string; focus: string }
export interface ModelCtx { lesson: LessonGraph; material: string; problem: string }

export interface AnalyzeOut {
  claims?: unknown[]; new_terms?: unknown[]; next?: unknown; focus?: unknown; confusion?: unknown
}

export interface BuddyRoles {
  ocr(image: string): Promise<string>
  splitLessons(ctx: LessonsCtx): Promise<unknown>
  buildGraph(ctx: GraphCtx): Promise<unknown>
  analyze(ctx: AnalyzeCtx): Promise<AnalyzeOut>
  xiaowen(ctx: XiaowenCtx): AsyncIterable<string>
  abo(ctx: AboCtx): AsyncIterable<string>
  /** 阿博整理这一课的知识大纲。 */
  outline(ctx: OutlineCtx): Promise<unknown>
  /** 阿博把一道理科题做成可以调参数的解题模型。 */
  model(ctx: ModelCtx): Promise<unknown>
}

export const maxChars = (grade: number) => (grade <= 3 ? 30 : grade <= 6 ? 40 : 60)

/** 把对话拼成模型的多轮消息：我方角色说的是 assistant，其他人说的都写成带名字的 user 消息。 */
function chat(system: string, turns: BTurn[], me: 'xiaowen' | 'abo', task: string): Msg[] {
  const name = { user: '同学', xiaowen: '小问', abo: '阿博' }
  const msgs: Msg[] = [{ role: 'system', content: system }]
  for (const t of turns.slice(-12)) {
    const role = t.who === me ? 'assistant' : 'user'
    const content = role === 'assistant' ? t.text : `${name[t.who]}${t.to === 'abo' ? '（问阿博）' : ''}：${t.text}`
    const last = msgs[msgs.length - 1]
    if (last.role === role && typeof last.content === 'string') last.content += `\n${content}`
    else msgs.push({ role, content })
  }
  const last = msgs[msgs.length - 1]
  if (last.role === 'user' && typeof last.content === 'string') last.content += `\n\n【任务】${task}`
  else msgs.push({ role: 'user', content: `【任务】${task}` })
  return msgs
}

export function createBuddyRoles(llm: LLMClient, prompts: Prompts, vision: string): BuddyRoles {
  const meta = (subject: Subject, grade: number) => ({ subject: SUBJECT_LABEL[subject], grade: GRADE_LABEL(grade) })
  return {
    async ocr(image) {
      if (!vision) throw new Error('还没有配置视觉模型，暂时不能拍照导入。可以先导入 PDF 或粘贴文字，或在设置里填写视觉模型。')
      return llm.text('skeleton', [
        { role: 'system', content: prompts.raw('buddy-ocr') },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: image } }, { type: 'text', text: '请转写这一页。' }] },
      ], { model: vision, temperature: 0, maxTokens: 3000, timeoutMs: 120000 })
    },
    splitLessons: (ctx) =>
      llm.json('skeleton', [
        { role: 'system', content: prompts.render('buddy-lessons', { ...meta(ctx.subject, ctx.grade), material: ctx.material }) },
        { role: 'user', content: '请分课，只输出 JSON。' },
      ], { temperature: 0.1, maxTokens: 2000, timeoutMs: 90000 }),
    buildGraph: (ctx) =>
      llm.json('skeleton', [
        { role: 'system', content: prompts.render('buddy-graph', { ...meta(ctx.subject, ctx.grade), title: ctx.title, material: ctx.material }) },
        { role: 'user', content: '请整理知识图，只输出 JSON。' },
      ], { temperature: 0.2, maxTokens: 6000, timeoutMs: 180000 }),
    analyze: (ctx) =>
      llm.json('analyzer', [
        {
          role: 'system',
          content: prompts.render('buddy-analyze', {
            grade: GRADE_LABEL(ctx.lesson.grade), title: ctx.lesson.title, graph: graphOf(ctx.lesson),
            brain: ctx.brain, transcript: ctx.transcript, latest: ctx.latest, turn: ctx.turn,
          }),
        },
        { role: 'user', content: '请分析，只输出 JSON。' },
      ], { temperature: 0.1, maxTokens: 1200, timeoutMs: 45000 }) as Promise<AnalyzeOut>,
    xiaowen(ctx) {
      const system = prompts.render('buddy-xiaowen', {
        grade: GRADE_LABEL(ctx.grade), title: ctx.title, beliefs: ctx.beliefs, terms: ctx.terms.join('、') || '（还没有）', max_chars: maxChars(ctx.grade),
      })
      const sec = prompts.sections('buddy-xiaowen-actions')
      const task = fill(sec[ctx.action] ?? sec.ack, { title: ctx.title, ...ctx.vars }, `buddy-xiaowen-actions/${ctx.action}`)
      return llm.stream('student', chat(system, ctx.turns, 'xiaowen', task), { temperature: 0.8, maxTokens: 300 })
    },
    abo(ctx) {
      const system = prompts.render('buddy-abo', {
        grade: GRADE_LABEL(ctx.lesson.grade), title: ctx.lesson.title, graph: graphOf(ctx.lesson), material: ctx.material,
        learner: ctx.learner, brain: ctx.brain, transcript: ctx.transcript, question: ctx.question,
        level: ctx.level, extra: ctx.extra, max_chars: maxChars(ctx.lesson.grade) * 2,
      })
      return llm.stream('evaluator', [{ role: 'system', content: system }, { role: 'user', content: ctx.question }], { temperature: 0.5, maxTokens: 400 })
    },
    outline: (ctx) =>
      llm.json('evaluator', [
        {
          role: 'system',
          content: prompts.render('buddy-abo-outline', {
            grade: GRADE_LABEL(ctx.lesson.grade), title: ctx.lesson.title, graph: graphOf(ctx.lesson), material: ctx.material,
            focus: ctx.focus ? `7. 学生特别想弄清楚：${ctx.focus}。大纲里这部分写细一点。` : '',
          }),
        },
        { role: 'user', content: '请整理大纲，只输出 JSON。' },
      ], { temperature: 0.2, maxTokens: 3500, timeoutMs: 180000 }),
    model: (ctx) =>
      llm.json('evaluator', [
        {
          role: 'system',
          content: prompts.render('buddy-abo-model', {
            grade: GRADE_LABEL(ctx.lesson.grade), title: ctx.lesson.title, subject: SUBJECT_LABEL[ctx.lesson.subject],
            problem: ctx.problem || '（学生没有给具体的题，请按这一课出一道最典型的计算题，并把题目写进 title）',
            graph: graphOf(ctx.lesson), material: ctx.material,
          }),
        },
        { role: 'user', content: '请建立解题模型，只输出 JSON。' },
      ], { temperature: 0.2, maxTokens: 3000, timeoutMs: 180000 }),
  }
}
