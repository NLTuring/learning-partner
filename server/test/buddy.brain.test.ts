import { describe, expect, it } from 'vitest'
import type { LessonGraph } from '../../shared/buddy'
import { answer, emptyBrain, FORGET_AT, pickQuiz, recall, review, seedMisconceptions, sleep, teach, view } from '../src/buddy/brain'
import { emptyLearner, observe, startLevel, weakPoints } from '../src/buddy/learner'

const DAY = 86400000
const src = { page: 12, chunk: 'C1' }
const g: LessonGraph = {
  title: '串联电路的电流', subject: 'physics', grade: 8, summary: '',
  nodes: [
    { id: 'N1', kind: 'concept', label: '串联电路', text: '用电器首尾依次相连', level: 'core', source: src },
    { id: 'N2', kind: 'rule', label: '电流', text: '电荷定向移动', level: 'core', source: src },
  ],
  edges: [
    { id: 'E1', from: 'N1', to: 'N2', rel: 'property', text: '串联电路中电流处处相等', level: 'core', source: src },
    { id: 'E2', from: 'N2', to: 'N1', rel: 'causes', text: '电流经过灯泡不会被消耗', level: 'core', source: src },
    { id: 'E3', from: 'N1', to: 'N2', rel: 'property', text: '串联电路只有一条电流路径', level: 'minor', source: src },
  ],
  misconceptions: [{ id: 'M1', edge: 'E2', wrong: '电流经过灯泡会被用掉一部分', why: '把电流和能量混为一谈' }],
  quiz: [
    { id: 'Q1', type: 'choice', q: '两灯串联，L1 前后的电流相比？', options: ['前面大', '一样大', '后面大'], answer: '一样大',
      needs: ['E1', 'E2'], traps: { M1: '前面大' }, explain: '' },
    { id: 'Q2', type: 'judge', q: '串联电路只有一条路径', options: ['对', '错'], answer: '对', needs: ['E3'], traps: {}, explain: '' },
  ],
}
const ev = (n: number, text = '讲解') => ({ turn: n, text })

