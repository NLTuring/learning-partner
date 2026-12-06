import type { Verdict } from '@shared/types'

/** 四档总评对应的颜色，书架、首页、报告共用。 */
export const VERDICT_COLOR: Record<Verdict | 'none', string> = {
  clear: 'var(--green)', mostly: 'var(--blue)', partial: 'var(--amber)', unclear: 'var(--red)', none: 'var(--ink-3)',
}
export const VERDICT_SOFT: Record<Verdict | 'none', string> = {
  clear: 'var(--green-soft)', mostly: 'var(--blue-soft)', partial: 'var(--amber-soft)', unclear: 'var(--red-soft)', none: 'var(--paper-2)',
}
