import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { BuddyEvent, LessonGraph } from '../../shared/buddy'
import { emptyBrain, teach } from '../src/buddy/brain'
import { createBilling, PaywallError } from '../src/buddy/billing'
import { createDemoBuddyRoles } from '../src/buddy/demoRoles'
import { createBuddyEngine } from '../src/buddy/engine'
import { forecast, forgetAt, remember, reviewQueue, teachEvents, weekly, emptyMem, MAX_EVENTS } from '../src/buddy/memory'
import { createDocStore } from '../src/buddy/store'

const DAY = 86400000
const src = { page: 1, chunk: 'C1' }
const g: LessonGraph = {
  title: '串联', subject: 'physics', grade: 8, summary: '',
  nodes: [{ id: 'N1', kind: 'concept', label: '串联', text: '', level: 'core', source: src }, { id: 'N2', kind: 'concept', label: '电流', text: '', level: 'core', source: src }],
  edges: [
    { id: 'E1', from: 'N1', to: 'N2', rel: 'property', text: '串联电路中电流处处相等', level: 'core', source: src },
    { id: 'E2', from: 'N2', to: 'N1', rel: 'property', text: '电流经过灯泡不会被消耗', level: 'core', source: src },
  ],
  misconceptions: [], quiz: [],
}

describe('情景记忆', () => {
  it('讲通、学会、带偏、复习分别记下来，并附上原话', () => {
    const ev = teachEvents([
      { edge: 'E1', from: null, to: 'right' }, { edge: 'E2', from: 'wrong', to: 'right' },
    ], ['E9'], g, 'L1', '我讲的原话', 100)
    expect(ev.map((e) => e.kind)).toEqual(['learned', 'fixed', 'reviewed'])
    expect(ev[0]).toMatchObject({ lessonId: 'L1', quote: '我讲的原话', text: '串联电路中电流处处相等' })
  })

  it('日志有上限，旧的先丢', () => {
    let doc = emptyMem('u')
    for (let i = 0; i < MAX_EVENTS + 5; i++) doc = remember(doc, { at: i, lessonId: 'L', lessonTitle: '', kind: 'learned', who: 'xiaowen', edge: null, text: '', quote: null })
    expect(doc.events).toHaveLength(MAX_EVENTS)
    expect(doc.events[0].at).toBe(5)
  })
})

describe('复习队列与遗忘预测', () => {
  const b = teach(teach(emptyBrain(0), [{ edge: 'E1', state: 'right' }], { turn: 1, text: 'a' }, 0).brain,
    [{ edge: 'E2', state: 'wrong', wrongText: '会被消耗' }], { turn: 2, text: 'b' }, 0).brain

  it('只排对的、亲口教过的；快忘的排前面', () => {
    const q = reviewQueue([{ brain: b, g, lessonId: 'L1', bookTitle: '物理' }], 0, 3)
    expect(q.map((x) => x.edge)).toEqual(['E1'])
    expect(q[0].forgetAt).toBe(forgetAt(b.beliefs.E1))
    expect(reviewQueue([{ brain: b, g, lessonId: 'L1', bookTitle: '' }], 5 * DAY)[0].overdue).toBe(true)
  })

  it('按提醒复习能记得更久', () => {
    const f = forecast([b], 0, 7)
    expect(f[0]).toEqual({ day: 0, none: 1, reviewed: 1 })
    expect(f[7].none).toBe(0)
    expect(f[7].reviewed).toBe(1)
  })

  it('周报：数清这周学会、讲通、遗忘，并给出下周先复习什么', () => {
    const r = weekly([
      { at: 1, lessonId: 'L', lessonTitle: '', kind: 'learned', who: 'xiaowen', edge: 'E1', text: '', quote: null },
      { at: 2, lessonId: 'L', lessonTitle: '', kind: 'fixed', who: 'xiaowen', edge: 'E2', text: '', quote: null },
      { at: 3, lessonId: 'L', lessonTitle: '', kind: 'forgot', who: 'xiaowen', edge: 'E1', text: '', quote: null },
      { at: 99, lessonId: 'L', lessonTitle: '', kind: 'learned', who: 'xiaowen', edge: 'E1', text: '', quote: null },
    ], 0, 10, { lessons: [], weak: [], next: [{ lessonId: 'L', lessonTitle: '', bookTitle: '', edge: 'E1', text: '串联电路中电流处处相等', recall: 0.4, forgetAt: 0, overdue: true }] })
    expect(r.counts).toMatchObject({ learned: 1, fixed: 1, forgot: 1 })
    expect(r.summary).toContain('教会了小问 2 条')
    expect(r.summary).toContain('串联电路中电流处处相等')
  })
})

