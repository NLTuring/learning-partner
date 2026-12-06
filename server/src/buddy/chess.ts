import {
  BASE, BONUS, cellOwner, HOME, isQuestionCell, RING, ringCell, SEATS, TAKEOFF,
  type ChessQuestion, type ChessStep, type ChessView, type Seat, type SeatStat,
} from '../../../shared/chess'
import type { QuizItem } from '../../../shared/buddy'

/**
 * 三人知识飞行棋的规则。纯函数，不碰存储和大模型，方便测试。
 * - 掷到 5 或 6 才能起飞，飞到自己的起点格。
 * - 走到终点要正好，多出来的点数往回退。
 * - 停在自己颜色的格子上，往前跳到下一个同色格（只跳一次）。
 * - 停在题目格上要答题：答对再往前飞 2 格，答错退回这一步出发的地方。
 *   答题之前不撞子，答对飞完再看落点有没有别人。
 * - 落点有别人的飞机，把它撞回基地。
 */
export interface ChessGame {
  id: string; userId: string; lessonId: string; createdAt: number
  planes: Record<Seat, number>; turn: Seat; winner: Seat | null
  /** 我停在题目格上，等我作答。from 是这一步出发的位置，答错退回那里。 */
  pending: { item: string; from: number } | null
  deck: string[]; deckPos: number
  /** 掷骰子和阿博失手用的随机数状态，存在对局里，同一局可以复现。 */
  rng: number
  stats: Record<Seat, SeatStat>
}

export interface Answer { choice: string; correct: boolean; because: string }
export interface ChessCtx {
  item(id: string): QuizItem
  /** 小问和阿博怎么答这道题。 */
  answer(seat: Exclude<Seat, 'user'>, item: QuizItem, g: ChessGame): Answer
}

export const nextSeat = (s: Seat): Seat => SEATS[(SEATS.indexOf(s) + 1) % SEATS.length]

/** xorshift32：0 ≤ x < 1。 */
export function random(g: ChessGame): number {
  let x = g.rng || 0x9e3779b9
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  g.rng = x >>> 0
  return g.rng / 4294967296
}
export const rollDice = (g: ChessGame) => 1 + Math.floor(random(g) * 6)

export function newGame(id: string, userId: string, lessonId: string, items: QuizItem[], seed: number, now: number): ChessGame {
  const g: ChessGame = {
    id, userId, lessonId, createdAt: now, planes: { user: BASE, xiaowen: BASE, abo: BASE }, turn: 'user', winner: null,
    pending: null, deck: [], deckPos: 0, rng: seed >>> 0 || 1, stats: { user: { asked: 0, right: 0 }, xiaowen: { asked: 0, right: 0 }, abo: { asked: 0, right: 0 } },
  }
  const ids = items.filter((q) => q.type !== 'short').map((q) => q.id)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random(g) * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  g.deck = ids
  return g
}

/** 往前走 n 格的每一步。到终点后多出的点数往回退。 */
export function advance(pos: number, n: number): number[] {
  const path: number[] = []
  let p = pos
  let dir = 1
  for (let k = 0; k < n; k++) {
    if (p >= HOME) dir = -1
    p += dir
    path.push(p)
  }
  return path
}

const onRing = (p: number) => p >= 0 && p < RING

function hitCheck(g: ChessGame, seat: Seat, steps: ChessStep[]) {
  const p = g.planes[seat]
  if (!onRing(p)) return
  const cell = ringCell(seat, p)
  for (const other of SEATS) {
    if (other === seat || !onRing(g.planes[other])) continue
    if (ringCell(other, g.planes[other]) === cell) {
      g.planes[other] = BASE
      steps.push({ kind: 'hit', who: seat, victim: other })
    }
  }
}

const question = (q: QuizItem): ChessQuestion => ({ id: q.id, q: q.q, type: q.type === 'judge' ? 'judge' : 'choice', options: q.type === 'judge' ? ['对', '错'] : q.options })

function draw(g: ChessGame): string {
  const id = g.deck[g.deckPos % g.deck.length]
  g.deckPos++
  return id
}

