import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { BuddyEvent, LessonGraph } from '../../shared/buddy'
import { createDemoBuddyRoles } from '../src/buddy/demoRoles'
import { createBuddyEngine, leaks, parseClaims } from '../src/buddy/engine'
import { splitLessons, chunkPages } from '../src/buddy/book'
import { normalizeGraph } from '../src/buddy/graph'
import type { BuddyRoles } from '../src/buddy/roles'
import { createDocStore } from '../src/buddy/store'

const dir = mkdtempSync(join(tmpdir(), 'buddy-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const U = '11111111-2222-4333-8444-555555555555'
const OTHER = '99999999-2222-4333-8444-555555555555'

const PAGES = [
  { page: 45, text: '第三节 串联和并联\n把用电器逐个顺次连接起来的电路叫做串联电路。\n串联电路中电流处处相等。\n电流经过灯泡不会被消耗。' },
  { page: 46, text: '把用电器并列连接起来的电路叫做并联电路。\n并联电路干路电流等于各支路电流之和。' },
]

function setup(roles: BuddyRoles = createDemoBuddyRoles(0), demo = true) {
  let now = Date.UTC(2026, 11, 5, 8)
  const st = {
    books: createDocStore<never>(dir, 'books'), lessons: createDocStore<never>(dir, 'lessons'),
    studies: createDocStore<never>(dir, 'studies'), profiles: createDocStore<never>(dir, 'learners'),
  }
  const engine = createBuddyEngine(st as never, () => ({ roles, demo }), () => now)
  const run = async (fn: (emit: (e: BuddyEvent) => void) => Promise<unknown>) => {
    const ev: BuddyEvent[] = []
    await fn((e) => ev.push(e))
    return ev
  }
  return { engine, run, tick: (ms: number) => { now += ms } }
}

describe('导入与分课', () => {
  it('按页切块并记住页码；遇到章节标题分课', () => {
    const cs = chunkPages(PAGES)
    expect(cs[0]).toEqual({ id: 'C1', page: 45, text: '第三节 串联和并联' })
    expect(cs.at(-1)!.page).toBe(46)
    const ls = splitLessons([...cs, { id: 'C9', page: 47, text: '第四节 电压' }, { id: 'C10', page: 47, text: '电压是形成电流的原因。' }])
    expect(ls.map((l) => l.title)).toEqual(['第三节 串联和并联', '第四节 电压'])
  })

  it('知识图规整：丢掉悬空的边、错误概念和题目，出处带页码', () => {
    const g = normalizeGraph({
      nodes: [{ id: 'n1', label: '串联' }, { id: 'n2', label: '电流' }],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', text: '串联电路中电流处处相等', source: 'C3' }, { id: 'e2', from: 'n1', to: 'nX', text: '悬空' }],
      misconceptions: [{ id: 'm1', edge: 'e1', wrong: '前面的电流大' }, { id: 'm2', edge: 'e9', wrong: 'x' }],
      quiz: [
        { type: 'choice', q: '?', options: ['大', '一样'], answer: '一样', needs: ['e1'], traps: { m1: '大' } },
        { type: 'choice', q: '?', options: ['a', 'b'], answer: 'c', needs: ['e1'] },
        { type: 'judge', q: '?', answer: '正确', needs: ['e9'] },
      ],
    }, { title: 't', subject: 'physics', grade: 8 }, new Map([['C3', 45]]))
    expect(g.edges).toHaveLength(1)
    expect(g.edges[0].source).toEqual({ chunk: 'C3', page: 45 })
    expect(g.misconceptions).toHaveLength(1)
    expect(g.quiz).toHaveLength(1)
    expect(g.quiz[0].traps).toEqual({ M1: '大' })
  })
})

describe('演示模式：完整学一课', () => {
  const { engine, run, tick } = setup()
  let lessonId = ''

  it('导入教材、备课', async () => {
    const bookId = await engine.importBook(U, { title: '物理八年级上', subject: 'physics', grade: 8, pages: PAGES })
    const books = await engine.books(U)
    expect(books[0].pages).toBe(2)
    lessonId = books[0].lessons[0].id
    expect((await engine.prepare(U, lessonId)).status).toBe('ready')
    await expect(engine.study(OTHER, lessonId)).rejects.toThrow('找不到')
    expect((await engine.lessons(U, bookId))[0].status).toBe('ready')
  })

  it('开场：小问打招呼，大脑里预装了错误概念', async () => {
    const ev = await run((e) => engine.open(U, lessonId, e))
    expect(ev.some((e) => e.type === 'end' && e.turn.who === 'xiaowen')).toBe(true)
    const v = await engine.study(U, lessonId)
    expect(v.brain.some((b) => b.state === 'wrong')).toBe(true)
    expect(v.progress).toBe(0)
  })

  it('讲对一条：小问大脑更新，进度上升', async () => {
    const ev = await run((e) => engine.teach(U, lessonId, '把用电器逐个顺次连接起来的电路叫做串联电路', e))
    const brain = ev.find((e) => e.type === 'brain')
    expect(brain?.type === 'brain' && brain.changed.some((c) => c.to === 'right')).toBe(true)
    expect((await engine.study(U, lessonId)).progress).toBeGreaterThan(0)
  })

  it('问阿博：给提示不给结论，并记下学生卡在哪', async () => {
    const ev = await run((e) => engine.ask(U, lessonId, '电流经过灯泡到底会不会被消耗？', e))
    const end = ev.find((e) => e.type === 'end' && e.turn.who === 'abo')
    expect(end?.type === 'end' && end.turn.hintLevel).toBeGreaterThanOrEqual(1)
    const v = await engine.study(U, lessonId)
    expect(v.weak.some((w) => w.asked > 0)).toBe(true)
  })

  it('连续问阿博，提示逐级加深', async () => {
    const levels: number[] = []
    for (let i = 0; i < 3; i++) {
      const ev = await run((e) => engine.ask(U, lessonId, '还是不懂电流经过灯泡会不会被消耗', e))
      const end = ev.filter((e) => e.type === 'end').at(-1)
      if (end?.type === 'end') levels.push(end.turn.hintLevel ?? 0)
    }
    expect(levels[2]).toBeGreaterThan(levels[0])
    expect(levels.at(-1)).toBe(4)
  })

  it('讲通错误概念：小问恍然大悟', async () => {
    const ev = await run((e) => engine.teach(U, lessonId, '电流经过灯泡不会被消耗', e))
    const start = ev.find((e) => e.type === 'start')
    expect(start?.type === 'start' && start.mood).toBe('aha')
  })

  it('小测：只凭小问的大脑作答，答错的说明原因', async () => {
    const ev = await run((e) => engine.quiz(U, lessonId, e))
    expect(ev.filter((e) => e.type === 'end').length).toBeGreaterThanOrEqual(1)
    const v = await engine.study(U, lessonId)
    const rec = v.quizzes.at(-1)!
    expect(rec.results.length).toBeGreaterThan(0)
    for (const r of rec.results) {
      if (r.correct) expect(r.quotes.length).toBeGreaterThan(0)
      else expect(r.because).toMatch(/小问|没教/)
    }
  })

  it('睡一觉：今天学的被巩固，过几天不复习会忘', async () => {
    await run((e) => engine.sleep(U, lessonId, e))
    const after = await engine.study(U, lessonId)
    expect(after.sleeps).toBe(1)
    tick(6 * 86400000)
    const later = await engine.study(U, lessonId)
    expect(later.brain.filter((b) => b.fading).length).toBeGreaterThan(after.brain.filter((b) => b.fading).length)
  })

  it('删除用户数据', async () => {
    // 自己导入的 1 本 + 示例教材
    expect(await engine.deleteUser(U)).toBeGreaterThan(1)
    // 删除后像新用户一样，书架上只剩重新放回的示例教材
    const left = await engine.books(U)
    expect(left.every((b) => b.sample && b.lessons.every((l) => l.progress === 0))).toBe(true)
  })
})

describe('防护', () => {
  const g = { edges: [{ id: 'E1', text: '串联电路中电流处处相等' }], misconceptions: [{ id: 'M1' }], nodes: [] } as unknown as LessonGraph

  it('分析器的说法只认知识图里的关系，引文必须出自原话', () => {
    const cs = parseClaims([
      { edge: 'E1', state: 'right', quote: '电流处处相等' },
      { edge: 'E9', state: 'right' },
      { edge: 'E1', state: 'wrong' },
    ], g, '我觉得串联电路里电流处处相等')
    expect(cs).toEqual([{ edge: 'E1', state: 'right', misconception: null, wrongText: null }])
    expect(parseClaims([{ edge: 'E1', state: 'right', quote: '编出来的话' }], g, '别的内容')).toEqual([])
  })

  it('阿博整句说出结论算泄露', () => {
    expect(leaks('其实串联电路中电流处处相等哦', g, ['E1'])).toBe(true)
    expect(leaks('你想想水管里的水会变少吗？', g, ['E1'])).toBe(false)
  })

  it('阿博说漏了会自动重说一次', async () => {
    let calls = 0
    const base = createDemoBuddyRoles(0)
    const roles: BuddyRoles = {
      ...base,
      abo: async function* () {
        calls++
        yield calls === 1 ? '答案就是：串联电路中电流处处相等' : '你想想，水流过水管会变少吗？'
      },
    }
    const { engine, run } = setup(roles)
    await engine.importBook(OTHER, { title: 'b', subject: 'physics', grade: 8, pages: PAGES })
    const lid = (await engine.books(OTHER))[0].lessons[0].id
    await engine.prepare(OTHER, lid)
    const ev = await run((e) => engine.ask(OTHER, lid, '串联电路中电流处处相等吗', e))
    expect(calls).toBe(2)
    expect(ev.some((e) => e.type === 'retract')).toBe(true)
    const v = await engine.study(OTHER, lid)
    expect(v.turns.at(-1)!.text).toContain('水管')
  })
})
