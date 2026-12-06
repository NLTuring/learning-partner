import type { LLMSettings, Role } from '../providers'
import type { Msg, Part } from './llm'

/**
 * Anthropic Messages 格式（POST {baseUrl}/v1/messages）的请求和响应换算。
 * 上层仍然用 OpenAI 风格的消息，这里负责：
 * - system 消息提出来放进 system 字段；连续同角色的消息合并（Messages 要求 user / assistant 交替）。
 * - 图片从 image_url 换成 base64 或 url 的 image 块。
 * - 推理强度：开了就发 thinking: adaptive + output_config.effort；思考过程不回给上层。
 * - 开思考时不发 temperature（官方接口在思考模式下只接受默认温度）。
 */

export const messagesUrl = (base: string) => (/\/v1$/.test(base) ? `${base}/messages` : `${base}/v1/messages`)

export const anthropicHeaders = (key: string) => ({
  'content-type': 'application/json', 'x-api-key': key, authorization: `Bearer ${key}`, 'anthropic-version': '2023-06-01',
})

type Block = { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } | { type: 'url'; url: string } }

function blocks(content: string | Part[]): Block[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }]
  return content.map((p): Block => {
    if (p.type === 'text') return { type: 'text', text: p.text }
    const m = p.image_url.url.match(/^data:(image\/[\w.+-]+);base64,(.*)$/s)
    return m ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } } : { type: 'image', source: { type: 'url', url: p.image_url.url } }
  })
}

export function toAnthropic(messages: Msg[]): { system: string; messages: { role: 'user' | 'assistant'; content: Block[] }[] } {
  const system = messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n\n')
  const out: { role: 'user' | 'assistant'; content: Block[] }[] = []
  for (const m of messages) {
    if (m.role === 'system') continue
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.content.push(...blocks(m.content))
    else out.push({ role: m.role, content: blocks(m.content) })
  }
  // 第一条必须是 user
  if (!out.length || out[0].role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '（开始）' }] })
  return { system, messages: out }
}

/** 思考会占用输出额度，开了推理强度时把上限放宽。 */
const THINK_BUDGET: Record<string, number> = { low: 4000, medium: 8000, high: 16000, xhigh: 24000, max: 32000 }

export function anthropicBody(s: LLMSettings, role: Role, messages: Msg[], o: { model: string; maxTokens: number; temperature?: number; stream?: boolean }) {
  const m = toAnthropic(messages)
  const body: Record<string, unknown> = {
    model: o.model, max_tokens: s.effort ? o.maxTokens + (THINK_BUDGET[s.effort] ?? 16000) : o.maxTokens, messages: m.messages, ...s.extraBody[role],
  }
  if (m.system) body.system = m.system
  if (s.effort) {
    body.thinking = { type: 'adaptive' }
    body.output_config = { effort: s.effort }
  } else if (o.temperature !== undefined) body.temperature = o.temperature
  if (o.stream) body.stream = true
  return body
}

type RespBlock = { type: string; text?: string; thinking?: string }
export interface AnthropicResp { content?: RespBlock[]; stop_reason?: string; error?: { message?: string } }

/** 只取正文，不要思考过程。 */
export const textOf = (r: AnthropicResp) => (r.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
export const thoughtOnly = (r: AnthropicResp) => !textOf(r).trim() && (r.content ?? []).some((b) => b.type === 'thinking')

/** 流式事件里的正文增量。思考增量返回 null，只记一下有过思考。 */
export function deltaOf(ev: { type?: string; delta?: { type?: string; text?: string } }): { text: string } | { thinking: true } | null {
  if (ev.type !== 'content_block_delta' || !ev.delta) return null
  if (ev.delta.type === 'text_delta') return { text: ev.delta.text ?? '' }
  if (ev.delta.type === 'thinking_delta') return { thinking: true }
  return null
}
