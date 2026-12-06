import { describe, expect, it } from 'vitest'
import { illusionLabel, score } from '../../shared/scoring'
import type { DimKey, DimScore, Issue, Level, Skeleton, Turn } from '../../shared/types'
import { chunkMaterial, selectChunks } from '../src/core/material'
import { capAsked, decide, explainedIn, mergeAnalysis, pickIssue } from '../src/core/select'
import { buildReport } from '../src/core/report'
import type { Session } from '../src/core/store'
import { extractJson, verifyQuote } from '../src/core/util'
import { createPromptLoader, fill } from '../src/roles/prompts'
import { loadConfig } from '../src/config'

const dims = (a: Level, b: Level, c: Level, d: Level, e: Level, f: Level | null): Record<DimKey, DimScore> => ({
  accuracy: { level: a, reason: '' }, completeness: { level: b, reason: '' }, coherence: { level: c, reason: '' },
  accessibility: { level: d, reason: '' }, examples: { level: e, reason: '' }, responsiveness: { level: f, reason: '' },
})
const turns: Turn[] = [
  { n: 1, who: 'student', text: '你好呀！', at: 0 },
  { n: 2, who: 'user', text: '今天讲光合作用，就是植物自己给自己做饭。', at: 0 },
  { n: 3, who: 'user', text: '植物在阳光下晒一晒，就长出了糖。', at: 0 },
  { n: 4, who: 'user', text: '然后它会放出氧气，氧气是从二氧化碳里分出来的。', at: 0 },
]
const sk = {
  concept: '光合作用', type: 'mechanism', depth: '入门', definition: '', prerequisites: [], confusables: [], boundaries: [],
  examples: [], conflicts: [], split_suggestion: [],
  points: [{ id: 'P1', level: 'core', text: 'a', source: '' }, { id: 'P2', level: 'minor', text: 'b', source: '' }],
  steps: [{ id: 'S1', text: 's' }], misconceptions: [{ id: 'M1', wrong: 'w', fact: 'f' }],
  transfer_questions: [{ q: '如果没有光会怎样？', answer_points: [] }],
} as Skeleton
const issue = (o: Partial<Issue>): Issue => ({
  id: 'I1', type: 'skipped_step', severity: 'high', confidence: 'high', points: ['S1'],
  quote: { turn: 3, text: '晒一晒，就长出了糖' }, note: '', askable: true, asked: 0, status: 'open', ...o,
})

describe('评分', () => {
  it('与提示词文档 5.3 的示例一致：68.75 → 69 分，实测 3.4，部分讲明白', () => {
    expect(score(dims(2, 3, 3, 3, 3, 3), true)).toEqual({ total: 69, measured: 3.4, verdict: 'partial' })
  })
  it('一票否决把"讲明白了"压到"部分讲明白"', () => {
    expect(score(dims(4, 4, 4, 4, 4, 4), false).verdict).toBe('clear')
    expect(score(dims(4, 4, 4, 4, 4, 4), true).verdict).toBe('partial')
  })
  it('应对追问为 null 时按比例重分权重', () => {
    expect(score(dims(4, 4, 4, 4, 4, null), false).total).toBe(100)
    expect(score(dims(1, 1, 1, 1, 1, null), false).total).toBe(25)
  })
  it('自评偏差说法', () => {
    expect(illusionLabel(2).label).toBe('错觉不小')
    expect(illusionLabel(0).label).toBe('判断很准')
    expect(illusionLabel(-1).label).toBe('太谦虚啦')
  })
})

describe('引文校验', () => {
  it('忽略标点空格，允许相邻 ±1 条', () => {
    expect(verifyQuote({ turn: 3, text: '晒一晒 就长出了糖' }, turns)).toEqual({ turn: 3, text: '晒一晒 就长出了糖' })
    expect(verifyQuote({ turn: 3, text: '氧气是从二氧化碳里分出来的' }, turns)?.turn).toBe(4)
  })
  it('拒绝编造的、太短的、学生说的', () => {
    expect(verifyQuote({ turn: 3, text: '植物喝水' }, turns)).toBeNull()
    expect(verifyQuote({ turn: 3, text: '糖' }, turns)).toBeNull()
    expect(verifyQuote({ turn: 1, text: '你好呀' }, turns)).toBeNull()
    expect(verifyQuote('乱写', turns)).toBeNull()
  })
})

describe('JSON 提取', () => {
  it('处理代码围栏、<think> 和前后说明', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(extractJson('<think>想一想 {x}</think>好的：{"a":{"b":"}"}} 以上')).toEqual({ a: { b: '}' } })
    expect(() => extractJson('没有')).toThrow()
  })
})

describe('资料切块', () => {
  it('按段落编号，太长时按相关度挑块', () => {
    const cs = chunkMaterial('第一段讲光合作用。\n\n第二段讲呼吸作用。')
    expect(cs.map((c) => c.n)).toEqual([1, 2])
    const long = Array.from({ length: 30 }, (_, i) => (i === 17 ? '叶绿素吸收光能。'.repeat(20) : '无关内容。'.repeat(40))).join('\n')
    const picked = selectChunks(chunkMaterial(long), '叶绿素 光能', 400)
    expect(picked.some((c) => c.text.includes('叶绿素'))).toBe(true)
  })
})

describe('提示词', () => {
  it('缺变量会报错，插入的值不会被再次展开', () => {
    expect(() => fill('{{a}}{{b}}', { a: 1 })).toThrow(/缺少变量 b/)
    expect(fill('{{a}}', { a: '{{b}}' })).toBe('{{b}}')
  })
  it('学生指令的每个段落都能取到', () => {
    const p = createPromptLoader(loadConfig().promptsDir)
    const sec = p.sections('student-actions')
    for (const k of ['opening', 'opening_retake', 'invite', 'backchannel', 'ask', 'transfer', 'teach_back', 'end', 'prefix_aha', 'prefix_dont_know']) {
      expect(sec[k], k).toBeTruthy()
    }
    expect(p.raw('rubric')).toContain('准确性')
  })
})

