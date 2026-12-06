import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config'
import { createEngine } from '../src/core/engine'
import { createFileStore } from '../src/core/store'
import { createLLMClient } from '../src/roles/llm'
import { createPromptRoles } from '../src/roles/promptRoles'
import { createPromptLoader } from '../src/roles/prompts'

/** 假的 OpenAI 兼容接口：按系统提示词认出是哪个角色，返回固定内容，并记下所有请求。 */
type Req = { system: string; all: string; body: { response_format?: unknown; stream?: boolean } }
const reqs: Req[] = []
let rejectedJsonMode = false
const SECRET = '暗号ZX9'

const skeleton = {
  concept: '光合作用', type: 'mechanism', depth: '入门', definition: `定义${SECRET}`,
  points: [
    { id: 'P1', level: 'core', text: '需要光', source: '通用知识' },
    { id: 'P2', level: 'core', text: '原料是二氧化碳和水', source: '通用知识' },
    { id: 'P3', level: 'core', text: '产物是糖和氧气', source: '通用知识' },
  ],
  steps: [{ id: 'S1', text: '叶绿素吸收光能' }], prerequisites: ['叶绿素：吸收光的物质'],
  misconceptions: [{ id: 'M1', wrong: '氧气来自二氧化碳', fact: `${SECRET}来自水` }],
  confusables: [], boundaries: [], examples: [], conflicts: [], split_suggestion: [],
  transfer_questions: [{ q: '没有光会怎样？', answer_points: [SECRET] }],
}

