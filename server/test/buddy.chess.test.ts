import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { QuizItem } from '../../shared/buddy'
import { BASE, cellOwner, HOME, isQuestionCell, planeXZ, ringCell, START, type ChessStep } from '../../shared/chess'
import { advance, newGame, playTurn, userAnswer, userRoll, type ChessCtx } from '../src/buddy/chess'
import { createDemoBuddyRoles } from '../src/buddy/demoRoles'
import { createBuddyEngine } from '../src/buddy/engine'
import { createDocStore } from '../src/buddy/store'

const Q: QuizItem[] = [
  { id: 'Q1', type: 'judge', q: '串联电路电流处处相等', options: ['对', '错'], answer: '对', needs: ['E1'], traps: {}, explain: '' },
  { id: 'Q2', type: 'choice', q: '两灯串联谁更亮', options: ['一样', '前面'], answer: '一样', needs: ['E1'], traps: {}, explain: '' },
]
const ctx = (right = true): ChessCtx => ({
  item: (id) => Q.find((q) => q.id === id)!,
  answer: (_s, item) => ({ choice: right ? item.answer : 'x', correct: right, because: '' }),
})
const kinds = (s: ChessStep[]) => s.map((x) => x.kind)
const game = () => newGame('g', 'u', 'l', Q, 1, 0)

describe('棋盘', () => {
  it('题目格和颜色格交替，起点格是自己的颜色', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(isQuestionCell)).toEqual([false, true, false, true, false, true, false])
    expect(cellOwner(START.user)).toBe('user')
    expect(cellOwner(START.xiaowen)).toBe('xiaowen')
    expect(cellOwner(START.abo)).toBe('abo')
    expect(ringCell('abo', 10)).toBe(2)
  })
  it('坐标都在棋盘内', () => {
    for (const seat of ['user', 'xiaowen', 'abo'] as const) {
      for (const p of [BASE, 0, 5, 23, 24, 27, HOME]) {
        const { x, z } = planeXZ(seat, p)
        expect(Math.hypot(x, z)).toBeLessThan(1)
      }
    }
  })
})

describe('规则', () => {
  it('掷到 5 或 6 才能起飞', () => {
    const g = game()
    const s: ChessStep[] = []
    playTurn(g, 'user', 3, s, ctx())
    expect(g.planes.user).toBe(BASE)
    expect(kinds(s)).toContain('stay')
    playTurn(g, 'user', 6, s, ctx())
    expect(g.planes.user).toBe(0)
  })

  it('到终点要正好，多的往回退', () => {
    expect(advance(26, 4)).toEqual([27, 28, 27, 26])
    expect(advance(25, 3)).toEqual([26, 27, 28])
  })

  it('停在自己颜色的格子上往前跳', () => {
    const g = game()
    g.planes.user = 0
    const s: ChessStep[] = []
    playTurn(g, 'user', 6, s, ctx())
    // 第 6 格是"我"的颜色，跳到下一个同色格（第 12 格）
    expect(cellOwner(6)).toBe('user')
    expect(s.find((x) => x.kind === 'jump')).toMatchObject({ from: 6, to: 12 })
    expect(g.planes.user).toBe(12)
  })

  it('撞到别人的飞机，把它撞回基地', () => {
    const g = game()
    g.planes.user = 0
    g.planes.abo = 12 // 阿博的第 12 格 = 外圈第 4 格（阿博的颜色，我停上去不跳）
    const s: ChessStep[] = []
    playTurn(g, 'user', 4, s, ctx())
    expect(g.planes.abo).toBe(BASE)
    expect(s.find((x) => x.kind === 'hit')).toMatchObject({ victim: 'abo' })
  })

  it('我停在题目格：先停下等我答；答对多飞 2 格，答错退回', () => {
    const g = game()
    g.planes.user = 0
    const s = userRoll(g, ctx(), 1)
    expect(kinds(s).at(-1)).toBe('ask')
    expect(g.pending?.from).toBe(0)
    const item = Q.find((q) => q.id === g.pending!.item)!
    const r = userAnswer(g, item.answer, ctx())
    expect(r.correct).toBe(true)
    expect(r.steps.find((x) => x.kind === 'bonus')).toMatchObject({ path: [2, 3] })
    expect(g.planes.user).toBe(3)
    expect(g.stats.user).toEqual({ asked: 1, right: 1 })

    const g2 = game()
    g2.planes.user = 0
    userRoll(g2, ctx(), 1)
    userAnswer(g2, '错的答案', ctx())
    expect(g2.planes.user).toBe(0)
  })

  it('我走完轮到小问和阿博，再回到我', () => {
    const g = game()
    const s = userRoll(g, ctx(), 1)
    const turns = s.filter((x) => x.kind === 'turn').map((x) => (x as { who: string }).who)
    expect(turns).toEqual(['user', 'xiaowen', 'abo'])
    expect(g.turn).toBe('user')
  })

  it('正好飞到中心就赢', () => {
    const g = game()
    g.planes.user = 26
    const s = userRoll(g, ctx(), 2)
    expect(g.winner).toBe('user')
    expect(kinds(s)).toContain('finish')
    // 我赢了，后面的人不再走
    expect(s.filter((x) => x.kind === 'turn')).toHaveLength(1)
  })
})

