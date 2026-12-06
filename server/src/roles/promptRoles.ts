import { DEPTH_LABEL, PERSONAS, type Issue, type Skeleton } from '../../../shared/types'
import { formatTranscript } from '../core/util'
import type { LLMClient, Msg } from './llm'
import { fill, type createPromptLoader } from './prompts'
import { STYLE_HINT, type AnalyzerOutput, type RecheckOutput, type Roles, type StudentCtx } from './types'

type Prompts = ReturnType<typeof createPromptLoader>

const STAGE_TEXT: Record<string, string> = {
  summary: '学习者刚用一两句话做了概括',
  explain: '学习者正在自由讲解',
  probe: '学生正在追问，学习者在回答',
  teach_back: '学生刚复述完，学习者在确认或纠正',
}

const skeletonJson = (s: Skeleton) => JSON.stringify(s)
const issuesJson = (issues: Issue[]) =>
  JSON.stringify(issues.map(({ confusion: _c, lastStyle: _l, ...rest }) => rest))

/** 真实模型版的四个角色：把上下文填进 server/prompts 下的提示词，调用 OpenAI 兼容接口。 */
export function createPromptRoles(llm: LLMClient, prompts: Prompts): Roles {
  function studentMessages(ctx: StudentCtx): Msg[] {
    const p = PERSONAS[ctx.persona]
    const system = prompts.render('student-system', {
      name: ctx.name, concept: ctx.concept, background: p.background,
      learned_terms: ctx.learnedTerms.join('、') || '（还没有）', max_chars: p.maxChars,
    })
    const sec = prompts.sections('student-actions')
    const vars = {
      concept: ctx.concept,
      confusion: ctx.confusion ?? ctx.retakeConfusion ?? '',
      style_hint: STYLE_HINT[ctx.style ?? 'why'],
      transfer_question: ctx.transferQuestion ?? '',
      open_confusions: ctx.openConfusions?.length ? ctx.openConfusions.join('；') : '（没有）',
    }
    const key = ctx.action === 'opening' && ctx.retakeConfusion ? 'opening_retake' : ctx.action
    let task = ''
    if (ctx.dontKnow) task += `${sec.prefix_dont_know}\n`
    if (ctx.aha) task += `${sec.prefix_aha}\n`
    task += fill(sec[key] ?? sec.ask, vars, `student-actions/${key}`)

    const msgs: Msg[] = [{ role: 'system', content: system }]
    for (const t of ctx.turns) {
      const role = t.who === 'user' ? 'user' : 'assistant'
      const last = msgs[msgs.length - 1]
      if (last.role === role) last.content += `\n${t.text}`
      else msgs.push({ role, content: t.text })
    }
    const last = msgs[msgs.length - 1]
    if (last.role === 'user') last.content += `\n\n【任务】${task}`
    else msgs.push({ role: 'user', content: `${msgs.length === 1 ? '（课程开始）\n\n' : ''}【任务】${task}` })
    if (msgs[1]?.role === 'assistant') msgs.splice(1, 0, { role: 'user', content: '（课程开始）' })
    return msgs
  }

  return {
    buildSkeleton: (ctx) =>
      llm.json('skeleton', [{
        role: 'system',
        content: prompts.render('skeleton', {
          concept: ctx.concept, depth: DEPTH_LABEL[ctx.depth], duration: ctx.duration, material: ctx.material || '（无）',
        }),
      }, { role: 'user', content: '请生成知识骨架，只输出 JSON。' }], { temperature: 0.2, maxTokens: 2500, timeoutMs: 90000 }),

    analyze: (ctx) =>
      llm.json('analyzer', [{
        role: 'system',
        content: prompts.render('analyzer', {
          concept: ctx.concept, depth: DEPTH_LABEL[ctx.depth], skeleton_json: skeletonJson(ctx.skeleton),
          material_chunks: ctx.material || '（无）', issues_json: issuesJson(ctx.issues),
          learned_terms: ctx.learnedTerms.join('、') || '（还没有）', questions_left: ctx.questionsLeft,
          stage: STAGE_TEXT[ctx.stage] ?? ctx.stage, last_style: ctx.lastStyle ?? '（还没问过）',
          carry_over: ctx.carryOver.join('；') || '（无）', transcript: formatTranscript(ctx.turns),
        }),
      }, { role: 'user', content: '请分析最新的发言，只输出 JSON。' }], { temperature: 0.1, maxTokens: 1500, timeoutMs: 45000 }) as Promise<AnalyzerOutput>,

    student: (ctx) => llm.stream('student', studentMessages(ctx), { temperature: 0.8, maxTokens: 300 }),

    async hint(ctx) {
      const text = await llm.text('analyzer', [{
        role: 'system',
        content: prompts.render('hint', {
          concept: ctx.concept, skeleton_json: skeletonJson(ctx.skeleton), material_chunks: ctx.material || '（无）',
          current_confusion: ctx.currentIssue?.confusion ?? '（无）', last_turns: formatTranscript(ctx.turns.slice(-4)),
        }),
      }, { role: 'user', content: '请给一句提示。' }], { temperature: 0.4, maxTokens: 120, timeoutMs: 30000 })
      return text.replace(/^["「“']+|["」”']+$/g, '').trim()
    },

    evaluate: (ctx) =>
      llm.json('evaluator', [{
        role: 'system',
        content: prompts.render('evaluator', {
          concept: ctx.concept, depth: DEPTH_LABEL[ctx.depth], skeleton_json: skeletonJson(ctx.skeleton),
          material_chunks: ctx.material || '（无）', issues_json: issuesJson(ctx.issues),
          out_of_scope: ctx.outOfScope.join('；') || '（无）', transcript: formatTranscript(ctx.turns),
          rubric: prompts.raw('rubric'),
        }),
      }, { role: 'user', content: '请写诊断报告，只输出 JSON。' }], { temperature: 0.1, maxTokens: 3500, timeoutMs: 150000 }),

    recheck: (ctx) =>
      llm.json('evaluator', [{
        role: 'system',
        content: prompts.render('recheck', {
          concept: ctx.concept, depth: DEPTH_LABEL[ctx.depth], skeleton_json: skeletonJson(ctx.skeleton),
          material_chunks: ctx.material || '（无）', transcript: formatTranscript(ctx.turns),
          item_json: JSON.stringify(ctx.item), reason: ctx.reason,
        }),
      }, { role: 'user', content: '请重新核查，只输出 JSON。' }], { temperature: 0.1, maxTokens: 400, timeoutMs: 60000 }) as Promise<RecheckOutput>,
  }
}
