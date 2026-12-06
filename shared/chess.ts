/**
 * 三人知识飞行棋：我、小问、阿博各一架飞机。
 * 棋盘是一圈 24 格加每人 4 格终点跑道，最后飞到中心算到达。
 * 规则和坐标都放在这里，服务端判定和 3D 棋盘摆位用同一套。
 */

export type Seat = 'user' | 'xiaowen' | 'abo'
export const SEATS: Seat[] = ['user', 'xiaowen', 'abo']
export const SEAT_LABEL: Record<Seat, string> = { user: '我', xiaowen: '小问', abo: '阿博' }

export const RING = 24
export const LANE = 4
/** 位置：-1 在基地；0~23 在外圈（相对自己起点走了几格）；24~27 在终点跑道；28 到达。 */
export const HOME = RING + LANE
export const BASE = -1
/** 每人的起点在外圈的格号，三人相隔 8 格。 */
export const START: Record<Seat, number> = { user: 0, xiaowen: 8, abo: 16 }
/** 起飞要掷到的点数。 */
export const TAKEOFF = [5, 6]
/** 答对前进的格数。 */
export const BONUS = 2

/** 外圈奇数格是题目格，一圈 12 个，大约每走两步就要答一题。 */
export const isQuestionCell = (i: number) => i % 2 === 1
/** 偶数格按 我、小问、阿博 轮流上色，三人的起点格（0、8、16）正好是自己的颜色。 */
export const cellOwner = (i: number): Seat | null => (isQuestionCell(i) ? null : SEATS[(i / 2) % 3])
/** 相对位置换成外圈格号。 */
export const ringCell = (seat: Seat, pos: number) => (START[seat] + pos) % RING

// ---------- 网页和服务端之间传的数据 ----------
export interface ChessQuestion { id: string; q: string; type: 'choice' | 'judge'; options: string[] }
export interface SeatStat { asked: number; right: number }
export interface ChessView {
  id: string; planes: Record<Seat, number>; turn: Seat; winner: Seat | null
  /** 轮到我答的题。只有题目和选项，答案留在服务端。 */
  pending: ChessQuestion | null
  stats: Record<Seat, SeatStat>
}
export type ChessStep =
  | { kind: 'turn'; who: Seat }
  | { kind: 'roll'; who: Seat; value: number }
  | { kind: 'stay'; who: Seat }
  | { kind: 'takeoff'; who: Seat }
  | { kind: 'move'; who: Seat; path: number[] }
  | { kind: 'jump'; who: Seat; from: number; to: number }
  | { kind: 'hit'; who: Seat; victim: Seat }
  | { kind: 'ask'; who: Seat; question: ChessQuestion }
  | { kind: 'answer'; who: Seat; choice: string; correct: boolean; right: string; because: string }
  | { kind: 'bonus'; who: Seat; path: number[] }
  | { kind: 'back'; who: Seat; to: number }
  | { kind: 'finish'; who: Seat }
export interface ChessReply { game: ChessView; steps: ChessStep[] }

// ---------- 棋盘坐标（单位：棋盘半径 = 1） ----------
export const RING_R = 0.74
const LANE_R = [0.58, 0.45, 0.32, 0.19]
const BASE_R = 0.91
/** 外圈第 i 格的角度。x = cos，z = sin；我在正前方（朝向镜头），小问在左后，阿博在右后。 */
export const cellAngle = (i: number) => ((90 + (360 / RING) * i) * Math.PI) / 180
const startAngle = (seat: Seat) => cellAngle(START[seat])

/** 某架飞机在棋盘上的位置（归一化坐标）。 */
export function planeXZ(seat: Seat, pos: number): { x: number; z: number } {
  if (pos === BASE) {
    const a = startAngle(seat) - 0.2
    return { x: Math.cos(a) * BASE_R, z: Math.sin(a) * BASE_R }
  }
  if (pos >= HOME) {
    const a = startAngle(seat)
    return { x: Math.cos(a) * 0.07, z: Math.sin(a) * 0.07 }
  }
  if (pos >= RING) {
    const a = startAngle(seat) - (Math.PI * 2) / RING / 2
    const r = LANE_R[pos - RING]
    return { x: Math.cos(a) * r, z: Math.sin(a) * r }
  }
  const a = cellAngle(ringCell(seat, pos))
  return { x: Math.cos(a) * RING_R, z: Math.sin(a) * RING_R }
}
/** 终点跑道的几格，用来画棋盘。 */
export const laneXZ = (seat: Seat) => LANE_R.map((r) => {
  const a = startAngle(seat) - (Math.PI * 2) / RING / 2
  return { x: Math.cos(a) * r, z: Math.sin(a) * r }
})
export const baseXZ = (seat: Seat) => planeXZ(seat, BASE)
