import type {
  BeliefState, Book, BookSummary, Brain, BTurn, BuddyEvent, HintLevel, LearnerModel, Lesson, LessonGraph,
  PageText, QuizRecord, QuizResultView, StudyView, Subject, XAction, XMood,
} from '../../../shared/buddy'
import { HttpError, isUuid, newId, str } from '../core/util'
import { active, answer, emptyBrain, FORGET_AT, pickQuiz, recall, review as reviewBelief, seedMisconceptions, sleep as sleepBrain, teach, view, type Claim } from './brain'
import { chunkPages, formatBookChunks, pickChunks, splitLessons } from './book'
import { chessView, newGame, random, userAnswer, userRoll, type ChessCtx, type ChessGame } from './chess'
import { normalizeGraph } from './graph'
import { normalizeModel, normalizeOutline } from './abo'
import type { AboTools, Outline, SolveModel } from '../../../shared/abo'
import { SAMPLE_BOOKS } from './samples'
import { dueAt, emptyLearner, level, observe, startLevel, weakPoints } from './learner'
import type { BuddyRoles } from './roles'
import type { DocStore } from './store'
import type { ChessReply } from '../../../shared/chess'
import type { MemDoc, MemEvent, MemoryOverview, WeeklyReply } from '../../../shared/memory'
import type { Billing } from './billing'
import { curves, emptyMem, forecast, forgetAt, forgetEvents, remember, reviewQueue, teachEvents, weekly } from './memory'

export type BEmit = (e: BuddyEvent) => void

export interface Study {
  id: string; userId: string; lessonId: string; createdAt: number
  turns: BTurn[]; brain: Brain; terms: string[]; quizzes: QuizRecord[]
  /** 这一轮里连续问阿博的次数，用来逐级加深提示。学生给小问讲一句后清零。 */
  askStreak: number
  /** 小问当前追问的那条关系，阿博据此知道学生卡在哪。 */
  focus: string | null
}
export interface Profile {
  id: string; learner: LearnerModel
  /** 已经放进书架的示例教材编号。删掉的不会再放回来；以后新增的示例会补上。 */
  samples?: string[]
}

export interface BuddyStores {
  books: DocStore<Book>; lessons: DocStore<Lesson>; studies: DocStore<Study>; profiles: DocStore<Profile>
  /** 飞行棋对局。可以不传，不传就用内存，重启后对局丢失。 */
  games?: DocStore<ChessGame>
  /** 情景记忆：每个用户一份事件日志。不传就用内存。 */
  memories?: DocStore<MemDoc>
  /** 阿博整理的大纲和解题模型。不传就用内存。 */
  outlines?: DocStore<Outline & { userId: string }>
  models?: DocStore<SolveModel & { userId: string }>
}

const MOOD: Record<XAction, XMood> = {
  greet: 'happy', ack: 'listening', aha: 'aha', ask_vague: 'confused', ask_gap: 'curious', doubt: 'confused', ready: 'happy', off_topic: 'curious',
}
const ACTIONS: XAction[] = ['ack', 'aha', 'ask_vague', 'ask_gap', 'doubt', 'ready', 'off_topic']

export interface ImportBody { title: string; subject: Subject; grade: number; pages: PageText[] }

