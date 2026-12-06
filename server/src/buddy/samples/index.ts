import { biology7 } from './biology7'
import { buildSample, type SampleBook } from './build'
import { chemistry9 } from './chemistry9'
import { chinese7 } from './chinese7'
import { english7 } from './english7'
import { math7 } from './math7'
import { physics8 } from './physics8'

/** 书架上默认放的示例教材，按这个顺序从上往下排。 */
export const SAMPLE_BOOKS: SampleBook[] = [physics8, math7, chemistry9, biology7, chinese7, english7].map(buildSample)
