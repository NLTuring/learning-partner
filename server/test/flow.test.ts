import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { StreamEvent, TurnKind } from '../../shared/types'
import { createEngine } from '../src/core/engine'
import { createFileStore } from '../src/core/store'
import { verifyQuote } from '../src/core/util'
import { createDemoRoles } from '../src/roles/demoRoles'

const dir = mkdtempSync(join(tmpdir(), 'feynman-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const U = '11111111-2222-4333-8444-555555555555'

function setup() {
  const engine = createEngine(createFileStore(dir), createDemoRoles(0), true)
  const say = async (id: string, text: string, kind: TurnKind = 'normal') => {
    const ev: StreamEvent[] = []
    await engine.turn(U, id, text, kind, (e) => ev.push(e))
    const end = ev.find((e) => e.type === 'student_end')
    const start = ev.find((e) => e.type === 'student_start')
    return { ev, text: end?.type === 'student_end' ? end.turn.text : '', start: start?.type === 'student_start' ? start : null }
  }
  return { engine, say }
}

describe('演示模式：完整讲一次光合作用', () => {
  const { engine, say } = setup()
  let id = ''

  it('开课、备课、开场', async () => {
    id = await engine.create(U, { concept: '光合作用', depth: 'intro', persona: 'layman', mode: 'text', duration: 5, selfRating: 4 })
    expect(await engine.prepare(U, id, false)).toEqual({ status: 'ready' })
    const ev: StreamEvent[] = []
    await engine.open(U, id, (e) => ev.push(e))
    expect(ev.map((e) => e.type)).toEqual(['student_start', ...ev.slice(1, -1).map(() => 'delta'), 'student_end'])
    expect((await engine.get(U, id)).stage).toBe('summary')
  })

  it('概括 → 学生请展开；讲解中只简短回应', async () => {
    expect((await say(id, '光合作用就是植物自己给自己做饭。')).start?.action).toBe('invite')
    const r = await say(id, '植物在阳光下晒一晒，就长出了糖。然后它会放出氧气，氧气是从二氧化碳里分出来的。')
    expect(r.start?.action).toBe('backchannel')
  })

  it('讲完后先问跳步（按讲的顺序），回答后"恍然大悟"', async () => {
    const r = await say(id, '', 'done_explaining')
    expect(r.start?.action).toBe('ask')
    expect(r.text).toContain('植物在阳光下晒一晒')
    expect(r.text).not.toMatch(/叶绿素|能量/)
    const r2 = await say(id, '叶子里有叶绿素，能吸收阳光的能量，再用这个能量把二氧化碳和水做成糖。')
    expect(r2.start?.aha).toBe(true)
    expect(r2.text).toContain('水在这里面干什么用')
    const s = await engine.get(U, id)
    expect(s.learnedTerms).toContain('叶绿素')
    expect(s.stars.find((x) => x.id === 'P4')?.coverage).toBe('covered')
  })

  it('坦白不知道 → 学生安慰并继续；问题用完 → 迁移题 → 复述 → 结束', async () => {
    const r = await say(id, '', 'dont_know')
    expect(r.text).toMatch(/没关系|没事/)
    let s = await engine.get(U, id)
    for (let i = 0; i < 6 && s.stage !== 'teach_back'; i++) {
      await say(id, '没有光就做不了糖，它会慢慢变弱。')
      s = await engine.get(U, id)
    }
    expect(s.transferAsked).toBe(true)
    expect(s.stage).toBe('teach_back')
    expect(s.turns[s.turns.length - 1].text).toMatch(/我理解得对吗/)
    const end = await say(id, '对，差不多就是这样。')
    expect(end.start?.action).toBe('end')
    expect((await engine.get(U, id)).stage).toBe('wrap')
  })

  it('报告：引文都属实，严重错误触发一票否决', async () => {
    const s = await engine.finish(U, id)
    const r = s.report!
    expect(s.stage).toBe('done')
    expect(r.errors[0].quote.text).toContain('二氧化碳')
    expect(r.vetoed).toBe(true)
    expect(r.verdict).toBe('partial')
    expect(r.skipped[0]?.filled).toBe(true)
    expect(r.gaps.length).toBeGreaterThan(0)
    for (const q of [...r.errors, ...r.skipped, ...r.unclear, ...r.gaps, ...r.strengths].map((x) => x.quote)) {
      expect(verifyQuote(q, s.turns), q.text).not.toBeNull()
    }
    expect(r.reveal.points).toHaveLength(5)
  })

  it('异议成立后撤回并重新算分；漏讲可以标为不在范围', async () => {
    const before = (await engine.get(U, id)).report!
    const after = (await engine.dispute(U, id, before.errors[0].id, '我说的是二氧化碳参与了，不是说氧气全来自它')).report!
    expect(after.errors[0].dispute?.status).toBe('retracted')
    expect(after.vetoed).toBe(false)
    expect(after.total).toBeGreaterThanOrEqual(before.total)
    const miss = after.missing[0]
    if (miss) {
      const r3 = (await engine.exclude(U, id, miss.id)).report!
      expect(r3.missing.find((m) => m.id === miss.id)).toBeUndefined()
      expect(r3.reveal.points.find((p) => p.id === miss.point)?.coverage).toBe('excluded')
    }
  })

  it('只讲薄弱点：带着上次的困惑开场；书架能列出来；重新加载能读回', async () => {
    const id2 = await engine.create(U, { concept: '光合作用', depth: 'intro', persona: 'layman', mode: 'text', duration: 10, selfRating: 3, retakeOf: id })
    await engine.prepare(U, id2, false)
    let opening = ''
    await engine.open(U, id2, (e) => { if (e.type === 'student_end') opening = e.turn.text })
    expect(opening).toContain('上次')
    expect((await engine.get(U, id2)).questionBudget).toBe(3)
    const shelf = await engine.concepts(U)
    expect(shelf[0].concept).toBe('光合作用')
    expect(shelf[0].sessions).toHaveLength(2)
    const fresh = createEngine(createFileStore(dir), createDemoRoles(0), true)
    expect((await fresh.get(U, id)).report?.verdict).toBeTruthy()
  })

  it('概括、讲解中的简短回应不等助教：学生先开口；追问要等助教分析完', async () => {
    const base = createDemoRoles(0)
    const slow = createEngine(createFileStore(dir), {
      ...base, analyze: async (c) => { await new Promise((r) => setTimeout(r, 30)); return base.analyze(c) },
    }, true)
    const id3 = await slow.create(U, { concept: '光合作用', depth: 'intro', persona: 'layman', mode: 'text', duration: 5, selfRating: 3 })
    await slow.prepare(U, id3, false)
    await slow.open(U, id3, () => {})
    const order = async (text: string, kind: TurnKind = 'normal') => {
      const ev: string[] = []
      await slow.turn(U, id3, text, kind, (e) => ev.push(e.type))
      return ev.filter((t) => t === 'student_start' || t === 'progress')
    }
    expect(await order('光合作用就是植物自己给自己做饭。')).toEqual(['student_start', 'progress'])
    expect(await order('植物在阳光下晒一晒，就长出了糖。')).toEqual(['student_start', 'progress'])
    expect(await order('', 'done_explaining')).toEqual(['progress', 'student_start'])
  })

  it('别人的会话访问不到；太大的概念建议拆分', async () => {
    await expect(engine.get('99999999-2222-4333-8444-555555555555', id)).rejects.toThrow(/找不到/)
    const big = await engine.create(U, { concept: '机器学习', depth: 'intro', persona: 'kid', mode: 'text', duration: 5, selfRating: 3 })
    const p = await engine.prepare(U, big, false)
    expect(p.status).toBe('split')
    expect(p.split).toContain('梯度下降')
  })
})
