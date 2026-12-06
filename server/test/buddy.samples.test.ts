import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { BuddyEvent } from '../../shared/buddy'
import { answer, emptyBrain, seedMisconceptions, teach } from '../src/buddy/brain'
import { createBilling } from '../src/buddy/billing'
import { demoAnalyze } from '../src/buddy/demoRoles'
import { createDemoBuddyRoles } from '../src/buddy/demoRoles'
import { createBuddyEngine } from '../src/buddy/engine'
import { SAMPLE_BOOKS } from '../src/buddy/samples'
import { createDocStore } from '../src/buddy/store'

const dir = mkdtempSync(join(tmpdir(), 'buddy-samples-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const U = '22222222-2222-4333-8444-555555555555'

describe('示例教材的内容', () => {
  const lessons = SAMPLE_BOOKS.flatMap((b) => b.lessons.map((l) => ({ b, l })))

  it('六个学科，每本至少 4 课', () => {
    expect(new Set(SAMPLE_BOOKS.map((b) => b.subject)).size).toBe(6)
    for (const b of SAMPLE_BOOKS) expect(b.lessons.length).toBeGreaterThanOrEqual(4)
    expect(lessons.length).toBeGreaterThanOrEqual(35)
  })

  it.each(lessons.map(({ b, l }) => [`${b.title} ${l.title}`, l] as const))('%s：结构完整', (_, l) => {
    const g = l.graph
    expect(g.edges.filter((e) => e.level === 'core').length).toBeGreaterThanOrEqual(3)
    expect(g.misconceptions.length).toBeGreaterThanOrEqual(1)
    expect(g.quiz.length).toBeGreaterThanOrEqual(3)
    // 每条核心知识点都有题考到
    const tested = new Set(g.quiz.flatMap((q) => q.needs))
    for (const e of g.edges.filter((x) => x.level === 'core')) expect(tested, `${e.text} 没有题`).toContain(e.id)
    // 每条知识点都有页码，阿博的第 2 级提示用得上
    for (const e of g.edges) expect(e.source.page).not.toBeNull()
    // 错误说法设下的陷阱一定是错的答案
    for (const q of g.quiz) for (const t of Object.values(q.traps)) expect(t).not.toBe(q.answer)
  })

  it.each(lessons.map(({ b, l }) => [`${b.title} ${l.title}`, l] as const))('%s：小问预装的错误说法会让他答错题', (_, l) => {
    const g = l.graph
    const brain = seedMisconceptions(emptyBrain(0), g, 0)
    const wrong = Object.values(brain.beliefs)[0]
    const hit = g.quiz.filter((q) => q.needs.includes(wrong.edge))
    expect(hit.length, `${wrong.wrongText} 没有对应的题`).toBeGreaterThan(0)
    for (const q of hit) expect(answer(brain, q, g.misconceptions, 0).correct).toBe(false)
  })

  it.each(lessons.map(({ b, l }) => [`${b.title} ${l.title}`, l] as const))('%s：把课本原话讲给小问，他能听懂并答对', (_, l) => {
    const g = l.graph
    let brain = seedMisconceptions(emptyBrain(0), g, 0)
    for (const [i, e] of g.edges.entries()) {
      const states = Object.fromEntries(Object.values(brain.beliefs).map((b) => [b.edge, b.state]))
      const out = demoAnalyze({ lesson: g, brain: '', transcript: '', latest: e.text, turn: i + 1, states })
      const claims = (out.claims as { edge: string; state: 'right' | 'wrong' | 'vague' }[]).filter((c) => c.edge === e.id)
      expect(claims[0]?.state, `讲「${e.text}」没被认出来`).toBe('right')
      brain = teach(brain, claims, { turn: i + 1, text: e.text }, 0).brain
    }
    for (const q of g.quiz) expect(answer(brain, q, g.misconceptions, 0).correct, q.q).toBe(true)
  })
})

describe('书架上的示例教材', () => {
  const now = Date.UTC(2026, 11, 6, 8)
  const st = {
    books: createDocStore<never>(dir, 'books'), lessons: createDocStore<never>(dir, 'lessons'),
    studies: createDocStore<never>(dir, 'studies'), profiles: createDocStore<never>(dir, 'learners'),
  }
  const billing = createBilling({ accounts: createDocStore(dir, 'accounts'), leads: createDocStore(dir, 'leads') }, () => now, { demoPay: true })
  const engine = createBuddyEngine(st as never, () => ({ roles: createDemoBuddyRoles(0), demo: true }), () => now, billing)

  it('第一次打开书架就有示例教材，课已经备好', async () => {
    const bs = await engine.books(U)
    expect(bs.length).toBe(SAMPLE_BOOKS.length)
    expect(bs.every((b) => b.sample)).toBe(true)
    expect(bs.flatMap((b) => b.lessons).every((l) => l.status === 'ready')).toBe(true)
    expect(bs.map((b) => b.title)).toEqual(SAMPLE_BOOKS.map((b) => b.title))
  })

  it('打开示例课能直接上课', async () => {
    const l = (await engine.books(U))[0].lessons[2]
    const ev: BuddyEvent[] = []
    await engine.open(U, l.id, (e) => ev.push(e))
    expect(ev.some((e) => e.type === 'end')).toBe(true)
    await engine.teach(U, l.id, '声音是由物体的振动产生的，振动停止，发声也停止', (e) => ev.push(e))
    expect((await engine.study(U, l.id)).brain.some((b) => b.state === 'right')).toBe(true)
  })

  it('示例教材不占免费版额度：还能导入一本自己的书', async () => {
    expect(await engine.counts(U)).toEqual({ books: 0, lessons: 0 })
    const id = await engine.importBook(U, { title: '我的课本', subject: 'physics', grade: 8, pages: [{ page: 1, text: '第一节 力\n力是物体对物体的作用。' }] })
    expect(id).toBeTruthy()
    // 自己的书排在示例前面
    expect((await engine.books(U))[0].id).toBe(id)
    await expect(engine.importBook(U, { title: '第二本', subject: 'physics', grade: 8, pages: [{ page: 1, text: '力是物体对物体的作用。' }] })).rejects.toThrow(/1 本/)
  })

  it('示例内容更新后，书架上的课跟着更新，学过的记录还在', async () => {
    const b = (await engine.books(U)).find((x) => x.sample)!
    const lid = b.lessons[2].id
    const before = (await engine.study(U, lid)).brain.length
    // 模拟旧版本：知识图里少一道题
    const l = (await st.lessons.get(lid)) as unknown as { graph: { quiz: unknown[] } }
    await st.lessons.put({ ...l, graph: { ...l.graph, quiz: l.graph.quiz.slice(1) } } as never)
    await engine.books(U)
    const fresh = (await st.lessons.get(lid)) as unknown as { graph: { quiz: unknown[] } }
    expect(fresh.graph.quiz.length).toBe(SAMPLE_BOOKS[0].lessons[2].graph.quiz.length)
    expect((await engine.study(U, lid)).brain.length).toBe(before)
  })

  it('删掉的示例教材不会再放回来', async () => {
    const b = (await engine.books(U)).find((x) => x.sample)!
    await engine.deleteBook(U, b.id)
    const after = await engine.books(U)
    expect(after.some((x) => x.title === b.title)).toBe(false)
    expect(after.filter((x) => x.sample).length).toBe(SAMPLE_BOOKS.length - 1)
  })
})