export function createBuddyEngine(st: BuddyStores, getRoles: () => { roles: BuddyRoles; demo: boolean }, clock: () => number = Date.now, billing: Billing | null = null) {
  const busy = new Set<string>()
  const preparing = new Map<string, Promise<void>>()
  const R = () => getRoles().roles
  const memGames = new Map<string, ChessGame>()
  const games: DocStore<ChessGame> = st.games ?? {
    get: async (id) => memGames.get(id) ?? null, put: async (d) => void memGames.set(d.id, d),
    list: async (f) => [...memGames.values()].filter((d) => !f || f(d)), remove: async (id) => void memGames.delete(id),
  }

  const memMem = new Map<string, MemDoc>()
  const mems: DocStore<MemDoc> = st.memories ?? {
    get: async (id) => memMem.get(id) ?? null, put: async (d) => void memMem.set(d.id, d),
    list: async (f) => [...memMem.values()].filter((d) => !f || f(d)), remove: async (id) => void memMem.delete(id),
  }
  const memStore = <T extends { id: string }>(): DocStore<T> => {
    const m = new Map<string, T>()
    return { get: async (id) => m.get(id) ?? null, put: async (d) => void m.set(d.id, d), list: async (f) => [...m.values()].filter((d) => !f || f(d)), remove: async (id) => void m.delete(id) }
  }
  const outlines = st.outlines ?? memStore<Outline & { userId: string }>()
  const models = st.models ?? memStore<SolveModel & { userId: string }>()

  async function log(u: string, ev: MemEvent | MemEvent[]) {
    if (Array.isArray(ev) && !ev.length) return
    await mems.put(remember((await mems.get(u)) ?? emptyMem(u), ev))
  }

  async function locked<T>(id: string, fn: () => Promise<T>) {
    if (busy.has(id)) throw new HttpError(409, '上一步还在处理，请稍等')
    busy.add(id)
    try {
      return await fn()
    } finally {
      busy.delete(id)
    }
  }
  async function ownBook(u: string, id: string) {
    const b = isUuid(id) ? await st.books.get(id) : null
    if (!b || b.userId !== u) throw new HttpError(404, '找不到这本教材')
    return b
  }
  async function ownLesson(u: string, id: string) {
    const l = isUuid(id) ? await st.lessons.get(id) : null
    if (!l || l.userId !== u) throw new HttpError(404, '找不到这一课')
    return l
  }
  async function profile(u: string): Promise<Profile> {
    return (await st.profiles.get(u)) ?? { id: u, learner: emptyLearner(clock()) }
  }

  // ---------- 导入与分课 ----------

  /**
   * 第一次打开书架时放进示例教材，阿博已经备好课，打开就能学。
   * 每本只放一次：学生删掉以后不会再出现。
   */
  async function seedSamples(u: string) {
    const p = await profile(u)
    const have = new Set(p.samples ?? [])
    await refreshSamples(u)
    const todo = SAMPLE_BOOKS.filter((b) => !have.has(b.id))
    if (!todo.length) return
    const now = clock()
    for (const [k, sb] of todo.entries()) {
      // createdAt 往前错开，示例之间按 SAMPLE_BOOKS 的顺序排
      const at = now - (SAMPLE_BOOKS.indexOf(sb) + 1) * 1000 - k
      const book: Book = { id: newId(), userId: u, title: sb.title, subject: sb.subject, grade: sb.grade, createdAt: at, chunks: sb.chunks, sample: sb.id }
      await st.books.put(book)
      for (const [i, l] of sb.lessons.entries()) {
        await st.lessons.put({ id: newId(), userId: u, bookId: book.id, order: i, title: l.title, chunkIds: l.chunkIds, status: 'ready', error: null, graph: l.graph, createdAt: at, sample: true })
      }
    }
    await st.profiles.put({ ...(await profile(u)), samples: [...have, ...todo.map((b) => b.id)] })
  }

  /**
   * 示例教材的内容改过（补题、改说法）时，书架上已有的那几本跟着更新。
   * 知识点按顺序编号，编号不变，所以小问已经学会的东西和学习记录都保留。
   */
  async function refreshSamples(u: string) {
    for (const b of await st.books.list((x) => x.userId === u && !!x.sample)) {
      // 早期写入的示例只有 sample: true，按书名认
      const sb = SAMPLE_BOOKS.find((x) => x.id === b.sample || ((b.sample as unknown) === true && x.title === b.title))
      if (!sb) continue
      if (b.sample !== sb.id) await st.books.put({ ...b, sample: sb.id })
      if (JSON.stringify(b.chunks) !== JSON.stringify(sb.chunks)) await st.books.put({ ...b, sample: sb.id, chunks: sb.chunks })
      for (const l of await st.lessons.list((x) => x.bookId === b.id)) {
        const src = sb.lessons[l.order]
        if (src && JSON.stringify(l.graph) !== JSON.stringify(src.graph)) await st.lessons.put({ ...l, title: src.title, chunkIds: src.chunkIds, graph: src.graph })
      }
    }
  }

  /** 免费版额度只算学生自己导入的书和课。 */
  const ownBooks = async (u: string) => (await st.books.list((x) => x.userId === u && !x.sample)).length
  const ownReady = async (u: string) => (await st.lessons.list((x) => x.userId === u && x.status === 'ready' && !x.sample)).length

  async function importBook(u: string, b: ImportBody): Promise<string> {
    await billing?.checkCount(u, 'books', await ownBooks(u))
    const chunks = chunkPages(b.pages)
    if (!chunks.length) throw new HttpError(400, '没有读到文字内容')
    const book: Book = { id: newId(), userId: u, title: b.title.trim() || '未命名教材', subject: b.subject, grade: b.grade, createdAt: clock(), chunks }
    await st.books.put(book)
    let parts = splitLessons(chunks)
    if (!getRoles().demo && parts.length > 1) {
      try {
        parts = await modelSplit(book) ?? parts
      } catch { /* 模型分课失败就用规则分课 */ }
    }
    for (const [i, p] of parts.entries()) {
      await st.lessons.put({ id: newId(), userId: u, bookId: book.id, order: i, title: p.title, chunkIds: p.chunkIds, status: 'draft', error: null, graph: null, createdAt: clock() })
    }
    return book.id
  }

  async function modelSplit(book: Book) {
    const material = formatBookChunks(book.chunks.map((c) => ({ ...c, text: c.text.slice(0, 80) })))
    const raw = (await R().splitLessons({ subject: book.subject, grade: book.grade, material })) as { lessons?: unknown[] }
    const idx = new Map(book.chunks.map((c, i) => [c.id, i]))
    const out: { title: string; chunkIds: string[] }[] = []
    let last = -1
    for (const l of raw.lessons ?? []) {
      const o = l as { title?: unknown; first?: unknown; last?: unknown }
      const a = idx.get(str(o.first, 10)), z = idx.get(str(o.last, 10))
      if (a === undefined || z === undefined || a > z || a <= last) continue
      out.push({ title: str(o.title, 40) || `第${out.length + 1}课`, chunkIds: book.chunks.slice(a, z + 1).map((c) => c.id) })
      last = z
    }
    return out.length ? out : null
  }

  async function ocr(u: string, image: string) {
    if (!/^data:image\/(png|jpe?g|webp);base64,/.test(image)) throw new HttpError(400, '图片格式不支持，请用 PNG、JPG 或 WebP')
    await billing?.meter(u, 'ocr')
    const text = await R().ocr(image)
    const m = text.match(/^\s*页码[:：]\s*(\d+|无)\s*\n?/)
    return { page: m && m[1] !== '无' ? Number(m[1]) : null, text: (m ? text.slice(m[0].length) : text).trim() }
  }

  async function books(u: string): Promise<BookSummary[]> {
    await seedSamples(u)
    // 自己导入的书在前（新的在上），示例教材排在后面
    const bs = (await st.books.list((b) => b.userId === u)).sort((a, b) => Number(!!a.sample) - Number(!!b.sample) || b.createdAt - a.createdAt)
    const ls = await st.lessons.list((l) => l.userId === u)
    const ss = await st.studies.list((s) => s.userId === u)
    const p = await profile(u)
    const now = clock()
    return bs.map((b) => ({
      id: b.id, title: b.title, subject: b.subject, grade: b.grade, createdAt: b.createdAt, sample: !!b.sample,
      pages: new Set(b.chunks.map((c) => c.page).filter((x) => x !== null)).size,
      lessons: ls.filter((l) => l.bookId === b.id).sort((a, z) => a.order - z.order).map((l) => {
        const s = ss.find((x) => x.lessonId === l.id)
        const edges = l.graph?.edges ?? []
        return {
          id: l.id, title: l.title, status: l.status,
          progress: s && l.graph ? progressOf(s.brain, l.graph, now) : 0,
          due: edges.some((e) => { const m = p.learner.mastery[e.id + '@' + l.id]; return !!m && dueAt(m) < now }),
        }
      }),
    }))
  }

  async function deleteBook(u: string, id: string) {
    const b = await ownBook(u, id)
    for (const l of await st.lessons.list((x) => x.bookId === b.id)) {
      for (const s of await st.studies.list((x) => x.lessonId === l.id)) await st.studies.remove(s.id)
      for (const x of await games.list((x) => x.lessonId === l.id)) await games.remove(x.id)
      for (const x of await outlines.list((x) => x.lessonId === l.id)) await outlines.remove(x.id)
      for (const x of await models.list((x) => x.lessonId === l.id)) await models.remove(x.id)
      await st.lessons.remove(l.id)
    }
    await st.books.remove(b.id)
  }

  /** 备课：生成课本知识图。同一课同时只跑一次，失败可以重试。 */
  async function prepare(u: string, lessonId: string): Promise<Lesson> {
    const l = await ownLesson(u, lessonId)
    if (l.status === 'ready') return l
    await billing?.checkCount(u, 'lessons', await ownReady(u))
    let task = preparing.get(l.id)
    if (!task) {
      task = (async () => {
        const book = await ownBook(u, l.bookId)
        const chunks = book.chunks.filter((c) => l.chunkIds.includes(c.id))
        await st.lessons.put({ ...l, status: 'preparing', error: null })
        try {
          const raw = await R().buildGraph({ title: l.title, subject: book.subject, grade: book.grade, material: formatBookChunks(pickChunks(chunks, l.title, 9000)) })
          const graph = normalizeGraph(raw, { title: l.title, subject: book.subject, grade: book.grade }, new Map(chunks.map((c) => [c.id, c.page])))
          await st.lessons.put({ ...l, status: 'ready', error: null, graph, title: l.title })
        } catch (e) {
          await st.lessons.put({ ...l, status: 'failed', error: (e as Error).message.slice(0, 200) })
        }
      })().finally(() => preparing.delete(l.id))
      preparing.set(l.id, task)
    }
    await task
    return (await st.lessons.get(l.id))!
  }

  // ---------- 阿博的工具：知识大纲、解题模型 ----------

  /** 每课最多留几份，旧的先删。 */
  const KEEP = 6
  const strip = <T extends { userId: string }>({ userId: _u, ...rest }: T) => rest

  async function lessonCtx(u: string, lessonId: string, query: string, budget: number) {
    const l = await ownLesson(u, lessonId)
    if (l.status !== 'ready' || !l.graph) throw new HttpError(409, '这一课还没准备好')
    const book = await ownBook(u, l.bookId)
    const chunks = book.chunks.filter((c) => l.chunkIds.includes(c.id))
    return { l, g: l.graph, book, chunks, material: formatBookChunks(pickChunks(chunks, query || l.title, budget)) }
  }
  async function trim<T extends { id: string; createdAt: number; lessonId: string; userId: string }>(store: DocStore<T>, u: string, lessonId: string) {
    const all = (await store.list((x) => x.userId === u && x.lessonId === lessonId)).sort((a, z) => z.createdAt - a.createdAt)
    for (const x of all.slice(KEEP)) await store.remove(x.id)
  }

  async function aboTools(u: string, lessonId: string): Promise<AboTools> {
    await ownLesson(u, lessonId)
    const by = (a: { createdAt: number }, z: { createdAt: number }) => z.createdAt - a.createdAt
    return {
      outlines: (await outlines.list((x) => x.userId === u && x.lessonId === lessonId)).sort(by).map(strip),
      models: (await models.list((x) => x.userId === u && x.lessonId === lessonId)).sort(by).map(strip),
    }
  }

  /** 阿博整理大纲。focus 是学生想重点弄清楚的地方，可以为空。 */
  async function makeOutline(u: string, lessonId: string, focus: string): Promise<Outline> {
    await billing?.meter(u, 'turns')
    const { l, g, chunks, material } = await lessonCtx(u, lessonId, focus, 6000)
    const pages = new Set(chunks.map((c) => c.page).filter((x): x is number => x !== null))
    const raw = await R().outline({ lesson: g, material, focus: focus.trim().slice(0, 200) })
    const o: Outline = { id: newId(), lessonId: l.id, createdAt: clock(), ...normalizeOutline(raw, g, pages) }
    await outlines.put({ ...o, userId: u })
    await trim(outlines, u, l.id)
    await log(u, { at: o.createdAt, lessonId: l.id, lessonTitle: g.title, who: 'abo', kind: 'outlined', edge: null, text: `整理了大纲：${o.title}`, quote: focus.trim().slice(0, 120) || null })
    return o
  }

  /** 阿博把一道题做成解题模型。problem 为空时按这一课出一道典型题。 */
  async function makeModel(u: string, lessonId: string, problem: string): Promise<SolveModel> {
    await billing?.meter(u, 'turns')
    const q = problem.trim().slice(0, 600)
    const { l, g, material } = await lessonCtx(u, lessonId, q, 3000)
    let norm
    // 公式写错时让阿博再来一次，把错误告诉他
    let note = ''
    for (let attempt = 0; ; attempt++) {
      try {
        norm = normalizeModel(await R().model({ lesson: g, material, problem: note ? `${q}\n（上一次的模型有问题：${note}。请改正。）` : q }))
        break
      } catch (e) {
        if (attempt >= 1) throw new HttpError(502, `阿博没能建好模型：${(e as Error).message}`)
        note = (e as Error).message
      }
    }
    const m: SolveModel = { id: newId(), lessonId: l.id, createdAt: clock(), subject: g.subject, problem: q, ...norm }
    await models.put({ ...m, userId: u })
    await trim(models, u, l.id)
    await log(u, { at: m.createdAt, lessonId: l.id, lessonTitle: g.title, who: 'abo', kind: 'modeled', edge: null, text: `建了解题模型：${m.title}`, quote: q || null })
    return m
  }

  async function removeTool(u: string, kind: 'outline' | 'model', id: string) {
    const store = kind === 'outline' ? outlines : models
    const x = isUuid(id) ? await store.get(id) : null
    if (!x || x.userId !== u) throw new HttpError(404, kind === 'outline' ? '找不到这份大纲' : '找不到这个模型')
    await store.remove(id)
  }

  // ---------- 学习 ----------

  const key = (edge: string, lessonId: string) => `${edge}@${lessonId}`

  async function studyOf(u: string, lessonId: string): Promise<{ s: Study; l: Lesson; g: LessonGraph }> {
    const l = await ownLesson(u, lessonId)
    if (l.status !== 'ready' || !l.graph) throw new HttpError(409, '这一课还没准备好')
    let s = (await st.studies.list((x) => x.userId === u && x.lessonId === l.id))[0]
    if (!s) {
      const now = clock()
      s = { id: newId(), userId: u, lessonId: l.id, createdAt: now, turns: [], brain: seedMisconceptions(emptyBrain(now), l.graph, now), terms: [], quizzes: [], askStreak: 0, focus: null }
      await st.studies.put(s)
    }
    return { s, l, g: l.graph }
  }

  function progressOf(brain: Brain, g: LessonGraph, now: number) {
    const core = g.edges.filter((e) => e.level === 'core')
    const ok = active(brain, now).filter((b) => b.state === 'right' && core.some((e) => e.id === b.edge)).length
    return core.length ? Math.round((ok / core.length) * 100) / 100 : 0
  }

  async function weakOf(u: string, g: LessonGraph, lessonId: string) {
    const p = await profile(u)
    const local: LearnerModel = { updatedAt: p.learner.updatedAt, mastery: {} }
    for (const [k, v] of Object.entries(p.learner.mastery)) {
      const [edge, lid] = k.split('@')
      if (lid === lessonId) local.mastery[edge] = { ...v, edge }
    }
    return { local, weak: weakPoints(local, g, clock()) }
  }

  async function studyView(u: string, lessonId: string): Promise<StudyView> {
    const { s, l, g } = await studyOf(u, lessonId)
    const now = clock()
    return {
      lessonId: l.id, title: g.title, subject: g.subject, grade: g.grade,
      nodes: g.nodes.map(({ id, label, kind, level }) => ({ id, label, kind, level })),
      edges: g.edges.map(({ id, from, to, rel, level }) => ({ id, from, to, rel, level })),
      brain: view(s.brain, g, now), weak: (await weakOf(u, g, l.id)).weak, turns: s.turns, quizzes: s.quizzes,
      progress: progressOf(s.brain, g, now), sleeps: s.brain.sleeps, demo: getRoles().demo,
    }
  }

  /** 小问能看到的自己：只有他记得的那些话，错的也照样写。 */
  function beliefsText(brain: Brain, g: LessonGraph, now: number) {
    const text = new Map(g.edges.map((e) => [e.id, e.text]))
    const xs = active(brain, now).map((b) =>
      b.state === 'right' ? `- ${text.get(b.edge)}` : b.state === 'wrong' ? `- ${b.wrongText ?? '（理解错了）'}` : `- 好像听说过：${text.get(b.edge)?.slice(0, 8)}……，但说不清`)
    return xs.length ? xs.join('\n') : '（还什么都不懂）'
  }
  const statesOf = (brain: Brain, now: number) => Object.fromEntries(active(brain, now).map((b) => [b.edge, b.state])) as Record<string, BeliefState>
  const brainForStaff = (brain: Brain, now: number) =>
    Object.entries(statesOf(brain, now)).map(([k, v]) => `${k}：${v}`).join('；') || '（空）'
  const transcript = (turns: BTurn[]) =>
    turns.slice(-10).map((t) => `#${t.n} [${t.who === 'user' ? (t.to === 'abo' ? '学生问阿博' : '学生') : t.who === 'abo' ? '阿博' : '小问'}] ${t.text}`).join('\n') || '（还没有对话）'

  async function say(who: 'xiaowen' | 'abo', s: Study, emit: BEmit, it: AsyncIterable<string>, extra: Partial<BTurn>): Promise<BTurn> {
    const n = s.turns.length + 1
    emit({ type: 'start', who, n, mood: extra.mood, hintLevel: extra.hintLevel })
    let text = ''
    for await (const d of it) {
      text += d
      emit({ type: 'delta', text: d })
    }
    text = text.trim().replace(/^(小问|阿博)\s*[:：]\s*/, '').replace(/^["“「]([\s\S]*)["”」]$/, '$1').slice(0, 500)
    if (!text) throw new Error(`${who === 'abo' ? '阿博' : '小问'}没有说话`)
    const turn: BTurn = { n, who, text, at: clock(), ...extra }
    emit({ type: 'end', turn })
    return turn
  }

  async function xiaowenSays(s: Study, g: LessonGraph, emit: BEmit, action: XiaowenAct, vars: Record<string, string>, extra: Partial<BTurn> = {}) {
    const now = clock()
    const mood: XMood = action === 'quiz' ? 'thinking' : action === 'after_sleep' ? 'sleepy' : MOOD[action]
    const it = R().xiaowen({ title: g.title, grade: g.grade, beliefs: beliefsText(s.brain, g, now), terms: s.terms, turns: s.turns, action, vars })
    const turn = await say('xiaowen', s, emit, it, { mood, action: action === 'quiz' || action === 'after_sleep' ? undefined : action, ...extra })
    s.turns.push(turn)
    return turn
  }

  async function open(u: string, lessonId: string, emit: BEmit) {
    const { s, g } = await studyOf(u, lessonId)
    await locked(s.id, async () => {
      emit({ type: 'brain', brain: view(s.brain, g, clock()), changed: [], progress: progressOf(s.brain, g, clock()) })
      if (s.turns.length) {
        await recallPrompt(u, s, g, emit)
        return
      }
      const wrong = Object.values(s.brain.beliefs).find((b) => b.state === 'wrong')
      await xiaowenSays(s, g, emit, 'greet', { opening: wrong?.wrongText ? `你心里一直以为"${wrong.wrongText}"，可以顺口提一下你是这么以为的。` : '' })
      await st.studies.put(s)
    })
  }

  /**
   * 隔了一段时间回到这一课：小问自己发现有的东西快想不起来了，主动来问。
   * 不是固定的欢迎语，而是由他的记忆状态决定说什么；同一条一天只问一次。
   */
  async function recallPrompt(u: string, s: Study, g: LessonGraph, emit: BEmit) {
    const now = clock()
    const last = s.turns[s.turns.length - 1]
    if (!last || now - last.at < 6 * 3600000) return
    const text = new Map(g.edges.map((e) => [e.id, e.text]))
    const doc = await mems.get(u)
    const askedToday = new Set((doc?.events ?? []).filter((e) => e.kind === 'prompted' && now - e.at < 86400000).map((e) => e.edge))
    const fading = Object.values(s.brain.beliefs)
      .filter((b) => b.state === 'right' && b.evidence && !askedToday.has(b.edge) && recall(b, now) < 0.75)
      .sort((a, b) => recall(a, now) - recall(b, now))[0]
    if (!fading) return
    const t = text.get(fading.edge) ?? ''
    const half = t.slice(0, Math.max(4, Math.ceil(t.length / 2)))
    await xiaowenSays(s, g, emit, 'ask_vague', { confusion: `我记得你说过「${half}……」，后面是什么来着？我有点想不起来了。`, old_wrong: '' }, { mood: 'confused' })
    await log(u, { at: now, lessonId: s.lessonId, lessonTitle: g.title, who: 'xiaowen', kind: 'prompted', edge: fading.edge, text: t, quote: null })
    await st.studies.put(s)
  }

  /** 学生给小问讲一句。 */
  async function teachTurn(u: string, lessonId: string, text: string, emit: BEmit) {
    await billing?.meter(u, 'turns')
    const { s, l, g } = await studyOf(u, lessonId)
    await locked(s.id, async () => {
      const now = clock()
      const before = s.turns.length
      const userTurn: BTurn = { n: before + 1, who: 'user', to: 'xiaowen', text: text.trim().slice(0, 1000), at: now }
      s.turns.push(userTurn)
      emit({ type: 'user_turn', turn: userTurn })
      try {
        const out = await R().analyze({
          lesson: g, brain: brainForStaff(s.brain, now), states: statesOf(s.brain, now),
          transcript: transcript(s.turns), latest: userTurn.text, turn: userTurn.n,
        })
        const claims = parseClaims(out.claims, g, userTurn.text)
        const prevWrong = Object.values(s.brain.beliefs).filter((b) => b.state === 'wrong')
        const known = new Set(Object.values(s.brain.beliefs).filter((b) => b.state === 'right' && recall(b, now) >= FORGET_AT).map((b) => b.edge))
        const r = teach(s.brain, claims, { turn: userTurn.n, text: userTurn.text }, now)
        s.brain = r.brain
        const reviewed = claims.filter((c) => c.state === 'right' && known.has(c.edge)).map((c) => c.edge)
        await log(u, teachEvents(r.changed, reviewed, g, l.id, userTurn.text, now))
        s.terms = [...new Set([...s.terms, ...(Array.isArray(out.new_terms) ? out.new_terms : []).map((x) => str(x, 20)).filter(Boolean)])].slice(-40)
        userTurn.edges = claims.map((c) => c.edge)
        // 阿博心里的你
        let p = await profile(u)
        let learner = p.learner
        for (const c of claims) {
          learner = observe(learner, key(c.edge, l.id), c.state === 'right' ? { kind: 'taught_right' } : c.state === 'wrong' ? { kind: 'taught_wrong', what: userTurn.text } : { kind: 'taught_vague' }, now)
        }
        p = { ...p, learner }
        await st.profiles.put(p)
        s.askStreak = 0
        emit({ type: 'brain', brain: view(s.brain, g, now), changed: r.changed, progress: progressOf(s.brain, g, now) })
        emit({ type: 'weak', weak: (await weakOf(u, g, l.id)).weak })

        let action: XAction = ACTIONS.find((a) => a === out.next) ?? 'ack'
        const fixed = r.changed.find((c) => c.from === 'wrong' && c.to === 'right')
        if (fixed) action = 'aha'
        else if (action === 'aha') action = 'ack'
        const focus = str(out.focus, 10)
        s.focus = g.edges.some((e) => e.id === focus) ? focus : null
        const oldWrong = fixed ? prevWrong.find((b) => b.edge === fixed.edge)?.wrongText ?? '' : ''
        await xiaowenSays(s, g, emit, action, { confusion: str(out.confusion, 200) || '这里我还没太懂，能再说说吗？', old_wrong: oldWrong })
        await st.studies.put(s)
      } catch (e) {
        s.turns.length = before
        emit({ type: 'error', message: `出错了：${(e as Error).message}`, rollback: before + 1 })
      }
    })
  }

  /** 学生去问阿博。 */
  async function askAbo(u: string, lessonId: string, text: string, emit: BEmit) {
    await billing?.meter(u, 'turns')
    const { s, l, g } = await studyOf(u, lessonId)
    await locked(s.id, async () => {
      const now = clock()
      const before = s.turns.length
      const userTurn: BTurn = { n: before + 1, who: 'user', to: 'abo', text: text.trim().slice(0, 1000) || '我卡住了，帮帮我', at: now }
      s.turns.push(userTurn)
      emit({ type: 'user_turn', turn: userTurn })
      try {
        const related = relatedEdges(g, `${userTurn.text} ${s.turns.slice(-3).map((t) => t.text).join(' ')}`, s.focus)
        const { local } = await weakOf(u, g, l.id)
        const lv: HintLevel = startLevel(local, related, s.askStreak, now)
        const book = await ownBook(u, l.bookId)
        const chunks = book.chunks.filter((c) => l.chunkIds.includes(c.id))
        const p = await profile(u)
        const learnerText = learnerSummary(local, g, now)
        const extra = s.askStreak >= 3 ? '学生已经连着问了好几次，这次说得具体一点，确保他能接着往下讲。' : ''
        let turn: BTurn | null = null
        for (let attempt = 0; attempt < 2 && !turn; attempt++) {
          const it = R().abo({
            lesson: g, material: formatBookChunks(pickChunks(chunks, userTurn.text, 1500)), learner: learnerText,
            brain: beliefsText(s.brain, g, now), transcript: transcript(s.turns), question: userTurn.text,
            level: lv, extra: attempt ? `${extra}\n上一次你把结论说得太直白了，这次只能给第 ${lv} 级的提示。` : extra,
          })
          const t = await say('abo', s, emit, it, { hintLevel: lv, edges: related })
          if (lv < 4 && leaks(t.text, g, related) && attempt === 0) {
            emit({ type: 'retract', n: t.n })
            continue
          }
          turn = t
        }
        s.turns.push(turn!)
        let learner = p.learner
        for (const e of related) learner = observe(learner, key(e, l.id), { kind: 'asked', what: userTurn.text }, now)
        await st.profiles.put({ ...p, learner })
        const edgeText = new Map(g.edges.map((e) => [e.id, e.text]))
        await log(u, { at: now, lessonId: l.id, lessonTitle: g.title, who: 'abo', kind: 'asked', edge: related[0] ?? null,
          text: `第 ${lv} 级提示 · ${edgeText.get(related[0] ?? '') ?? g.title}`, quote: userTurn.text.slice(0, 120) })
        s.askStreak++
        emit({ type: 'weak', weak: (await weakOf(u, g, l.id)).weak })
        await st.studies.put(s)
      } catch (e) {
        s.turns.length = before
        emit({ type: 'error', message: `出错了：${(e as Error).message}`, rollback: before + 1 })
      }
    })
  }

  /** 小测：小问凭自己的大脑答题，结果由规则判定，再让小问把答案说出来。 */
  async function quiz(u: string, lessonId: string, emit: BEmit) {
    const { s, l, g } = await studyOf(u, lessonId)
    await locked(s.id, async () => {
      const now = clock()
      const items = pickQuiz(s.brain, g, 3)
      if (!items.length) throw new HttpError(409, '这一课还没有题目')
      const results: QuizResultView[] = []
      const edgeText = new Map(g.edges.map((e) => [e.id, e.text]))
      let p = await profile(u)
      for (const item of items) {
        const r = answer(s.brain, item, g.misconceptions, now)
        const mis = g.misconceptions.find((m) => m.id === r.wrongBy)
        const because = r.correct ? `小问记得：${item.needs.map((e) => edgeText.get(e)).join('；')}`
          : r.outcome === 'misconception' ? `小问还以为"${mis?.wrong ?? s.brain.beliefs[r.wrongBy ?? '']?.wrongText ?? '……'}"`
          : r.outcome === 'unsure' ? `这些小问只有模糊印象：${r.missing.map((e) => edgeText.get(e)).join('；')}`
          : `这些还没教给小问，或者他忘了：${r.missing.map((e) => edgeText.get(e)).join('；')}`
        const reason = r.correct ? `我记得${item.needs.map((e) => edgeText.get(e)).join('，')}`
          : r.outcome === 'misconception' ? `我觉得${mis?.wrong ?? s.brain.beliefs[r.wrongBy ?? '']?.wrongText ?? '应该是这样'}`
          : r.outcome === 'unsure' ? '这个我只记得个大概，不太确定' : '这个好像没人教过我'
        const opts = item.options.length ? `选项：${item.options.join(' / ')}` : ''
        await xiaowenSays(s, g, emit, 'quiz', { question: item.q, options: opts, answer: r.answer || '不会', reason })
        results.push({
          item: item.id, q: item.q, type: item.type, options: item.options, answer: r.answer, correct: r.correct, outcome: r.outcome,
          rightAnswer: item.answer, explain: item.explain, because,
          quotes: r.basedOn.map((b) => b.evidence).filter((x): x is NonNullable<typeof x> => !!x),
        })
        for (const e of item.needs) p = { ...p, learner: observe(p.learner, key(e, l.id), { kind: 'quiz', correct: r.correct }, now) }
        await log(u, { at: now, lessonId: l.id, lessonTitle: g.title, who: 'xiaowen', kind: r.correct ? 'quiz_right' : 'quiz_wrong', edge: item.needs[0] ?? null, text: item.q, quote: null })
      }
      const rec: QuizRecord = { at: now, results, score: Math.round((results.filter((x) => x.correct).length / results.length) * 100) }
      s.quizzes.push(rec)
      await st.profiles.put(p)
      emit({ type: 'weak', weak: (await weakOf(u, g, l.id)).weak })
      await st.studies.put(s)
      return rec
    })
  }

  /** 让小问睡一觉：巩固今天学的，时间往后推，第二天再来。 */
  async function sleepTurn(u: string, lessonId: string, emit: BEmit) {
    const { s, g } = await studyOf(u, lessonId)
    await locked(s.id, async () => {
      const now = clock()
      const r = sleepBrain(s.brain, now, 16)
      s.brain = r.brain
      const text = new Map(g.edges.map((e) => [e.id, e.text]))
      const { l } = await studyOf(u, lessonId)
      await log(u, [
        ...r.consolidated.map((e): MemEvent => ({ at: now, lessonId: l.id, lessonTitle: g.title, who: 'xiaowen', kind: 'consolidated', edge: e, text: text.get(e) ?? e, quote: null })),
        ...r.faded.map((e): MemEvent => ({ at: now, lessonId: l.id, lessonTitle: g.title, who: 'xiaowen', kind: 'forgot', edge: e, text: text.get(e) ?? e, quote: null })),
      ])
      const remembered = active(s.brain, now).filter((b) => b.state === 'right').map((b) => text.get(b.edge)).slice(0, 2).join('、')
      const forgot = r.faded.map((e) => text.get(e)).slice(0, 2).join('、')
      emit({ type: 'brain', brain: view(s.brain, g, now), changed: [], progress: progressOf(s.brain, g, now) })
      // 演示角色直接拼进句子，所以"忘了"这部分自带标点；没忘的就不提
      const forgotLine = forgot ? `，可是${forgot}有点忘了……` : '，一点都没忘！'
      await xiaowenSays(s, g, emit, 'after_sleep', { remembered: remembered || '一点点', forgot: getRoles().demo ? forgotLine : forgot || '没什么' })
      await st.studies.put(s)
    })
  }

  // ---------- 三人知识飞行棋 ----------
  /** 阿博每道题答对的概率。 */
  const ABO_RIGHT = 0.9

  function chessCtx(g: LessonGraph, s: Study, now: number): ChessCtx {
    const byId = new Map(g.quiz.map((q) => [q.id, q]))
    const text = new Map(g.edges.map((e) => [e.id, e.text]))
    return {
      item: (id) => byId.get(id)!,
      answer(seat, item, game) {
        if (seat === 'xiaowen') {
          // 小问只凭自己的大脑答，和"考考小问"同一套规则
          const r = answer(s.brain, item, g.misconceptions, now)
          const mis = g.misconceptions.find((m) => m.id === r.wrongBy)
          const choice = r.answer || '不会'
          const because = r.correct ? `小问记得：${item.needs.map((e) => text.get(e)).join('；')}`
            : r.outcome === 'misconception' ? `小问还以为"${mis?.wrong ?? s.brain.beliefs[r.wrongBy ?? '']?.wrongText ?? '……'}"`
              : r.outcome === 'unsure' ? '这条小问只有模糊印象，猜错了' : '这条还没教给小问，或者他忘了'
          return { choice, correct: r.correct, because }
        }
        const ok = random(game) < ABO_RIGHT
        const wrong = item.type === 'judge' ? (item.answer === '对' ? '错' : '对') : item.options.find((o) => o !== item.answer) ?? item.answer
        return { choice: ok ? item.answer : wrong, correct: ok, because: ok ? '阿博答对了' : '阿博也有失手的时候' }
      },
    }
  }
  async function ownGame(u: string, id: string) {
    const game = isUuid(id) ? await games.get(id) : null
    if (!game || game.userId !== u) throw new HttpError(404, '找不到这盘棋')
    return game
  }
  const itemOf = (g: LessonGraph) => (id: string) => g.quiz.find((q) => q.id === id)!

  async function chessStart(u: string, lessonId: string): Promise<ChessReply> {
    const { g } = await studyOf(u, lessonId)
    if (!g.quiz.some((q) => q.type !== 'short')) throw new HttpError(409, '这一课还没有选择题或判断题，下不了棋')
    const now = clock()
    for (const old of await games.list((x) => x.userId === u && x.lessonId === lessonId)) await games.remove(old.id)
    const game = newGame(newId(), u, lessonId, g.quiz, now ^ 0x5bd1e995, now)
    await games.put(game)
    return { game: chessView(game, itemOf(g)), steps: [{ kind: 'turn', who: 'user' }] }
  }
  async function chessGet(u: string, lessonId: string): Promise<ChessReply | null> {
    const { g } = await studyOf(u, lessonId)
    const game = (await games.list((x) => x.userId === u && x.lessonId === lessonId))[0]
    return game ? { game: chessView(game, itemOf(g)), steps: [] } : null
  }
  async function chessRoll(u: string, gameId: string): Promise<ChessReply> {
    const game = await ownGame(u, gameId)
    const { s, g } = await studyOf(u, game.lessonId)
    return locked(game.id, async () => {
      if (game.winner) throw new HttpError(409, '这盘已经下完了')
      if (game.turn !== 'user' || game.pending) throw new HttpError(409, game.pending ? '先回答这道题' : '还没轮到你')
      const steps = userRoll(game, chessCtx(g, s, clock()))
      await games.put(game)
      return { game: chessView(game, itemOf(g)), steps }
    })
  }
  async function chessAnswer(u: string, gameId: string, choice: string): Promise<ChessReply> {
    const game = await ownGame(u, gameId)
    const { s, l, g } = await studyOf(u, game.lessonId)
    return locked(game.id, async () => {
      if (!game.pending) throw new HttpError(409, '现在没有要回答的题')
      const now = clock()
      const r = userAnswer(game, choice, chessCtx(g, s, now))
      // 我答的题也记进"阿博心里的你"
      let p = await profile(u)
      for (const e of r.item.needs) p = { ...p, learner: observe(p.learner, key(e, l.id), { kind: 'quiz', correct: r.correct }, now) }
      await st.profiles.put(p)
      await log(u, { at: now, lessonId: l.id, lessonTitle: g.title, who: 'abo', kind: r.correct ? 'self_right' : 'self_wrong', edge: r.item.needs[0] ?? null, text: r.item.q, quote: choice })
      await games.put(game)
      return { game: chessView(game, itemOf(g)), steps: r.steps }
    })
  }

  /** 把这个用户所有学过的课凑在一起：每课的大脑、课本图、书名。 */
  async function allStudies(u: string) {
    const studies = await st.studies.list((x) => x.userId === u)
    const out: { s: Study; l: Lesson; g: LessonGraph; bookTitle: string }[] = []
    for (const s of studies) {
      const l = await st.lessons.get(s.lessonId)
      if (!l?.graph) continue
      const b = await st.books.get(l.bookId)
      out.push({ s, l, g: l.graph, bookTitle: b?.title ?? '' })
    }
    return out
  }

  async function memory(u: string): Promise<MemoryOverview> {
    const now = clock()
    const all = await allStudies(u)
    const doc = (await mems.get(u)) ?? emptyMem(u)
    const derived = all.flatMap(({ s, g, l }) => forgetEvents(s.brain, g, l.id, now))
    const timeline = [...doc.events, ...derived.filter((d) => d.at <= now)].sort((a, b) => b.at - a.at).slice(0, 80)
    const beliefs = all.flatMap(({ s }) => Object.values(s.brain.beliefs).filter((b) => b.evidence || b.state === 'wrong'))
    const p = await profile(u)
    const weak = all.flatMap(({ g, l }) => {
      const local = { updatedAt: p.learner.updatedAt, mastery: {} as LearnerModel['mastery'] }
      for (const [k, v] of Object.entries(p.learner.mastery)) {
        const [edge, lid] = k.split('@')
        if (lid === l.id) local.mastery[edge] = { ...v, edge }
      }
      return weakPoints(local, g, now, 3).map((w) => ({ ...w, lessonId: l.id, lessonTitle: g.title }))
    }).sort((a, b) => a.level - b.level).slice(0, 6)
    const recent = [...all].sort((a, b) => (b.s.turns.at(-1)?.at ?? 0) - (a.s.turns.at(-1)?.at ?? 0))[0]
    return {
      now,
      working: {
        lessonTitle: recent?.g.title ?? null,
        turns: (recent?.s.turns ?? []).slice(-6).map((t) => ({ who: t.who, text: t.text.slice(0, 80) })),
      },
      episodic: { total: doc.events.length, week: doc.events.filter((e) => now - e.at < 7 * 86400000).length },
      semantic: {
        beliefs: beliefs.length, lessons: all.length,
        right: beliefs.filter((b) => b.state === 'right').length, wrong: beliefs.filter((b) => b.state === 'wrong').length,
        vague: beliefs.filter((b) => b.state === 'vague').length, fading: beliefs.filter((b) => recall(b, now) < FORGET_AT).length,
      },
      learner: { tracked: Object.keys(p.learner.mastery).length, weak },
      forecast: forecast(all.map(({ s }) => s.brain), now),
      curves: curves(all.map(({ s, g, l }) => ({ brain: s.brain, g, lessonId: l.id })), now),
      queue: reviewQueue(all.map(({ s, g, l, bookTitle }) => ({ brain: s.brain, g, lessonId: l.id, bookTitle })), now).slice(0, 12),
      timeline,
    }
  }

  async function weeklyReport(u: string): Promise<WeeklyReply> {
    const now = clock()
    const from = now - 7 * 86400000
    const doc = (await mems.get(u)) ?? emptyMem(u)
    const all = await allStudies(u)
    const derived = all.flatMap(({ s, g, l }) => forgetEvents(s.brain, g, l.id, now)).filter((d) => d.at >= from && d.at <= now)
    const events = [...doc.events, ...derived]
    if (billing && !(await billing.can(u, 'weeklyReport'))) {
      const inRange = events.filter((e) => e.at >= from)
      return { locked: true, preview: { learned: inRange.filter((e) => e.kind === 'learned').length, fixed: inRange.filter((e) => e.kind === 'fixed').length, forgot: inRange.filter((e) => e.kind === 'forgot').length } }
    }
    const p = await profile(u)
    const ov = await memory(u)
    return {
      locked: false,
      report: weekly(events, from, now, {
        lessons: all.map(({ s, g, l }) => ({ lessonId: l.id, title: g.title, progress: progressOf(s.brain, g, now) })).sort((a, b) => b.progress - a.progress),
        weak: ov.learner.weak.slice(0, 4).map((w) => ({ text: w.text, lessonTitle: w.lessonTitle })),
        next: reviewQueue(all.map(({ s, g, l, bookTitle }) => ({ brain: s.brain, g, lessonId: l.id, bookTitle })), now + 7 * 86400000, 0).slice(0, 5),
      }),
    }
    void p
  }

  /** 首页"今天该复习"：所有课里快忘了的，最多几条。 */
  async function dueToday(u: string) {
    const now = clock()
    const all = await allStudies(u)
    return reviewQueue(all.map(({ s, g, l, bookTitle }) => ({ brain: s.brain, g, lessonId: l.id, bookTitle })), now, 1).slice(0, 6)
  }

  return {
    memory, weeklyReport, dueToday,
    counts: async (u: string) => ({ books: await ownBooks(u), lessons: await ownReady(u) }),
    chessStart, chessGet, chessRoll, chessAnswer,
    importBook, ocr, books, deleteBook, prepare,
    lessons: async (u: string, bookId: string) => {
      await ownBook(u, bookId)
      return (await st.lessons.list((l) => l.bookId === bookId)).sort((a, b) => a.order - b.order).map(({ graph: _g, ...rest }) => rest)
    },
    renameLesson: async (u: string, id: string, title: string) => {
      const l = await ownLesson(u, id)
      await st.lessons.put({ ...l, title: title.trim().slice(0, 40) || l.title })
    },
    study: studyView, open, teach: teachTurn, ask: askAbo, quiz, sleep: sleepTurn,
    aboTools, makeOutline, makeModel, removeTool,
    exportUser: async (u: string) => ({
      books: await st.books.list((b) => b.userId === u), lessons: await st.lessons.list((l) => l.userId === u),
      studies: await st.studies.list((s) => s.userId === u), profile: await st.profiles.get(u), memory: await mems.get(u),
      outlines: (await outlines.list((x) => x.userId === u)).map(strip), models: (await models.list((x) => x.userId === u)).map(strip),
    }),
    async deleteUser(u: string) {
      let n = 0
      for (const b of await st.books.list((x) => x.userId === u)) {
        await deleteBook(u, b.id)
        n++
      }
      await st.profiles.remove(u)
      await mems.remove(u)
      return n
    },
  }
}

