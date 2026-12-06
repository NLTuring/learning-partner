import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveLLM, savedEnv, type LLMSettings } from '../src/providers'
import { anthropicBody, messagesUrl, toAnthropic } from '../src/roles/anthropic'
import { createLLMClient } from '../src/roles/llm'

const env = (v: Record<string, string>) => (k: string, d = '') => v[k] ?? d

const S: LLMSettings = {
  baseUrl: 'https://api.example.com', apiKey: 'k', jsonMode: true, format: 'anthropic', effort: 'max',
  models: { skeleton: 'm', analyzer: 'm', student: 'm', evaluator: 'm' },
  extraBody: { skeleton: {}, analyzer: {}, student: {}, evaluator: {} },
}

describe('Anthropic Messages 格式', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('自定义接口可以选 Anthropic 格式和推理强度', () => {
    const r = resolveLLM(savedEnv(env({}), { provider: 'custom', apiKey: 'sk', baseUrl: 'https://api.example.com', model: 'claude-x', format: 'anthropic', effort: 'max' }))
    expect(r.error).toBeNull()
    expect(r.settings.format).toBe('anthropic')
    expect(r.settings.effort).toBe('max')
    expect(r.settings.deep?.student).toBe(true)
    // 预设厂商仍是 OpenAI 兼容
    expect(resolveLLM(env({ LLM_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'x', LLM_API_FORMAT: 'anthropic' })).settings.format).toBe('openai')
    expect(resolveLLM(env({ LLM_PROVIDER: 'custom', LLM_BASE_URL: 'https://a.b', LLM_API_KEY: 'x', LLM_MODEL: 'm', LLM_API_FORMAT: 'anthropic', LLM_EFFORT: 'huge' })).error).toMatch(/LLM_EFFORT/)
  })

  it('接口地址：没写 /v1 的补上', () => {
    expect(messagesUrl('https://api.example.com')).toBe('https://api.example.com/v1/messages')
    expect(messagesUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1/messages')
  })

  it('消息换算：system 单独放，同角色合并，图片转 image 块', () => {
    const m = toAnthropic([
      { role: 'system', content: '你是小问' },
      { role: 'assistant', content: '你好' },
      { role: 'user', content: '讲一下' },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }, { type: 'text', text: '这一页' }] },
    ])
    expect(m.system).toBe('你是小问')
    expect(m.messages.map((x) => x.role)).toEqual(['user', 'assistant', 'user'])
    expect(m.messages[2].content[1]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } })
  })

  it('开了推理强度：自适应思考 + effort，不发 temperature，输出上限放宽', () => {
    const b = anthropicBody(S, 'student', [{ role: 'user', content: 'hi' }], { model: 'm', maxTokens: 300, temperature: 0.8 })
    expect(b.thinking).toEqual({ type: 'adaptive' })
    expect(b.output_config).toEqual({ effort: 'max' })
    expect(b.temperature).toBeUndefined()
    expect(b.max_tokens).toBeGreaterThan(300)
    const off = anthropicBody({ ...S, effort: '' }, 'student', [{ role: 'user', content: 'hi' }], { model: 'm', maxTokens: 300, temperature: 0.8 })
    expect(off.thinking).toBeUndefined()
    expect(off.temperature).toBe(0.8)
  })

  it('非流式：只取正文，丢掉思考过程', async () => {
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: '想一想' }, { type: 'text', text: '{"ok":true}' }], stop_reason: 'end_turn' }), { status: 200 })
    })
    const j = await createLLMClient(S).json('analyzer', [{ role: 'system', content: 'sys' }, { role: 'user', content: '输出 JSON' }])
    expect(j).toEqual({ ok: true })
    expect(calls[0].url).toBe('https://api.example.com/v1/messages')
    expect(calls[0].headers['x-api-key']).toBe('k')
    expect(calls[0].headers['anthropic-version']).toBe('2023-06-01')
    expect(calls[0].body.system).toBe('sys')
    expect(calls[0].body.output_config).toEqual({ effort: 'max' })
  })

  it('流式：只吐正文增量', async () => {
    const ev = (o: unknown) => `event: x\ndata: ${JSON.stringify(o)}\n\n`
    const sse = [
      ev({ type: 'message_start' }),
      ev({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '嗯' } }),
      ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: '你好' } }),
      ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: '呀' } }),
      ev({ type: 'message_stop' }),
    ].join('')
    vi.stubGlobal('fetch', async () => new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } }))
    let out = ''
    for await (const d of createLLMClient(S).stream('student', [{ role: 'user', content: 'hi' }])) out += d
    expect(out).toBe('你好呀')
  })

  it('转发服务不认识 output_config 时去掉再发', async () => {
    const bodies: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body))
      bodies.push(b)
      if (b.output_config) return new Response('{"error":{"message":"unknown field output_config"}}', { status: 400 })
      return new Response(JSON.stringify({ content: [{ type: 'text', text: '好' }] }), { status: 200 })
    })
    expect(await createLLMClient(S).text('student', [{ role: 'user', content: 'hi' }])).toBe('好')
    expect(bodies.length).toBe(2)
    expect(bodies[1].output_config).toBeUndefined()
  })
})
