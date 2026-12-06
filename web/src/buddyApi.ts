import type { BookSummary, BuddyEvent, LessonStatus, PageText, StudyView, Subject } from '@shared/buddy'
import type { ChessReply } from '@shared/chess'
import type { BillingView, Cycle, LeadBody, Order, Paywall } from '@shared/billing'
import type { MemoryOverview, ReviewItem, WeeklyReply } from '@shared/memory'
import type { AboTools, Outline, SolveModel } from '@shared/abo'
import { ApiError, userId } from './api'
import { showPaywall } from './billingState'

/** 402：额度用完。弹出升级提示，同时照常抛错，调用方显示原因。 */
function fail(status: number, data: unknown): never {
  const d = data as { error?: string; paywall?: Paywall }
  const msg = d.error ?? `请求失败（${status}）`
  if (status === 402 && d.paywall) showPaywall(d.paywall, msg)
  throw new ApiError(status, msg)
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { 'x-user-id': userId() } }
  if (body !== undefined) {
    init.body = JSON.stringify(body)
    ;(init.headers as Record<string, string>)['content-type'] = 'application/json'
  }
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) fail(res.status, data)
  return data as T
}

/** POST 后按 SSE 读取事件。服务端在推送之前出错时返回普通 JSON 错误。 */
async function stream(path: string, body: unknown, on: (e: BuddyEvent) => void): Promise<void> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: 'POST', headers: { 'x-user-id': userId(), 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok || !res.headers.get('content-type')?.includes('text/event-stream')) {
    const data = await res.json().catch(() => ({}))
    if (!res.ok) fail(res.status, data)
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
      for (const line of chunk.split('\n')) if (line.startsWith('data:')) on(JSON.parse(line.slice(5).trim()) as BuddyEvent)
    }
  }
}

export interface LessonRow { id: string; bookId: string; order: number; title: string; chunkIds: string[]; status: LessonStatus; error: string | null }

export const buddy = {
  books: () => req<BookSummary[]>('GET', '/books'),
  importBook: (b: { title: string; subject: Subject; grade: number; pages: PageText[] }) => req<{ id: string }>('POST', '/books', b),
  deleteBook: (id: string) => req<{ ok: boolean }>('DELETE', `/books/${id}`),
  lessons: (bookId: string) => req<LessonRow[]>('GET', `/books/${bookId}/lessons`),
  ocr: (image: string) => req<PageText>('POST', '/ocr', { image }),
  prepare: (id: string) => req<{ status: LessonStatus; error: string | null; title: string }>('POST', `/lessons/${id}/prepare`, {}),
  rename: (id: string, title: string) => req<{ ok: boolean }>('PUT', `/lessons/${id}`, { title }),
  study: (id: string) => req<StudyView>('GET', `/lessons/${id}/study`),
  open: (id: string, on: (e: BuddyEvent) => void) => stream(`/lessons/${id}/open`, {}, on),
  teach: (id: string, text: string, on: (e: BuddyEvent) => void) => stream(`/lessons/${id}/teach`, { text }, on),
  ask: (id: string, text: string, on: (e: BuddyEvent) => void) => stream(`/lessons/${id}/ask`, { text }, on),
  quiz: (id: string, on: (e: BuddyEvent) => void) => stream(`/lessons/${id}/quiz`, {}, on),
  sleep: (id: string, on: (e: BuddyEvent) => void) => stream(`/lessons/${id}/sleep`, {}, on),
  aboTools: (lessonId: string) => req<AboTools>('GET', `/lessons/${lessonId}/abo`),
  outline: (lessonId: string, focus = '') => req<Outline>('POST', `/lessons/${lessonId}/outline`, { focus }),
  model: (lessonId: string, problem = '') => req<SolveModel>('POST', `/lessons/${lessonId}/model`, { problem }),
  removeOutline: (id: string) => req<{ ok: boolean }>('DELETE', `/outlines/${id}`),
  removeModel: (id: string) => req<{ ok: boolean }>('DELETE', `/models/${id}`),
  memory: () => req<MemoryOverview>('GET', '/memory'),
  weekly: () => req<WeeklyReply>('GET', '/memory/weekly'),
  due: () => req<ReviewItem[]>('GET', '/memory/due'),
  billing: () => req<BillingView>('GET', '/billing'),
  checkout: (plan: 'pro' | 'school', cycle: Cycle) => req<Order>('POST', '/billing/checkout', { plan, cycle }),
  payDemo: (orderId: string) => req<BillingView>('POST', `/billing/orders/${orderId}/pay`, {}),
  cancelRenew: () => req<BillingView>('POST', '/billing/cancel', {}),
  lead: (b: LeadBody) => req<{ ok: boolean }>('POST', '/billing/leads', b),
  chessGet: (lessonId: string) => req<ChessReply | { game: null; steps: [] }>('GET', `/lessons/${lessonId}/chess`),
  chessStart: (lessonId: string) => req<ChessReply>('POST', `/lessons/${lessonId}/chess`, {}),
  chessRoll: (gameId: string) => req<ChessReply>('POST', `/chess/${gameId}/roll`, {}),
  chessAnswer: (gameId: string, choice: string) => req<ChessReply>('POST', `/chess/${gameId}/answer`, { choice }),
}