describe('订阅', () => {
  const dir = mkdtempSync(join(tmpdir(), 'billing-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  let now = Date.UTC(2026, 11, 5, 4)
  const bill = createBilling({ accounts: createDocStore(dir, 'accounts'), leads: createDocStore(dir, 'leads') }, () => now, { demoPay: true })
  const U = '11111111-2222-4333-8444-555555555555'

  it('免费版：每天 40 句，用完返回付费墙；第二天重置', async () => {
    for (let i = 0; i < 40; i++) await bill.meter(U, 'turns')
    await expect(bill.meter(U, 'turns')).rejects.toBeInstanceOf(PaywallError)
    await expect(bill.meter(U, 'turns')).rejects.toMatchObject({ status: 402, paywall: { feature: 'turns', limit: 40 } })
    now += DAY
    await expect(bill.meter(U, 'turns')).resolves.toBeUndefined()
  })

  it('免费版不能拍照导入，课本数有上限', async () => {
    await expect(bill.meter(U, 'ocr')).rejects.toMatchObject({ paywall: { feature: 'ocr' } })
    await expect(bill.checkCount(U, 'books', 1)).rejects.toMatchObject({ paywall: { feature: 'books', limit: 1 } })
    await expect(bill.checkCount(U, 'books', 0)).resolves.toBeUndefined()
    expect(await bill.can(U, 'weeklyReport')).toBe(false)
  })

  it('下单、演示支付后开通学习版；续费顺延；到期回到免费版', async () => {
    const o = await bill.checkout(U, 'pro', 'month')
    expect(o).toMatchObject({ amount: 29, status: 'pending' })
    const v = await bill.payDemo(U, o.id)
    expect(v.plan).toBe('pro')
    expect(v.expiresAt).toBe(now + 30 * DAY)
    expect(v.autoRenew).toBe(true)
    await expect(bill.payDemo(U, o.id)).rejects.toThrow('已经处理过')
    expect(await bill.can(U, 'weeklyReport')).toBe(true)
    await bill.meter(U, 'ocr')
    await bill.checkCount(U, 'books', 50)

    const o2 = await bill.checkout(U, 'pro', 'year')
    const v2 = await bill.payDemo(U, o2.id)
    expect(v2.expiresAt).toBe(now + 395 * DAY)

    now += 400 * DAY
    expect((await bill.account(U)).plan).toBe('free')
  })

  it('学校版不能直接下单，要留线索；电话要像个电话', async () => {
    await expect(bill.checkout(U, 'school', 'year')).rejects.toThrow('按班级报价')
    await expect(bill.lead(U, { school: '某中学', contact: '王老师', phone: 'abc' })).rejects.toThrow('正确的电话')
    await expect(bill.lead(U, { school: '某中学', contact: '王老师', phone: '021-12345678', classes: 6 })).resolves.toEqual({ ok: true })
  })
})

describe('引擎：记忆和订阅接起来', () => {
  const dir = mkdtempSync(join(tmpdir(), 'buddy-mem-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const U = '22222222-2222-4333-8444-555555555555'
  let now = Date.UTC(2026, 11, 5, 4)
  const st = {
    books: createDocStore<never>(dir, 'books'), lessons: createDocStore<never>(dir, 'lessons'),
    studies: createDocStore<never>(dir, 'studies'), profiles: createDocStore<never>(dir, 'learners'), memories: createDocStore<never>(dir, 'memories'),
  }
  const bill = createBilling({ accounts: createDocStore(dir, 'accounts'), leads: createDocStore(dir, 'leads') }, () => now, { demoPay: true })
  const engine = createBuddyEngine(st as never, () => ({ roles: createDemoBuddyRoles(0), demo: true }), () => now, bill)
  const PAGES = [{ page: 45, text: '第三节 串联\n把用电器逐个顺次连接起来的电路叫做串联电路。\n串联电路中电流处处相等。\n电流经过灯泡不会被消耗。' }]

  it('教学写进情景记忆；隔天回来小问主动来问快忘的；周报免费版锁住', async () => {
    await engine.importBook(U, { title: 'b', subject: 'physics', grade: 8, pages: PAGES })
    await expect(engine.importBook(U, { title: 'b2', subject: 'physics', grade: 8, pages: PAGES })).rejects.toMatchObject({ status: 402 })
    const lid = (await engine.books(U))[0].lessons[0].id
    await engine.prepare(U, lid)
    await engine.open(U, lid, () => {})
    await engine.teach(U, lid, '把用电器逐个顺次连接起来的电路叫做串联电路', () => {})
    await engine.teach(U, lid, '电流经过灯泡不会被消耗', () => {})

    let m = await engine.memory(U)
    expect(m.timeline.map((e) => e.kind)).toEqual(expect.arrayContaining(['learned', 'fixed']))
    expect(m.timeline.find((e) => e.kind === 'fixed')?.quote).toBe('电流经过灯泡不会被消耗')
    expect(m.semantic.right).toBeGreaterThanOrEqual(2)
    expect(m.working.turns.length).toBeGreaterThan(0)

    now += 1.2 * DAY
    const ev: BuddyEvent[] = []
    await engine.open(U, lid, (e) => ev.push(e))
    const said = ev.find((e) => e.type === 'end')
    expect(said?.type === 'end' && said.turn.text).toMatch(/想不起来/)
    m = await engine.memory(U)
    expect(m.queue.length).toBeGreaterThan(0)
    expect(m.timeline.some((e) => e.kind === 'prompted')).toBe(true)

    // 同一天再打开，不会重复问
    const ev2: BuddyEvent[] = []
    await engine.open(U, lid, (e) => ev2.push(e))
    expect(ev2.some((e) => e.type === 'end')).toBe(false)

    const w = await engine.weeklyReport(U)
    expect(w.locked).toBe(true)
    if (w.locked) expect(w.preview.learned + w.preview.fixed).toBeGreaterThan(0)

    const o = await bill.checkout(U, 'pro', 'month')
    await bill.payDemo(U, o.id)
    const w2 = await engine.weeklyReport(U)
    expect(w2.locked).toBe(false)
    if (!w2.locked) expect(w2.report.summary).toContain('教会了小问')
  })
})
