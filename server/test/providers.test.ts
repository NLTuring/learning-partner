import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CASES, FLAW_LABEL } from '../src/eval/cases'
import { runCase } from '../src/eval/run'
import { resolveASR, resolveLLM, type LLMSettings } from '../src/providers'
import { findDemoConcept } from '../src/roles/demoData'
import { createDemoRoles } from '../src/roles/demoRoles'
import { createLLMClient, type Msg } from '../src/roles/llm'

const envOf = (o: Record<string, string>) => (k: string, d = '') => o[k] ?? d

describe('厂商预设', () => {
  it('DeepSeek：只填密钥就能用，默认关闭思考', () => {
    const r = resolveLLM(envOf({ DEEPSEEK_API_KEY: 'sk-x' }))
    expect(r.error).toBeNull()
    expect(r.settings.baseUrl).toBe('https://api.deepseek.com')
    expect(r.settings.models.student).toBe('deepseek-flash')
    expect(r.settings.extraBody.analyzer).toEqual({ thinking: { type: 'disabled' } })
    expect(r.settings.deep).toEqual({})
  })
  it('通义千问用 enable_thinking；evaluator 模式只给备课和评审打开思考', () => {
    const r = resolveLLM(envOf({ LLM_PROVIDER: 'qwen', LLM_API_KEY: 'k', LLM_THINKING: 'evaluator' }))
    expect(r.settings.extraBody.student).toEqual({ enable_thinking: false })
    expect(r.settings.extraBody.evaluator).toEqual({ enable_thinking: true })
    expect(r.settings.deep).toEqual({ skeleton: true, evaluator: true })
  })
  it('豆包没填模型名时给出提示（服务按演示模式运行）', () => {
    const r = resolveLLM(envOf({ LLM_PROVIDER: 'doubao', ARK_API_KEY: 'k' }))
    expect(r.error).toMatch(/LLM_MODEL/)
    expect(r.error).toMatch(/火山方舟/)
  })
  it('按角色覆盖模型、自定义接口、附加请求字段、填错的情况', () => {
    const r = resolveLLM(envOf({ LLM_BASE_URL: 'http://x/v1/', LLM_API_KEY: 'k', LLM_MODEL: 'm', LLM_MODEL_STUDENT: 's', LLM_EXTRA_BODY: '{"top_p":0.9}' }))
    expect(r.provider).toBe('custom')
    expect(r.settings.baseUrl).toBe('http://x/v1')
    expect(r.settings.models).toEqual({ skeleton: 'm', analyzer: 'm', student: 's', evaluator: 'm' })
    expect(r.settings.extraBody.student).toEqual({ top_p: 0.9 })
    expect(resolveLLM(envOf({ LLM_PROVIDER: 'foo', LLM_API_KEY: 'k' })).error).toMatch(/不认识/)
    expect(resolveLLM(envOf({ LLM_API_KEY: 'k', LLM_EXTRA_BODY: '{bad' })).error).toMatch(/JSON/)
    expect(resolveLLM(envOf({})).error).toBeNull()
  })
  it('语音识别：硅基流动复用它的密钥', () => {
    expect(resolveASR(envOf({ ASR_PROVIDER: 'siliconflow', SILICONFLOW_API_KEY: 'k' }))?.model).toBe('FunAudioLLM/SenseVoiceSmall')
    expect(resolveASR(envOf({ ASR_PROVIDER: 'siliconflow' }))).toBeNull()
    expect(resolveASR(envOf({}))).toBeNull()
  })
})

type Handler = (body: Record<string, unknown>, res: ServerResponse, n: number) => void
let handler: Handler = () => {}
let calls: Record<string, unknown>[] = []
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const c of req) raw += c
  const body = JSON.parse(raw) as Record<string, unknown>
  calls.push(body)
  handler(body, res, calls.length)
})
let port = 0
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  port = (server.address() as AddressInfo).port
})
afterAll(() => server.close())