describe('合并助教输出', () => {
  it('收下引文属实的新漏洞，丢弃编造的', () => {
    const m = mergeAnalysis([], {
      issues: [
        { id: 'I1', type: 'skipped_step', severity: 'high', points: ['S1', 'X9'], quote: { turn: 3, text: '晒一晒，就长出了糖' }, status: 'open' },
        { id: 'I2', type: 'factual_error', quote: { turn: 4, text: '植物不喝水' } },
        { id: 'I3', type: 'made_up', quote: { turn: 4, text: '放出氧气' } },
      ],
    }, turns, sk, {}, [])
    expect(m.issues.map((i) => i.id)).toEqual(['I1'])
    expect(m.issues[0].points).toEqual(['S1'])
  })
  it('已解决的不会被改回 open，覆盖度只升不降，重复的不重复记', () => {
    const prev = [issue({ status: 'resolved', asked: 1 })]
    const m = mergeAnalysis(prev, {
      issues: [{ id: 'I1', status: 'open' }, { id: 'I5', type: 'skipped_step', quote: { turn: 3, text: '就长出了糖' } }],
      coverage: { P1: 'partial' },
    }, turns, sk, { P1: 'covered' }, [])
    expect(m.issues).toHaveLength(1)
    expect(m.issues[0].status).toBe('resolved')
    expect(m.issues[0].asked).toBe(1)
    expect(m.coverage.P1).toBe('covered')
    expect(m.idMap.get('I5')).toBe('I1')
  })
  it('开场概括不记"漏讲""含糊"；只有真解释过的词才进学生的笔记本', () => {
    const t2: Turn[] = [...turns, { n: 5, who: 'user', text: '叶子里有一种绿色的东西叫叶绿素，它能吸收阳光。', at: 0 }]
    const m = mergeAnalysis([], {
      issues: [
        { id: 'I1', type: 'missing_point', quote: { turn: 2, text: '就是植物自己给自己做饭' } },
        { id: 'I2', type: 'vague', quote: { turn: 2, text: '自己给自己做饭' } },
        { id: 'I3', type: 'missing_point', quote: { turn: 3, text: '就长出了糖' } },
      ],
      learned_terms_add: ['阳光', '叶绿素', '二氧化碳', '糖'],
    }, t2, sk, {}, [])
    expect(m.issues.map((i) => i.id)).toEqual(['I3'])
    expect(m.learnedTerms).toEqual(['叶绿素'])
    expect(explainedIn('损失函数', '损失函数就是衡量错多少的数')).toBe(true)
    expect(explainedIn('二氧化碳', '植物从空气里吸进二氧化碳，从根吸上来水')).toBe(false)
  })
  it('同一句话已经判为讲错，就不再列进"没讲清"', () => {
    const s = { skeleton: sk, turns, coverage: {}, demo: false } as unknown as Session
    const lv = { level: 3, reason: '' }
    const { report } = buildReport({
      dimensions: { accuracy: lv, completeness: lv, coherence: lv, accessibility: lv, examples: lv, responsiveness: lv },
      errors: [{ quote: { turn: 4, text: '氧气是从二氧化碳里分出来的' }, problem: '讲反了', severity: 'high' }],
      unclear: [{ quote: { turn: 4, text: '二氧化碳里分出来的' }, problem: '重复' }, { quote: { turn: 3, text: '就长出了糖' }, problem: '含糊' }],
    }, s, [], 'test')
    expect(report.errors).toHaveLength(1)
    expect(report.unclear.map((u) => u.quote.turn)).toEqual([3])
  })
  it('同一个漏洞追问 2 次还没补上，标为未解决', () => {
    const is = [issue({ asked: 2 })]
    capAsked(is)
    expect(is[0].status).toBe('unresolved')
    expect(pickIssue(is, sk)).toBeNull()
  })
})

describe('决定下一步', () => {
  const base = {
    kind: 'normal' as const, analysis: null, idMap: new Map<string, string>(), skeleton: sk,
    transferAsked: false, lastStyle: null, explainTurns: 1, explainChars: 40,
  }
  it('概括后请用户展开；讲解中简短回应；讲完才追问', () => {
    expect(decide({ ...base, stage: 'summary', issues: [], questionsLeft: 5 }).action).toBe('invite')
    expect(decide({ ...base, stage: 'explain', issues: [issue({})], questionsLeft: 5 }).action).toBe('backchannel')
    const d = decide({ ...base, stage: 'explain', kind: 'done_explaining', issues: [issue({})], questionsLeft: 5 })
    expect(d.action).toBe('ask')
    expect(d.confusion).toContain('晒一晒')
    expect(d.confusion).not.toContain('能量')
  })
  it('问题用完先出迁移题，再复述，复述后结束', () => {
    expect(decide({ ...base, stage: 'probe', issues: [issue({})], questionsLeft: 0 }).action).toBe('transfer')
    expect(decide({ ...base, stage: 'probe', issues: [], questionsLeft: 3, transferAsked: true }).action).toBe('teach_back')
    expect(decide({ ...base, stage: 'teach_back', issues: [], questionsLeft: 3 }).action).toBe('end')
  })
  it('不连续用同一种问法', () => {
    const d = decide({ ...base, stage: 'probe', issues: [issue({})], questionsLeft: 3, lastStyle: 'why_between' })
    expect(d.style).not.toBe('why_between')
  })
})