type XiaowenAct = XAction | 'quiz' | 'after_sleep'
export type BuddyEngine = ReturnType<typeof createBuddyEngine>

/** 只接受知识图里真实存在的关系，引文必须出自学生原话。 */
export function parseClaims(raw: unknown, g: LessonGraph, said: string): Claim[] {
  const ids = new Set(g.edges.map((e) => e.id))
  const mids = new Set(g.misconceptions.map((m) => m.id))
  const norm = (x: string) => x.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
  const out: Claim[] = []
  for (const c of Array.isArray(raw) ? raw : []) {
    const o = c as Record<string, unknown>
    const edge = str(o.edge, 10)
    const state = o.state === 'right' || o.state === 'wrong' || o.state === 'vague' ? o.state : null
    if (!ids.has(edge) || !state || out.some((x) => x.edge === edge)) continue
    const quote = str(o.quote, 200)
    if (quote && !norm(said).includes(norm(quote))) continue
    const mis = str(o.misconception, 10)
    out.push({ edge, state, misconception: mids.has(mis) ? mis : null, wrongText: str(o.wrong_text, 120) || null })
  }
  return out
}

/** 和问题最相关的关系：小问正在追问的那条优先，其余按字面重合度。 */
function relatedEdges(g: LessonGraph, q: string, focus: string | null): string[] {
  const norm = (x: string) => x.replace(/[\s\p{P}\p{S}]/gu, '')
  const bi = (x: string) => new Set([...norm(x)].map((_, i, a) => a.slice(i, i + 2).join('')).filter((y) => y.length === 2))
  const Q = bi(q)
  const scored = g.edges.map((e) => {
    const E = bi(e.text + (g.nodes.find((n) => n.id === e.to)?.label ?? ''))
    let n = 0
    for (const x of E) if (Q.has(x)) n++
    return { id: e.id, s: n / Math.max(1, Math.min(E.size, Q.size)) }
  }).sort((a, b) => b.s - a.s)
  const picked = scored.filter((x) => x.s > 0.15).slice(0, 2).map((x) => x.id)
  if (focus && !picked.includes(focus)) picked.unshift(focus)
  return picked.length ? picked.slice(0, 3) : [g.edges.find((e) => e.level === 'core')!.id]
}

/** 提示等级低于 4 时，回答里不能整句说出相关关系的结论。 */
export function leaks(text: string, g: LessonGraph, edges: string[]): boolean {
  const norm = (x: string) => x.replace(/[\s\p{P}\p{S}]/gu, '')
  const t = norm(text)
  return edges.some((id) => {
    const e = g.edges.find((x) => x.id === id)
    if (!e) return false
    const k = norm(e.text)
    return k.length >= 6 && t.includes(k)
  })
}

function learnerSummary(m: LearnerModel, g: LessonGraph, now: number): string {
  const text = new Map(g.edges.map((e) => [e.id, e.text]))
  const xs = Object.values(m.mastery).filter((x) => text.has(x.edge)).map((x) => {
    const lv = level(x, now)
    const tag = lv > 0.7 ? '掌握得不错' : lv > 0.4 ? '有点印象' : '还不太会'
    return `- ${text.get(x.edge)}：${tag}${x.asked ? `，问过你 ${x.asked} 次` : ''}${x.lastStuck ? `，上次卡在"${x.lastStuck.slice(0, 40)}"` : ''}`
  })
  return xs.length ? xs.join('\n') : '（第一次学这一课，还不了解他）'
}

