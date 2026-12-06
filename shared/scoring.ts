import { DIMENSIONS, type DimKey, type DimScore, type Level, type Verdict } from './types'

export const LEVEL_POINTS: Record<Level, number> = { 1: 25, 2: 50, 3: 75, 4: 100 }

/** 加权平均；"应对追问"为 null 时，它的权重按比例分给其他维度。返回未取整的分数。 */
export function rawTotal(dims: Record<DimKey, DimScore>): number {
  let sum = 0
  let weights = 0
  for (const d of DIMENSIONS) {
    const level = dims[d.key]?.level
    if (level == null) continue
    sum += LEVEL_POINTS[level] * d.weight
    weights += d.weight
  }
  return weights === 0 ? 0 : sum / weights
}

export function verdictFor(total: number, vetoed: boolean): Verdict {
  let v: Verdict = total >= 85 ? 'clear' : total >= 70 ? 'mostly' : total >= 50 ? 'partial' : 'unclear'
  if (vetoed && (v === 'clear' || v === 'mostly')) v = 'partial'
  return v
}

export interface Scored { total: number; measured: number; verdict: Verdict }

export function score(dims: Record<DimKey, DimScore>, vetoed: boolean): Scored {
  const raw = rawTotal(dims)
  const total = Math.round(raw)
  return { total, measured: Math.round((raw / 20) * 10) / 10, verdict: verdictFor(total, vetoed) }
}

/** 讲前自评与实测之差的说法。gap = 自评 - 实测。 */
export function illusionLabel(gap: number): { label: string; emoji: string } {
  if (gap >= 1.5) return { label: '错觉不小', emoji: '🙈' }
  if (gap >= 0.5) return { label: '有点高估', emoji: '😅' }
  if (gap > -0.5) return { label: '判断很准', emoji: '🎯' }
  return { label: '太谦虚啦', emoji: '🥹' }
}