describe('小问的大脑', () => {
  it('预装错误概念，按错误概念答题', () => {
    const b = seedMisconceptions(emptyBrain(0), g, 0)
    expect(b.beliefs.E2.state).toBe('wrong')
    const r = answer(b, g.quiz[0], g.misconceptions, 0)
    expect(r.outcome).toBe('misconception')
    expect(r.answer).toBe('前面大')
    expect(r.wrongBy).toBe('M1')
  })

  it('讲对后错误概念被替换，题目答对', () => {
    let b = seedMisconceptions(emptyBrain(0), g, 0)
    const t = teach(b, [{ edge: 'E1', state: 'right' }, { edge: 'E2', state: 'right' }], ev(2), 0)
    b = t.brain
    expect(t.changed).toContainEqual({ edge: 'E2', from: 'wrong', to: 'right' })
    const r = answer(b, g.quiz[0], g.misconceptions, 0)
    expect(r.correct).toBe(true)
    expect(r.basedOn.map((x) => x.evidence?.turn)).toEqual([2, 2])
  })

  it('没讲到的关系：不会', () => {
    const b = teach(emptyBrain(0), [{ edge: 'E1', state: 'right' }], ev(1), 0).brain
    const r = answer(b, g.quiz[0], g.misconceptions, 0)
    expect(r.outcome).toBe('dont_know')
    expect(r.missing).toEqual(['E2'])
  })

  it('含糊的讲解只留下模糊印象，不覆盖已有认识', () => {
    let b = teach(emptyBrain(0), [{ edge: 'E3', state: 'vague' }], ev(1), 0).brain
    expect(answer(b, g.quiz[1], [], 0).outcome).toBe('unsure')
    b = teach(b, [{ edge: 'E3', state: 'right' }], ev(2), 0).brain
    b = teach(b, [{ edge: 'E3', state: 'vague' }], ev(3), 0).brain
    expect(b.beliefs.E3.state).toBe('right')
  })

  it('学生讲错会把小问带偏', () => {
    let b = teach(emptyBrain(0), [{ edge: 'E1', state: 'right' }], ev(1), 0).brain
    b = teach(b, [{ edge: 'E1', state: 'wrong', wrongText: '离电源近的地方电流大' }], ev(2), 0).brain
    expect(b.beliefs.E1.state).toBe('wrong')
    expect(view(b, g, 0).find((v) => v.edge === 'E1')?.label).toBe('离电源近的地方电流大')
  })

  it('会遗忘：几天不复习就想不起来', () => {
    const b = teach(emptyBrain(0), [{ edge: 'E3', state: 'right' }], ev(1), 0).brain
    expect(recall(b.beliefs.E3, 0)).toBe(1)
    expect(recall(b.beliefs.E3, 3 * DAY)).toBeLessThan(FORGET_AT)
    expect(answer(b, g.quiz[1], [], 3 * DAY).outcome).toBe('dont_know')
  })

  it('间隔复习让记忆更牢', () => {
    const b = teach(emptyBrain(0), [{ edge: 'E3', state: 'right' }], ev(1), 0).brain.beliefs.E3
    const soon = review(b, 0.1 * DAY)
    const later = review(b, 1 * DAY)
    expect(later.stability).toBeGreaterThan(soon.stability)
    expect(soon.stability).toBeGreaterThan(b.stability)
  })

  it('忘了之后再讲一遍：算重新学会，并且又能想起来', () => {
    const b = teach(emptyBrain(0), [{ edge: 'E3', state: 'right' }], ev(1), 0).brain
    const again = teach(b, [{ edge: 'E3', state: 'right' }], ev(2), 4 * DAY)
    expect(again.changed).toEqual([{ edge: 'E3', from: null, to: 'right' }])
    expect(recall(again.brain.beliefs.E3, 4 * DAY)).toBe(1)
    // 还记得时重讲只是复习，不算新学会
    const fresh = teach(b, [{ edge: 'E3', state: 'right' }], ev(2), 0.2 * DAY)
    expect(fresh.changed).toEqual([])
  })

  it('睡一觉：当天学过且记得的被巩固', () => {
    const now = 0
    const b = teach(emptyBrain(now), [{ edge: 'E1', state: 'right' }], ev(1), now).brain
    const s = sleep(b, now)
    expect(s.consolidated).toEqual(['E1'])
    expect(s.brain.beliefs.E1.stability).toBeGreaterThan(b.beliefs.E1.stability)
    expect(recall(s.brain.beliefs.E1, now)).toBeGreaterThan(FORGET_AT)
    expect(s.brain.sleeps).toBe(1)
  })

  it('预装的错误概念不会因为睡觉被巩固', () => {
    const b = seedMisconceptions(emptyBrain(0), g, 0)
    expect(sleep(b, 0).consolidated).toEqual([])
  })

  it('小测优先考学过的', () => {
    const b = teach(emptyBrain(0), [{ edge: 'E3', state: 'right' }], ev(1), 0).brain
    expect(pickQuiz(b, g, 1)[0].id).toBe('Q2')
  })
})

describe('阿博心里的你', () => {
  it('讲对提高掌握，讲错降低', () => {
    let m = emptyLearner(0)
    m = observe(m, 'E1', { kind: 'taught_right' }, 0)
    const up = m.mastery.E1.p
    m = observe(m, 'E2', { kind: 'taught_wrong', what: '电流会被用掉' }, 0)
    expect(up).toBeGreaterThan(0.3)
    expect(m.mastery.E2.p).toBeLessThan(0.3)
    expect(m.mastery.E2.lastStuck).toBe('电流会被用掉')
  })

  it('越不会、问得越多，提示越直接', () => {
    let m = emptyLearner(0)
    for (let i = 0; i < 4; i++) m = observe(m, 'E1', { kind: 'taught_right' }, 0)
    expect(startLevel(m, ['E1'], 0, 0)).toBe(1)
    expect(startLevel(m, ['E1'], 2, 0)).toBe(3)
    expect(startLevel(emptyLearner(0), ['E2'], 5, 0)).toBe(4)
  })

  it('薄弱点按掌握程度排序', () => {
    let m = emptyLearner(0)
    m = observe(m, 'E1', { kind: 'taught_right' }, 0)
    m = observe(m, 'E2', { kind: 'taught_wrong', what: 'x' }, 0)
    const w = weakPoints(m, g, 0)
    expect(w[0].edge).toBe('E2')
  })
})