describe('引擎：一盘棋', () => {
  const dir = mkdtempSync(join(tmpdir(), 'buddy-chess-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const U = '11111111-2222-4333-8444-555555555555'
  const st = {
    books: createDocStore<never>(dir, 'books'), lessons: createDocStore<never>(dir, 'lessons'),
    studies: createDocStore<never>(dir, 'studies'), profiles: createDocStore<never>(dir, 'learners'), games: createDocStore<never>(dir, 'games'),
  }
  const engine = createBuddyEngine(st as never, () => ({ roles: createDemoBuddyRoles(0), demo: true }), () => 1_000_000)
  const PAGES = [{ page: 45, text: '第三节 串联\n把用电器逐个顺次连接起来的电路叫做串联电路。\n串联电路中电流处处相等。\n电流经过灯泡不会被消耗。' }]

  it('开局、掷骰子，答案不会发给网页；小问只凭自己的大脑答题', async () => {
    await engine.importBook(U, { title: 'b', subject: 'physics', grade: 8, pages: PAGES })
    const lid = (await engine.books(U))[0].lessons[0].id
    await engine.prepare(U, lid)
    const start = await engine.chessStart(U, lid)
    expect(start.game.turn).toBe('user')
    let id = start.game.id
    let answered = 0
    let xwAnswers = 0
    for (let i = 0; i < 400 && !(await engine.chessGet(U, lid))!.game.winner; i++) {
      const cur = (await engine.chessGet(U, lid))!.game
      const r = cur.pending ? await engine.chessAnswer(U, id, cur.pending.options[0]) : await engine.chessRoll(U, id)
      if (cur.pending) answered++
      expect(JSON.stringify(r.game.pending ?? {})).not.toMatch(/answer|needs|traps/)
      for (const st of r.steps) {
        if (st.kind === 'answer' && st.who === 'xiaowen') {
          xwAnswers++
          // 小问什么都没学，只会答"不会"或者按错误想法答错
          expect(st.correct).toBe(false)
        }
      }
      id = r.game.id
    }
    const end = (await engine.chessGet(U, lid))!.game
    expect(end.winner).toBeTruthy()
    expect(answered).toBeGreaterThan(0)
    expect(xwAnswers).toBeGreaterThan(0)
  })

  it('轮不到我时不能掷，有题没答不能掷', async () => {
    const lid = (await engine.books(U))[0].lessons[0].id
    const g = (await engine.chessStart(U, lid)).game
    let r = await engine.chessRoll(U, g.id)
    while (!r.game.pending && !r.game.winner) r = await engine.chessRoll(U, g.id)
    if (r.game.pending) await expect(engine.chessRoll(U, g.id)).rejects.toThrow('先回答')
  })
})