const server = createServer(async (req, res) => {
  let raw = ''
  for await (const c of req) raw += c
  const body = JSON.parse(raw)
  const msgs = body.messages as { content: string }[]
  const system = msgs[0].content
  const all = msgs.map((m) => m.content).join('\n')
  reqs.push({ system, all, body })
  const reply = (o: unknown) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: typeof o === 'string' ? o : JSON.stringify(o) } }] }))
  }
  const userTurn = Number(system.match(/#(\d+) \[用户\] [^\n]*晒太阳就长出糖/)?.[1] ?? 2)

  if (system.includes('提前准备一份"知识骨架"')) {
    if (body.response_format && !rejectedJsonMode) {
      rejectedJsonMode = true
      res.writeHead(400)
      return res.end('response_format is not supported by this model')
    }
    return reply(`好的，骨架如下：\n\`\`\`json\n${JSON.stringify(skeleton)}\n\`\`\``)
  }
  if (system.includes('正在旁听')) {
    return reply({
      issues: [{ id: 'I1', type: 'skipped_step', severity: 'high', points: ['S1'], quote: { turn: userTurn, text: '晒太阳就长出糖' },
        note: '暗号QK7：没讲光能', askable: true, status: 'open' }],
      coverage: { P1: 'partial' }, learned_terms_add: ['叶绿素'],
      next_action: { type: 'ask', issue_id: 'I1', question_style: 'why_between', confusion: '太阳和糖之间发生了什么' },
    })
  }
  if (system.startsWith('你叫')) {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const d of ['<think>想想', '</think>诶，', '中间发生了', '什么？']) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: d } }] })}\n\n`)
    }
    res.write('data: [DONE]\n\n')
    return res.end()
  }
  if (system.includes('提出了异议')) return reply({ decision: 'maintain', message: '这一步确实没讲到。' })
  if (system.includes('严格但友善')) {
    const lv = (level: number | null) => ({ level, reason: '理由' })
    return reply({
      verdict: '主线有了，但中间跳了一步。',
      dimensions: { accuracy: lv(4), completeness: lv(3), coherence: lv(2), accessibility: lv(3), examples: lv(1), responsiveness: lv(null) },
      errors: [{ quote: { turn: 2, text: '这句话用户根本没说过' }, problem: '编造的', correction: 'c', basis: '通用知识', severity: 'high', confidence: 'high' }],
      skipped_steps: [{ quote: { turn: userTurn, text: '晒太阳就长出糖' }, from: '晒太阳', to: '长出糖', missing: '光能被吸收',
        where_novice_stuck: '不知道太阳怎么变成糖', filled_after_question: false }],
      missing: [{ point: 'P3' }, { point: 'P99' }], unclear: [], gaps: [], strengths: [], self_corrected: [],
      next_steps: ['回看资料'], review_card: { front: '光合作用需要什么？', back: '光、二氧化碳和水' }, notes: [],
    })
  }
  if (system.includes('请你给一句提示')) return reply('想想能量是从哪里来的')
  res.writeHead(500)
  res.end('unknown role')
})

const dir = mkdtempSync(join(tmpdir(), 'feynman-llm-'))
const U = '11111111-2222-4333-8444-555555555555'
let engine: ReturnType<typeof createEngine>

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  const llm = createLLMClient({
    baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test', jsonMode: true,
    models: { skeleton: 'm', analyzer: 'm', student: 'm', evaluator: 'm' },
    extraBody: { skeleton: {}, analyzer: {}, student: {}, evaluator: {} },
  })
  engine = createEngine(createFileStore(dir), createPromptRoles(llm, createPromptLoader(loadConfig().promptsDir)), false)
})
afterAll(() => {
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('真实模型路径（用假接口）', () => {
  it('跑通一次讲解：提示词变量都填上、JSON 模式不支持时自动降级、过滤 <think>、丢弃编造的引文', async () => {
    const id = await engine.create(U, { concept: '光合作用', depth: 'intro', persona: 'layman', mode: 'text', duration: 5, selfRating: 4 })
    expect(await engine.prepare(U, id, false)).toEqual({ status: 'ready' })
    let opening = ''
    await engine.open(U, id, (e) => { if (e.type === 'student_end') opening = e.turn.text })
    expect(opening).toBe('诶，中间发生了什么？')

    await engine.turn(U, id, '植物晒太阳就长出糖。叶绿素就是吸收光的东西。', 'normal', () => {})
    let action = ''
    await engine.turn(U, id, '', 'done_explaining', (e) => { if (e.type === 'student_start') action = e.action })
    expect(action).toBe('ask')
    const s = await engine.get(U, id)
    expect(s.learnedTerms).toContain('叶绿素')
    expect(s.questionsAsked).toBe(1)
    expect(await engine.hint(U, id)).toBe('想想能量是从哪里来的')

    const r = (await engine.finish(U, id)).report!
    expect(r.errors).toHaveLength(0)
    expect(r.vetoed).toBe(false)
    expect(r.skipped[0].quote.text).toBe('晒太阳就长出糖')
    expect(r.missing.map((m) => m.point)).toEqual(['P3'])
    expect(r.total).toBe(71)
    expect(r.verdict).toBe('mostly')

    const after = (await engine.dispute(U, id, r.skipped[0].id, '我讲了的')).report!
    expect(after.skipped[0].dispute?.status).toBe('maintained')
    expect(after.total).toBe(71)
  })

  it('学生从没见过答案和助教的内部说明', () => {
    const student = reqs.filter((r) => r.system.startsWith('你叫'))
    expect(student.length).toBeGreaterThanOrEqual(3)
    for (const r of student) {
      expect(r.all).not.toContain(SECRET)
      expect(r.all).not.toContain('QK7')
    }
    expect(student.some((r) => r.all.includes('太阳和糖之间发生了什么'))).toBe(true)
    expect(reqs.filter((r) => r.system.includes('正在旁听')).every((r) => r.all.includes(SECRET))).toBe(true)
  })

  it('所有提示词的变量都填上了；JSON 模式被拒后不再发送', () => {
    for (const r of reqs) expect(r.all).not.toMatch(/\{\{\w+\}\}/)
    const sk = reqs.filter((r) => r.system.includes('提前准备一份"知识骨架"'))
    expect(sk[0].body.response_format).toBeTruthy()
    expect(sk[1].body.response_format).toBeUndefined()
  })
})
