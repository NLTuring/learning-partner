import type { LLMSettings, Role } from '../providers'
import { extractJson, sleep } from '../core/util'
import { anthropicBody, anthropicHeaders, deltaOf, messagesUrl, textOf, thoughtOnly, type AnthropicResp } from './anthropic'

export type { Role } from '../providers'
/** 多模态消息里的一段：文字或图片（data: URL 或 https 地址）。 */
export type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
export interface Msg { role: 'system' | 'user' | 'assistant'; content: string | Part[] }
export interface CallOpts { temperature?: number; maxTokens?: number; timeoutMs?: number; /** 临时换模型，例如识图用视觉模型。 */ model?: string }

export interface LLMClient {
  json(role: Role, messages: Msg[], opts?: CallOpts): Promise<unknown>
  text(role: Role, messages: Msg[], opts?: CallOpts): Promise<string>
  stream(role: Role, messages: Msg[], opts?: CallOpts): AsyncIterable<string>
}

export class LLMError extends Error {
  status: number
  body: string
  constructor(status: number, body: string, message?: string) {
    super(message ?? `模型接口返回 ${status}`)
    this.status = status
    this.body = body
  }
}

/** 把接口错误翻译成看得懂的说明。 */
export function explain(status: number, body: string, model: string): string {
  const b = body.toLowerCase()
  if (status === 404 || /model.{0,40}(not.?exist|not.?found)|model_not_found|模型不存在/.test(b)) return `找不到模型「${model}」，请检查 .env 里的模型名`
  if (status === 401 || /invalid.{0,12}(api.?key|token)|unauthori|authentication/.test(b)) return 'API 密钥不对或已失效，请检查 .env 里的密钥'
  if (status === 402 || /insufficient|balance|余额|欠费|arrear/.test(b)) return '账户余额不足或额度用完了，请到模型平台充值'
  if (status === 403) return '没有权限调用这个模型，可能需要先在平台开通'
  if (status === 429) return '调用太频繁，被限流了，请稍后再试'
  if (status >= 500) return `模型服务暂时出错（${status}），请稍后再试`
  return `模型接口返回 ${status}：${body.slice(0, 120)}`
}

const onlyThinking = (model: string) => `模型「${model}」只输出了思考过程，没有给出答案。请在 .env 里设 LLM_THINKING=off，或换一个模型`

/** 推理模型可能把思考过程放在 <think>…</think> 里一起输出，流式时把它滤掉。 */
function thinkFilter() {
  let buf = ''
  let state: 'start' | 'think' | 'pass' = 'start'
  return {
    push(d: string): string {
      if (state === 'pass') return d
      buf += d
      if (state === 'start') {
        const t = buf.trimStart()
        if (t.startsWith('<think>')) state = 'think'
        else if ('<think>'.startsWith(t)) return ''
        else {
          state = 'pass'
          const out = buf
          buf = ''
          return out
        }
      }
      const end = buf.indexOf('</think>')
      if (end < 0) return ''
      const out = buf.slice(end + 8).trimStart()
      buf = ''
      state = 'pass'
      return out
    },
    flush(): string {
      const out = state === 'think' ? '' : buf
      buf = ''
      return out
    },
  }
}

const RETRY = new Set([429, 500, 502, 503, 504])

