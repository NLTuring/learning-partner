import { PERSONAS, type QuestionStyle, type Skeleton, type StreamEvent, type StudentAction, type Turn } from '../../../shared/types'
import type { Roles } from '../roles/types'
import { chunkMaterial, formatChunks, selectChunks } from './material'
import { MOOD } from './select'
import type { Session, Store } from './store'
import { HttpError, isUuid } from './util'

export type Emit = (e: StreamEvent) => void

export interface Ctx {
  store: Store; roles: Roles; demo: boolean
  busy: Set<string>
  skeletonTasks: Map<string, Promise<Skeleton>>
}

export async function own(ctx: Ctx, userId: string, id: string): Promise<Session> {
  const s = isUuid(id) ? await ctx.store.getSession(id) : null
  if (!s || s.userId !== userId) throw new HttpError(404, '找不到这次讲解')
  return s
}

/** 同一个会话同一时间只处理一个请求，避免两次发言交错。 */
export async function locked<T>(ctx: Ctx, id: string, fn: () => Promise<T>): Promise<T> {
  if (ctx.busy.has(id)) throw new HttpError(409, '上一步还在处理，请稍等')
  ctx.busy.add(id)
  try {
    return await fn()
  } finally {
    ctx.busy.delete(id)
  }
}

export function materialFor(s: Pick<Session, 'material' | 'concept' | 'turns'>, scope: 'recent' | 'all' = 'recent'): string {
  if (!s.material) return ''
  const user = s.turns.filter((t) => t.who === 'user')
  const query = [s.concept, ...(scope === 'all' ? user : user.slice(-2)).map((t) => t.text)].join(' ')
  return formatChunks(selectChunks(chunkMaterial(s.material), query))
}

export function cleanStudent(text: string, name: string): string {
  let t = text.trim().replace(new RegExp(`^(${name}|学生)\\s*[:：]\\s*`), '')
  if (/^["“][\s\S]*["”]$/.test(t)) t = t.slice(1, -1).trim()
  return t.slice(0, 400)
}

export interface SpeakOpts {
  action: StudentAction; confusion?: string; style?: QuestionStyle; transferQuestion?: string
  openConfusions?: string[]; retakeConfusion?: string; aha?: boolean; dontKnow?: boolean
}

/** 让学生说一句话，边生成边推给客户端。返回尚未写入会话的发言。 */
export async function speak(ctx: Ctx, s: Session, emit: Emit, turns: Turn[], learnedTerms: string[], o: SpeakOpts): Promise<Turn> {
  const n = turns.length + 1
  const name = PERSONAS[s.persona].name
  emit({ type: 'student_start', action: o.action, mood: MOOD[o.action], aha: !!o.aha, n })
  let text = ''
  for await (const d of ctx.roles.student({
    seed: `${s.id}:${n}`, persona: s.persona, name, concept: s.concept, learnedTerms, turns, ...o,
  })) {
    text += d
    emit({ type: 'delta', text: d })
  }
  text = cleanStudent(text, name)
  if (!text) throw new Error('学生没有说话')
  const turn: Turn = { n, who: 'student', text, at: Date.now(), action: o.action, mood: MOOD[o.action] }
  emit({ type: 'student_end', turn })
  return turn
}
