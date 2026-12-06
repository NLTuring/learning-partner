import { randomUUID } from 'node:crypto'
import type { Quote, Turn } from '../../../shared/types'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s)

/** 浏览器里随机生成的本机标识，放在 x-user-id 请求头里。 */
export function userOf(req: { headers: Record<string, string | string[] | undefined> }): string {
  const u = req.headers['x-user-id']
  if (!isUuid(u)) throw new HttpError(401, '缺少用户标识，请刷新页面')
  return u
}
export const newId = () => randomUUID()

export const conceptKey = (concept: string) => concept.trim().toLowerCase().replace(/\s+/g, ' ')

export const str = (v: unknown, max = 300): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}超时`)), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}

const STRIP = /[\s\p{P}\p{S}]/gu
export const norm = (s: string) => s.replace(STRIP, '').toLowerCase()

/**
 * 校验引文确实出现在用户的发言里，并返回修正了编号的引文；校验不过返回 null。
 * 语音转写的分段可能有偏差，允许在相邻 ±1 条发言里匹配。
 */
export function verifyQuote(q: unknown, turns: Turn[]): Quote | null {
  if (!q || typeof q !== 'object') return null
  const { turn, text } = q as { turn?: unknown; text?: unknown }
  const n0 = Number(turn)
  if (typeof text !== 'string' || !Number.isFinite(n0)) return null
  const nq = norm(text)
  if (nq.length < 2) return null
  for (const n of [n0, n0 - 1, n0 + 1]) {
    const t = turns.find((x) => x.n === n && x.who === 'user')
    if (t && norm(t.text).includes(nq)) return { turn: n, text: text.trim().slice(0, 200) }
  }
  return null
}

export const formatTranscript = (turns: Turn[]) =>
  turns.length ? turns.map((t) => `#${t.n} [${t.who === 'user' ? '用户' : '学生'}] ${t.text}`).join('\n') : '（还没有对话）'

/** 从模型输出里取出 JSON 对象：去掉 <think> 块、代码围栏和前后的说明文字。 */
export function extractJson(raw: string): unknown {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence) s = fence[1].trim()
  try {
    return JSON.parse(s)
  } catch { /* 继续尝试截取 */ }
  const start = s.indexOf('{')
  if (start < 0) throw new Error('输出里没有 JSON')
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return JSON.parse(s.slice(start, i + 1))
  }
  throw new Error('JSON 不完整')
}