export function createLLMClient(s: LLMSettings): LLMClient {
  if (s.format === 'anthropic') return createAnthropicClient(s)
  let jsonMode = s.jsonMode
  const noTemperature = new Set<Role>()

  /** 限流和 5xx 最多重试 2 次；模型不接受 temperature 时去掉它再发。 */
  async function post(role: Role, messages: Msg[], opts: CallOpts, extra: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    const max = opts.maxTokens ?? 1500
    for (let attempt = 0; ; attempt++) {
      const body: Record<string, unknown> = {
        model: opts.model || s.models[role], messages, max_tokens: s.deep?.[role] ? Math.max(max, 8000) : max, ...s.extraBody[role], ...extra,
      }
      if (!noTemperature.has(role)) body.temperature = opts.temperature ?? 0.3
      let res: Response
      try {
        res = await fetch(`${s.baseUrl}/chat/completions`, {
          method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.apiKey}` },
          body: JSON.stringify(body), signal,
        })
      } catch (e) {
        if (signal.aborted) throw new LLMError(0, '', '模型响应超时')
        if (attempt < 2) {
          await sleep(800 * (attempt + 1))
          continue
        }
        throw new LLMError(0, String((e as Error).cause ?? e), `连不上模型接口（${s.baseUrl}），请检查网络和接口地址`)
      }
      if (res.ok) return res
      const text = (await res.text()).slice(0, 400)
      if (res.status === 400 && 'temperature' in body && /temperature/i.test(text)) {
        noTemperature.add(role)
        continue
      }
      if (RETRY.has(res.status) && attempt < 2) {
        await sleep((res.status === 429 ? 1500 : 800) * (attempt + 1))
        continue
      }
      throw new LLMError(res.status, text, explain(res.status, text, opts.model || s.models[role]))
    }
  }

  const timeout = (role: Role, ms: number) => AbortSignal.timeout(s.deep?.[role] ? ms * 2 : ms)

  async function complete(role: Role, messages: Msg[], opts: CallOpts, json: boolean): Promise<string> {
    const signal = timeout(role, opts.timeoutMs ?? 60000)
    const fmt = json && jsonMode ? { response_format: { type: 'json_object' } } : {}
    let res: Response
    try {
      res = await post(role, messages, opts, fmt, signal)
    } catch (e) {
      if (!(e instanceof LLMError && e.status === 400 && 'response_format' in fmt && /response_format|json/i.test(e.body))) throw e
      jsonMode = false
      res = await post(role, messages, opts, {}, signal)
    }
    type Choice = { message?: { content?: string | null; reasoning_content?: string | null }; finish_reason?: string }
    const c = ((await res.json()) as { choices?: Choice[] }).choices?.[0]
    const content = c?.message?.content ?? ''
    if (content.trim()) return content
    if (c?.message?.reasoning_content) throw new LLMError(200, '', onlyThinking(s.models[role]))
    if (c?.finish_reason === 'length') throw new LLMError(200, '', '模型输出被截断了，可能是思考模式占满了长度上限，请设 LLM_THINKING=off')
    throw new LLMError(200, '', '模型返回了空内容')
  }

  return {
    async json(role, messages, opts = {}) {
      const raw = await complete(role, messages, opts, true)
      try {
        return extractJson(raw)
      } catch (e) {
        const fix: Msg[] = [
          ...messages,
          { role: 'assistant', content: raw },
          { role: 'user', content: `上面的输出不是合法 JSON（${(e as Error).message}）。请只输出一个合法的 JSON 对象。` },
        ]
        return extractJson(await complete(role, fix, opts, true))
      }
    },

    async text(role, messages, opts = {}) {
      return (await complete(role, messages, opts, false)).replace(/<think>[\s\S]*?<\/think>/g, '').trim()
    },

    async *stream(role, messages, opts = {}) {
      const signal = timeout(role, opts.timeoutMs ?? 45000)
      const res = await post(role, messages, opts, { stream: true }, signal)
      if (!res.body) throw new LLMError(200, '', '模型接口没有返回内容')
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      const filter = thinkFilter()
      let buf = ''
      let got = 0
      let reasoned = false
      type Chunk = { error?: { message?: string }; choices?: { delta?: { content?: string | null; reasoning_content?: string | null } }[] }
      try {
        read: for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i: number
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim()
            buf = buf.slice(i + 1)
            if (!line.startsWith('data:')) continue
            const payload = line.slice(5).trim()
            if (payload === '[DONE]') break read
            let j: Chunk
            try {
              j = JSON.parse(payload) as Chunk
            } catch {
              continue
            }
            if (j.error) throw new LLMError(200, JSON.stringify(j.error), `模型接口报错：${String(j.error.message ?? '').slice(0, 120)}`)
            const d = j.choices?.[0]?.delta
            if (d?.reasoning_content) reasoned = true
            const out = d?.content ? filter.push(d.content) : ''
            if (out) {
              got += out.length
              yield out
            }
          }
        }
      } catch (e) {
        if (signal.aborted) throw new LLMError(0, '', '模型响应超时')
        throw e
      }
      const rest = filter.flush()
      if (rest) {
        got += rest.length
        yield rest
      }
      if (!got) throw new LLMError(200, '', reasoned ? onlyThinking(s.models[role]) : '模型返回了空内容')
    },
  }
}

/**
 * Anthropic Messages 格式的客户端。重试、超时、JSON 修复和 OpenAI 格式一致；
 * 推理强度打开时超时放宽到 3 倍，因为 max 强度下思考可能要几十秒。
 */
function createAnthropicClient(s: LLMSettings): LLMClient {
  const url = messagesUrl(s.baseUrl)
  const slow = s.effort === 'max' || s.effort === 'xhigh' ? 3 : s.effort ? 2 : 1
  const timeout = (ms: number) => AbortSignal.timeout(ms * slow)

  async function post(role: Role, messages: Msg[], opts: CallOpts, stream: boolean, signal: AbortSignal): Promise<Response> {
    const model = opts.model || s.models[role]
    const body = anthropicBody(s, role, messages, { model, maxTokens: opts.maxTokens ?? 1500, temperature: opts.temperature ?? 0.3, stream })
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await fetch(url, { method: 'POST', headers: anthropicHeaders(s.apiKey), body: JSON.stringify(body), signal })
      } catch (e) {
        if (signal.aborted) throw new LLMError(0, '', '模型响应超时')
        if (attempt < 2) {
          await sleep(800 * (attempt + 1))
          continue
        }
        throw new LLMError(0, String((e as Error).cause ?? e), `连不上模型接口（${s.baseUrl}），请检查网络和接口地址`)
      }
      if (res.ok) return res
      const text = (await res.text()).slice(0, 400)
      // 有的转发服务不认识 output_config / thinking：去掉再发一次，照样能用
      if (res.status === 400 && /output_config|thinking|effort/i.test(text) && ('output_config' in body || 'thinking' in body)) {
        delete body.output_config
        delete body.thinking
        continue
      }
      if ((RETRY.has(res.status) || res.status === 529) && attempt < 2) {
        await sleep((res.status === 429 ? 1500 : 800) * (attempt + 1))
        continue
      }
      throw new LLMError(res.status, text, explain(res.status, text, model))
    }
  }

  async function complete(role: Role, messages: Msg[], opts: CallOpts): Promise<string> {
    const res = await post(role, messages, opts, false, timeout(opts.timeoutMs ?? 60000))
    const r = (await res.json()) as AnthropicResp
    if (r.error) throw new LLMError(200, JSON.stringify(r.error), `模型接口报错：${String(r.error.message ?? '').slice(0, 120)}`)
    const text = textOf(r)
    if (text.trim()) return text
    if (thoughtOnly(r)) throw new LLMError(200, '', /max_tokens/i.test(r.stop_reason ?? '') ? '模型思考太久，输出被截断了，可以把推理强度调低一档' : onlyThinking(s.models[role]))
    throw new LLMError(200, '', '模型返回了空内容')
  }

  return {
    async json(role, messages, opts = {}) {
      const raw = await complete(role, messages, opts)
      try {
        return extractJson(raw)
      } catch (e) {
        const fix: Msg[] = [
          ...messages,
          { role: 'assistant', content: raw },
          { role: 'user', content: `上面的输出不是合法 JSON（${(e as Error).message}）。请只输出一个合法的 JSON 对象。` },
        ]
        return extractJson(await complete(role, fix, opts))
      }
    },

    async text(role, messages, opts = {}) {
      return (await complete(role, messages, opts)).trim()
    },

    async *stream(role, messages, opts = {}) {
      const signal = timeout(opts.timeoutMs ?? 45000)
      const res = await post(role, messages, opts, true, signal)
      if (!res.body) throw new LLMError(200, '', '模型接口没有返回内容')
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      let got = 0
      let reasoned = false
      try {
        read: for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i: number
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim()
            buf = buf.slice(i + 1)
            if (!line.startsWith('data:')) continue
            let ev: { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } }
            try {
              ev = JSON.parse(line.slice(5).trim())
            } catch {
              continue
            }
            if (ev.type === 'error' || ev.error) throw new LLMError(200, JSON.stringify(ev.error), `模型接口报错：${String(ev.error?.message ?? '').slice(0, 120)}`)
            if (ev.type === 'message_stop') break read
            const d = deltaOf(ev)
            if (!d) continue
            if ('thinking' in d) {
              reasoned = true
              continue
            }
            if (d.text) {
              got += d.text.length
              yield d.text
            }
          }
        }
      } catch (e) {
        if (signal.aborted) throw new LLMError(0, '', '模型响应超时')
        throw e
      }
      if (!got) throw new LLMError(200, '', reasoned ? onlyThinking(s.models[role]) : '模型返回了空内容')
    },
  }
}
