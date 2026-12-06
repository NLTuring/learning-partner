import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  Coverage, Depth, Duration, Issue, Mode, Persona, QuestionStyle, Report, Skeleton, Stage, Turn,
} from '../../../shared/types'
import { sleep } from './util'

export interface Session {
  id: string; userId: string; createdAt: number; promptVersion: string; demo: boolean
  concept: string; material: string; depth: Depth; persona: Persona; mode: Mode; duration: Duration; selfRating: number
  stage: Stage; turns: Turn[]
  skeleton: Skeleton | null; issues: Issue[]; coverage: Record<string, Coverage>; learnedTerms: string[]
  questionBudget: number; questionsAsked: number; transferAsked: boolean; explainTurns: number
  lastStyle: QuestionStyle | null; currentIssueId: string | null
  retakeOf: string | null; carryOver: string[]
  hints: { at: number; text: string }[]
  report: Report | null; failReason?: string
}

export interface Profile { outOfScope: Record<string, string[]> }

export interface Store {
  getSession(id: string): Promise<Session | null>
  saveSession(s: Session): Promise<void>
  listSessions(userId: string): Promise<Session[]>
  deleteUser(userId: string): Promise<number>
  getProfile(userId: string): Promise<Profile>
  saveProfile(userId: string, p: Profile): Promise<void>
  getSkeleton(key: string): Promise<Skeleton | null>
  putSkeleton(key: string, s: Skeleton): Promise<void>
  logBadCase(entry: Record<string, unknown>): Promise<void>
}

export const skeletonKey = (concept: string, depth: Depth, material: string) =>
  createHash('sha1').update(`${concept.trim().toLowerCase()}|${depth}|${material.trim()}`).digest('hex')

/** 每个会话一个 JSON 文件。数据量小，启动后全部缓存在内存里；写盘按文件排队，先写临时文件再改名。 */
export function createFileStore(dataDir: string): Store {
  const dirs = { sessions: join(dataDir, 'sessions'), users: join(dataDir, 'users'), skeletons: join(dataDir, 'skeletons') }
  const cache = new Map<string, Session>()
  const queues = new Map<string, Promise<void>>()
  let ready: Promise<void> | null = null

  const init = () =>
    (ready ??= (async () => {
      for (const d of Object.values(dirs)) await mkdir(d, { recursive: true })
      for (const f of await readdir(dirs.sessions)) {
        if (!f.endsWith('.json')) continue
        try {
          const s = JSON.parse(await readFile(join(dirs.sessions, f), 'utf8')) as Session
          cache.set(s.id, s)
        } catch { /* 跳过损坏的文件 */ }
      }
    })())

  async function writeJson(file: string, data: unknown) {
    const body = JSON.stringify(data)
    const prev = queues.get(file) ?? Promise.resolve()
    const next = prev.then(async () => {
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, body, 'utf8')
      for (let i = 0; ; i++) {
        try {
          await rename(tmp, file)
          return
        } catch (e) {
          if (i >= 4) throw e
          await sleep(30 * (i + 1))
        }
      }
    })
    queues.set(file, next.catch(() => {}))
    return next
  }

  async function readJson<T>(file: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as T
    } catch {
      return null
    }
  }

  return {
    async getSession(id) {
      await init()
      return cache.get(id) ?? null
    },
    async saveSession(s) {
      await init()
      cache.set(s.id, s)
      await writeJson(join(dirs.sessions, `${s.id}.json`), s)
    },
    async listSessions(userId) {
      await init()
      return [...cache.values()].filter((s) => s.userId === userId).sort((a, b) => b.createdAt - a.createdAt)
    },
    async deleteUser(userId) {
      await init()
      const mine = [...cache.values()].filter((s) => s.userId === userId)
      for (const s of mine) {
        cache.delete(s.id)
        await rm(join(dirs.sessions, `${s.id}.json`), { force: true })
      }
      await rm(join(dirs.users, `${userId}.json`), { force: true })
      return mine.length
    },
    async getProfile(userId) {
      await init()
      return (await readJson<Profile>(join(dirs.users, `${userId}.json`))) ?? { outOfScope: {} }
    },
    async saveProfile(userId, p) {
      await init()
      await writeJson(join(dirs.users, `${userId}.json`), p)
    },
    async getSkeleton(key) {
      await init()
      return readJson<Skeleton>(join(dirs.skeletons, `${key}.json`))
    },
    async putSkeleton(key, s) {
      await init()
      await writeJson(join(dirs.skeletons, `${key}.json`), s)
    },
    async logBadCase(entry) {
      await init()
      await appendFile(join(dataDir, 'bad-cases.jsonl'), JSON.stringify({ at: Date.now(), ...entry }) + '\n', 'utf8')
    },
  }
}
