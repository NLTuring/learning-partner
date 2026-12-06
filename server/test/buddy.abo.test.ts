import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { evaluate, fmtNum, parse, substitute, varsOf } from '../../shared/expr'
import { normalizeModel, normalizeOutline, runModel } from '../src/buddy/abo'
import { demoModel } from '../src/buddy/demoAbo'
import { createDemoBuddyRoles } from '../src/buddy/demoRoles'
import { createBuddyEngine } from '../src/buddy/engine'
import { SAMPLE_BOOKS } from '../src/buddy/samples'
import { createDocStore } from '../src/buddy/store'

const dir = mkdtempSync(join(tmpdir(), 'buddy-abo-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const U = '33333333-2222-4333-8444-555555555555'
const ev = (s: string, env: Record<string, number> = {}) => evaluate(parse(s), env)

describe('公式求值', () => {
  it('四则运算、乘方、括号和优先级', () => {
    expect(ev('1 + 2 * 3')).toBe(7)
    expect(ev('(1 + 2) * 3')).toBe(9)
    expect(ev('2 ^ 3 ^ 2')).toBe(512)
    expect(ev('-2 ^ 2')).toBe(-4)
    expect(ev('10 / 4')).toBe(2.5)
    expect(ev('6 × 2 ÷ 3')).toBe(4)
  })
  it('变量、函数（三角函数按度）、常量', () => {
    expect(ev('s / t', { s: 60, t: 10 })).toBe(6)
    expect(ev('sin(30)')).toBeCloseTo(0.5)
    expect(ev('asin(0.5)')).toBeCloseTo(30)
    expect(ev('sqrt(16) + max(1, 5, 3)')).toBe(9)
    expect(ev('2 * pi')).toBeCloseTo(6.2832, 3)
    expect([...varsOf(parse('a * x + b'))].sort()).toEqual(['a', 'b', 'x'])
  })
  it('不安全或写错的公式会被拒绝', () => {
    expect(() => parse('process.exit()')).toThrow()
    expect(() => parse('alert(1)')).toThrow(/不支持函数/)
    expect(() => parse('1 +')).toThrow()
    expect(() => parse('a ; b')).toThrow(/不认识的符号/)
    expect(() => parse('(1 + 2')).toThrow()
    expect(() => ev('constructor', {})).toThrow(/没有定义/)
    expect(() => ev('toString + 1', {})).toThrow(/没有定义/)
    expect(() => parse('constructor(1)')).toThrow(/不支持函数/)
    expect(() => parse('x'.repeat(300))).toThrow(/太长/)
  })
  it('代入后的写法和数字显示', () => {
    expect(substitute('s / t', { s: 60, t: 10 }, fmtNum)).toBe('60 ÷ 10')
    expect(substitute('a * x', { a: -2, x: 3 }, fmtNum)).toBe('(-2) × 3')
    expect(fmtNum(2 / 3)).toBe('0.667')
    expect(fmtNum(3e8)).toBe('3.00×10^8')
  })
})

describe('解题模型的校验', () => {
  it('合法模型：保留参数、按顺序算出每一步', () => {
    const m = normalizeModel(demoModel({ lesson: SAMPLE_BOOKS[0].lessons[1].graph, material: '', problem: '' }))
    expect(m.params.map((p) => p.key)).toEqual(['s', 't'])
    const env = runModel(m, { s: 100, t: 20 })
    expect(env.v).toBe(5)
    expect(env.vk).toBe(18)
    expect(m.plots[0]).toEqual(expect.objectContaining({ x: 't', y: 'v' }))
  })
  it('公式引用未定义的量、或算不出数时整份作废', () => {
    const base = { params: [{ key: 'a', label: 'a', value: 1, min: 0, max: 2 }] }
    expect(() => normalizeModel({ ...base, steps: [{ key: 'b', expr: 'a + zz' }] })).toThrow(/没有定义|还没定义/)
    expect(() => normalizeModel({ ...base, steps: [{ key: 'b', expr: 'a / 0 * 0' }] })).toThrow(/算不出/)
    expect(() => normalizeModel({ ...base, steps: [{ key: 'b', expr: 'eval(a)' }] })).toThrow(/写错了/)
    expect(() => normalizeModel({ params: [], steps: [] })).toThrow(/已知量/)
  })
  it('参数范围不合理时自动修正；重复的变量名丢掉', () => {
    const m = normalizeModel({
      params: [{ key: 'v', value: 5, min: 9, max: 1 }, { key: 'v', value: 3 }, { key: 'pi', value: 1 }],
      steps: [{ key: 's', expr: 'v * 2' }], plots: [{ x: 'nope', y: 's' }], checks: [{ expr: 's', op: '!=', value: 1 }],
    })
    expect(m.params).toHaveLength(1)
    expect(m.params[0]).toEqual(expect.objectContaining({ min: 0, max: 10, value: 5 }))
    expect(m.plots).toEqual([{ x: 'v', y: 's', note: '' }])
    expect(m.checks).toEqual([])
  })
  it('演示模式的每个模板都能通过校验', () => {
    for (const l of SAMPLE_BOOKS.flatMap((b) => b.lessons)) {
      expect(() => normalizeModel(demoModel({ lesson: l.graph, material: '', problem: '' })), l.title).not.toThrow()
    }
  })
})

describe('知识大纲的校验', () => {
  const g = SAMPLE_BOOKS[0].lessons[2].graph
  it('页码只认课本里有的，关系编号只认知识图里有的，最多三层', () => {
    const o = normalizeOutline({
      nodes: [{ title: '声音的产生', page: 10, edges: ['e1', 'E1', 'E99'], children: [{ title: 'a', children: [{ title: 'b', children: [{ title: 'c' }] }] }] }, { title: '' }],
    }, g, new Set([10, 11]))
    expect(o.nodes).toHaveLength(1)
    expect(o.nodes[0].page).toBe(10)
    expect(o.nodes[0].edges).toEqual(['E1'])
    expect(o.nodes[0].children[0].children[0].children).toEqual([])
    expect(normalizeOutline({ nodes: [{ title: 'x', page: 99 }] }, g, new Set([10])).nodes[0].page).toBeNull()
    expect(() => normalizeOutline({ nodes: [] }, g, new Set())).toThrow()
  })
})

describe('阿博的工具：引擎', () => {
  const st = {
    books: createDocStore<never>(dir, 'books'), lessons: createDocStore<never>(dir, 'lessons'),
    studies: createDocStore<never>(dir, 'studies'), profiles: createDocStore<never>(dir, 'learners'),
    memories: createDocStore<never>(dir, 'memories'), outlines: createDocStore<never>(dir, 'outlines'), models: createDocStore<never>(dir, 'models'),
  }
  let now = Date.UTC(2026, 11, 6, 8)
  const engine = createBuddyEngine(st as never, () => ({ roles: createDemoBuddyRoles(0), demo: true }), () => now++)

  it('整理大纲、建解题模型，都存下来并记进情景记忆', async () => {
    const lid = (await engine.books(U))[0].lessons[1].id
    const o = await engine.makeOutline(U, lid, '')
    expect(o.nodes.length).toBeGreaterThan(0)
    expect(o.nodes[0].children.every((c) => c.page !== null)).toBe(true)
    const m = await engine.makeModel(U, lid, '汽车 2 小时开了 120 千米，速度多少')
    expect(m.target).toBe('v')
    expect(m.problem).toMatch(/汽车/)
    const t = await engine.aboTools(U, lid)
    expect(t.outlines[0].id).toBe(o.id)
    expect(t.models[0].id).toBe(m.id)
    expect('userId' in t.models[0]).toBe(false)
    const kinds = (await engine.memory(U)).timeline.map((e) => e.kind)
    expect(kinds).toEqual(expect.arrayContaining(['outlined', 'modeled']))
  })

  it('每课最多留 6 份；可以删掉；别人删不了', async () => {
    const lid = (await engine.books(U))[0].lessons[0].id
    for (let i = 0; i < 8; i++) await engine.makeModel(U, lid, '')
    const t = await engine.aboTools(U, lid)
    expect(t.models).toHaveLength(6)
    await expect(engine.removeTool('99999999-2222-4333-8444-555555555555', 'model', t.models[0].id)).rejects.toThrow(/找不到/)
    await engine.removeTool(U, 'model', t.models[0].id)
    expect((await engine.aboTools(U, lid)).models).toHaveLength(5)
  })

  it('删掉课本时一起删掉', async () => {
    const b = (await engine.books(U))[0]
    await engine.deleteBook(U, b.id)
    expect(await st.models.list((x: { lessonId: string }) => b.lessons.some((l) => l.id === x.lessonId))).toHaveLength(0)
  })
})
