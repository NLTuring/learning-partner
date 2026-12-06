import type {
  CheckItem, ConceptSummary, CreateSessionBody, LLMConfigInput, LLMConfigView, Meta, PrepareResult, PublicSession,
  StreamEvent, TurnKind,
} from '@shared/types'

const KEY = 'feynman.uid'

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** 本机的匿名标识。这不是登录：对外部署前要换成真正的账号体系。 */
export function userId(): string {
  let id = localStorage.getItem(KEY)
  if (!id) {
    id = uuid()
    localStorage.setItem(KEY, id)
  }
  return id
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function req<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const init: RequestInit = { method, headers: { 'x-user-id': userId(), ...headers } }
  if (body instanceof Blob) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    ;(init.headers as Record<string, string>)['content-type'] = 'application/json'
  }
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `请求失败（${res.status}）`)
  return data as T
}

/** POST 后按 SSE 读取事件。服务端在推送之前出错时返回普通 JSON 错误。 */
async function stream(path: string, body: unknown, on: (e: StreamEvent) => void): Promise<void> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: 'POST', headers: { 'x-user-id': userId(), 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok || !res.headers.get('content-type')?.includes('text/event-stream')) {
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `请求失败（${res.status}）`)
    return
  }
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i)
      buf = buf.slice(i + 2)
      for (const line of chunk.split('\n')) {
        if (line.startsWith('data:')) on(JSON.parse(line.slice(5).trim()) as StreamEvent)
      }
    }
  }
}

export const api = {
  meta: () => req<Meta>('GET', '/meta'),
  concepts: () => req<ConceptSummary[]>('GET', '/concepts'),
  create: (b: CreateSessionBody) => req<{ id: string }>('POST', '/sessions', b),
  prepare: (id: string, force = false) => req<PrepareResult>('POST', `/sessions/${id}/prepare`, { force }),
  open: (id: string, on: (e: StreamEvent) => void) => stream(`/sessions/${id}/open`, {}, on),
  turn: (id: string, text: string, kind: TurnKind, on: (e: StreamEvent) => void) => stream(`/sessions/${id}/turns`, { text, kind }, on),
  get: (id: string) => req<PublicSession>('GET', `/sessions/${id}`),
  finish: (id: string) => req<PublicSession>('POST', `/sessions/${id}/finish`, {}),
  hint: (id: string) => req<{ text: string }>('POST', `/sessions/${id}/hint`, {}),
  dispute: (id: string, itemId: string, reason: string) => req<PublicSession>('POST', `/sessions/${id}/dispute`, { itemId, reason }),
  outOfScope: (id: string, itemId: string) => req<PublicSession>('POST', `/sessions/${id}/out-of-scope`, { itemId }),
  transcribe: (wav: Blob, sessionId: string) =>
    req<{ text: string }>('POST', `/transcribe?session=${encodeURIComponent(sessionId)}`, wav, { 'content-type': 'audio/wav' }),
  checkLLM: (draft?: LLMConfigInput) => req<{ items: CheckItem[] }>('POST', '/llm/check', draft ?? {}),
  llmConfig: () => req<LLMConfigView>('GET', '/llm/config'),
  saveLLM: (b: LLMConfigInput) => req<{ ok: boolean }>('PUT', '/llm/config', b),
  clearLLM: () => req<{ ok: boolean }>('DELETE', '/llm/config'),
  exportMe: () => req<unknown>('GET', '/me/export'),
  deleteMe: () => req<{ deleted: number }>('DELETE', '/me'),
}