const ROLES4 = { skeleton: {}, analyzer: { thinking: { type: 'disabled' } }, student: {}, evaluator: {} }
const client = (o: Partial<LLMSettings> = {}) => createLLMClient({
  baseUrl: `http://127.0.0.1:${port}`, apiKey: 'k', jsonMode: true,
  models: { skeleton: 'm', analyzer: 'm', student: 'm', evaluator: 'm' }, extraBody: ROLES4, ...o,
})
const msgs: Msg[] = [{ role: 'user', content: 'x' }]
const ok = (res: ServerResponse, content: string, extra: Record<string, unknown> = {}) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ choices: [{ message: { content, ...extra }, finish_reason: 'stop' }] }))
}
const fail = (res: ServerResponse, status: number, body: string) => {
  res.writeHead(status)
  res.end(body)
}
const sse = (res: ServerResponse, chunks: unknown[]) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`)
  res.end('data: [DONE]\n\n')
}
const collect = async (it: AsyncIterable<string>) => {
  let t = ''
  for await (const d of it) t += d
  return t
}

describe('模型客户端', () => {
  it('把角色的附加字段放进请求；思考模式的角色放宽输出上限', async () => {
    calls = []
    handler = (_b, res) => ok(res, '{"a":1}')
    await client().json('analyzer', msgs, { maxTokens: 100 })
    expect(calls[0].thinking).toEqual({ type: 'disabled' })
    expect(calls[0].response_format).toEqual({ type: 'json_object' })
    expect(calls[0].max_tokens).toBe(100)
    await client({ deep: { evaluator: true } }).json('evaluator', msgs, { maxTokens: 100 })
    expect(calls[1].max_tokens).toBe(8000)
  })
  it('限流时自动重试；模型不接受 temperature 时去掉再发', async () => {
    calls = []
    handler = (_b, res, n) => (n === 1 ? fail(res, 429, 'rate limit') : ok(res, '你好'))
    expect(await client().text('student', msgs)).toBe('你好')
    expect(calls).toHaveLength(2)
    calls = []
    handler = (b, res) => ('temperature' in b ? fail(res, 400, '{"error":{"message":"temperature is not supported"}}') : ok(res, '好'))
    const c = client()
    expect(await c.text('student', msgs)).toBe('好')
    expect(await c.text('student', msgs)).toBe('好')
    expect(calls).toHaveLength(3)
  })
  it('常见错误翻译成中文说明', async () => {
    handler = (_b, res) => fail(res, 401, '{"error":{"message":"Authentication Fails"}}')
    await expect(client().text('student', msgs)).rejects.toThrow(/密钥/)
    handler = (_b, res) => fail(res, 400, '{"error":{"message":"Model Not Exist"}}')
    await expect(client().text('student', msgs)).rejects.toThrow(/找不到模型/)
    handler = (_b, res) => fail(res, 402, 'Insufficient Balance')
    await expect(client().text('student', msgs)).rejects.toThrow(/余额/)
    handler = (_b, res) => ok(res, '', { reasoning_content: '想了很久' })
    await expect(client().text('evaluator', msgs)).rejects.toThrow(/只输出了思考过程/)
  })
  it('流式：滤掉 <think>；只有思考没有答案、中途报错都能识别', async () => {
    handler = (_b, res) => sse(res, [{ choices: [{ delta: { content: '<think>嗯' } }] }, { choices: [{ delta: { content: '</think>你好' } }] }])
    expect(await collect(client().stream('student', msgs))).toBe('你好')
    handler = (_b, res) => sse(res, [{ choices: [{ delta: { reasoning_content: '想' } }] }])
    await expect(collect(client().stream('student', msgs))).rejects.toThrow(/只输出了思考过程/)
    handler = (_b, res) => sse(res, [{ error: { message: 'content filter triggered' } }])
    await expect(collect(client().stream('student', msgs))).rejects.toThrow(/content filter/)
  })
})

describe('冒烟评测剧本（用演示规则跑，检验剧本和检查项本身）', () => {
  for (const c of CASES.filter((x) => x.demoReady)) {
    it(c.title, async () => {
      const r = await runCase(c, createDemoRoles(0), true)
      expect(r.error).toBeUndefined()
      const failed = r.checks.filter((k) => !k.ok)
      expect(failed, JSON.stringify(failed)).toEqual([])
    })
  }
})

describe('冒烟评测测试集的结构', () => {
  it('剧本 id 不重复，覆盖四种概念类型和六种埋法，有正确讲法测误报', () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length)
    expect(new Set(CASES.map((c) => c.type))).toEqual(new Set(['mechanism', 'definition', 'principle', 'method']))
    expect(new Set(CASES.flatMap((c) => c.planted.map((f) => f.kind)))).toEqual(new Set(Object.keys(FLAW_LABEL)))
    expect(CASES.filter((c) => !c.planted.length).length).toBeGreaterThanOrEqual(CASES.length / 4)
  })
  it('埋的漏洞能在原文里定位，期望和剧本一致', () => {
    const problems: string[] = []
    for (const c of CASES) {
      const said = `${c.summary}\n${c.explain}`
      if (c.planted.length > 3) problems.push(`${c.id}：埋了 ${c.planted.length} 个漏洞，超过 3 个`)
      if (!c.planted.length !== !!c.expect.noErrors) problems.push(`${c.id}：正确讲法才检查"没有被判讲错"`)
      if (c.demoReady && !findDemoConcept(c.concept)) problems.push(`${c.id}：标了 demoReady，演示规则却不认识"${c.concept}"`)
      if (!c.fallback.length || new Set(c.fallback).size !== c.fallback.length) problems.push(`${c.id}：fallback 要有几句不重复的话轮换`)
      for (const f of c.planted) {
        if ((f.kind === 'no_example') === !!f.at) problems.push(`${c.id}：${f.kind} ${f.at ? '不该' : '要'}填 at`)
        if (f.at && said.split(f.at).length !== 2) problems.push(`${c.id}：「${f.at}」要在 summary 或 explain 里恰好出现一次`)
        if (f.fix && !c.replies.some((r) => r.say.includes(f.fix!))) problems.push(`${c.id}：改正的话「${f.fix}」不在 replies 里`)
      }
    }
    expect(problems).toEqual([])
  })
})