/** 落地之后：跳同色格、答题或撞子。返回 true 表示停下来等我答题。 */
function land(g: ChessGame, seat: Seat, from: number, steps: ChessStep[], ctx: ChessCtx): boolean {
  let p = g.planes[seat]
  if (!onRing(p)) return false
  const cell = ringCell(seat, p)
  if (isQuestionCell(cell) && g.deck.length) {
    const item = ctx.item(draw(g))
    steps.push({ kind: 'ask', who: seat, question: question(item) })
    g.stats[seat].asked++
    if (seat === 'user') {
      g.pending = { item: item.id, from }
      return true
    }
    settle(g, seat, from, ctx.answer(seat, item, g), item, steps)
    return false
  }
  if (p !== 0 && cellOwner(cell) === seat) {
    for (let q = p + 1; q <= p + 6 && q < RING; q++) {
      if (cellOwner(ringCell(seat, q)) === seat) {
        steps.push({ kind: 'jump', who: seat, from: p, to: q })
        g.planes[seat] = p = q
        break
      }
    }
  }
  hitCheck(g, seat, steps)
  return false
}

/** 答完题：答对往前飞，答错退回。 */
function settle(g: ChessGame, seat: Seat, from: number, a: Answer, item: QuizItem, steps: ChessStep[]) {
  steps.push({ kind: 'answer', who: seat, choice: a.choice, correct: a.correct, right: item.answer, because: a.because })
  if (a.correct) {
    g.stats[seat].right++
    const path = advance(g.planes[seat], BONUS)
    g.planes[seat] = path[path.length - 1]
    steps.push({ kind: 'bonus', who: seat, path })
    if (g.planes[seat] === HOME) return finish(g, seat, steps)
    hitCheck(g, seat, steps)
  } else {
    g.planes[seat] = from
    steps.push({ kind: 'back', who: seat, to: from })
  }
}

function finish(g: ChessGame, seat: Seat, steps: ChessStep[]) {
  g.winner = seat
  steps.push({ kind: 'finish', who: seat })
}

/** 某人这一回合，骰子点数由调用方给，方便测试。返回 true 表示停下来等我答题。 */
export function playTurn(g: ChessGame, seat: Seat, v: number, steps: ChessStep[], ctx: ChessCtx): boolean {
  steps.push({ kind: 'turn', who: seat }, { kind: 'roll', who: seat, value: v })
  const pos = g.planes[seat]
  if (pos === BASE) {
    if (!TAKEOFF.includes(v)) {
      steps.push({ kind: 'stay', who: seat })
      return false
    }
    g.planes[seat] = 0
    steps.push({ kind: 'takeoff', who: seat })
    hitCheck(g, seat, steps)
    return false
  }
  const path = advance(pos, v)
  g.planes[seat] = path[path.length - 1]
  steps.push({ kind: 'move', who: seat, path })
  if (g.planes[seat] === HOME) {
    finish(g, seat, steps)
    return false
  }
  return land(g, seat, pos, steps, ctx)
}

/** 小问、阿博接着走，直到又轮到我或者有人到达。 */
export function runBots(g: ChessGame, steps: ChessStep[], ctx: ChessCtx) {
  while (!g.winner && g.turn !== 'user') {
    playTurn(g, g.turn, rollDice(g), steps, ctx)
    if (!g.winner) g.turn = nextSeat(g.turn)
  }
}

/** 我掷骰子。 */
export function userRoll(g: ChessGame, ctx: ChessCtx, v = rollDice(g)): ChessStep[] {
  const steps: ChessStep[] = []
  if (playTurn(g, 'user', v, steps, ctx)) return steps
  if (!g.winner) {
    g.turn = nextSeat('user')
    runBots(g, steps, ctx)
  }
  return steps
}

/** 我答题。选项和标准答案一字不差才算对。 */
export function userAnswer(g: ChessGame, choice: string, ctx: ChessCtx): { steps: ChessStep[]; item: QuizItem; correct: boolean } {
  const p = g.pending!
  const item = ctx.item(p.item)
  const correct = choice === item.answer
  const steps: ChessStep[] = []
  g.pending = null
  settle(g, 'user', p.from, { choice, correct, because: correct ? '答对了，再往前飞 2 格' : `正确答案是「${item.answer}」，退回原位` }, item, steps)
  if (!g.winner) {
    g.turn = nextSeat('user')
    runBots(g, steps, ctx)
  }
  return { steps, item, correct }
}

export function chessView(g: ChessGame, item: (id: string) => QuizItem): ChessView {
  return {
    id: g.id, planes: { ...g.planes }, turn: g.turn, winner: g.winner,
    pending: g.pending ? question(item(g.pending.item)) : null, stats: structuredClone(g.stats),
  }
}
