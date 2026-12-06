import type { ConceptSummary, CreateSessionBody, PrepareResult, PublicSession, TurnKind } from '../../../shared/types'
import type { Roles } from '../roles/types'
import { createSession, openSession, prepareSession, submitTurn } from './conversation'
import { own, type Ctx, type Emit } from './context'
import { disputeItem, excludeItem, finishSession, getHint } from './grading'
import { listConcepts, toPublic } from './sessionView'
import type { Store } from './store'

export interface Engine {
  create(userId: string, b: CreateSessionBody): Promise<string>
  prepare(userId: string, id: string, force: boolean): Promise<PrepareResult>
  open(userId: string, id: string, emit: Emit): Promise<void>
  turn(userId: string, id: string, text: string, kind: TurnKind, emit: Emit): Promise<void>
  finish(userId: string, id: string): Promise<PublicSession>
  dispute(userId: string, id: string, itemId: string, reason: string): Promise<PublicSession>
  exclude(userId: string, id: string, itemId: string): Promise<PublicSession>
  hint(userId: string, id: string): Promise<string>
  get(userId: string, id: string): Promise<PublicSession>
  concepts(userId: string): Promise<ConceptSummary[]>
  hotwords(userId: string, id: string): Promise<string[]>
  exportUser(userId: string): Promise<unknown>
  deleteUser(userId: string): Promise<number>
  /** 换模型配置后切换角色，不用重启服务。进行中的讲解从下一句起用新模型。 */
  reconfigure(roles: Roles, demo: boolean): void
}

export function createEngine(store: Store, roles: Roles, demo: boolean): Engine {
  const ctx: Ctx = { store, roles, demo, busy: new Set(), skeletonTasks: new Map() }
  return {
    create: (u, b) => createSession(ctx, u, b),
    prepare: (u, id, force) => prepareSession(ctx, u, id, force),
    open: (u, id, emit) => openSession(ctx, u, id, emit),
    turn: (u, id, text, kind, emit) => submitTurn(ctx, u, id, text, kind, emit),
    finish: (u, id) => finishSession(ctx, u, id),
    dispute: (u, id, itemId, reason) => disputeItem(ctx, u, id, itemId, reason),
    exclude: (u, id, itemId) => excludeItem(ctx, u, id, itemId),
    hint: (u, id) => getHint(ctx, u, id),
    get: async (u, id) => toPublic(await own(ctx, u, id)),
    concepts: async (u) => listConcepts(await store.listSessions(u)),
    async hotwords(u, id) {
      const s = await own(ctx, u, id)
      return [s.concept, ...(s.skeleton?.prerequisites ?? []).map((p) => p.split(/[：:]/)[0])].filter(Boolean).slice(0, 10)
    },
    exportUser: async (u) => ({
      exportedAt: new Date().toISOString(),
      profile: await store.getProfile(u),
      sessions: (await store.listSessions(u)).map(({ skeleton: _s, issues: _i, ...rest }) => rest),
    }),
    deleteUser: (u) => store.deleteUser(u),
    reconfigure(r, d) {
      ctx.roles = r
      ctx.demo = d
    },
  }
}
