import type { BookChunk, PageText } from '../../../shared/buddy'

/** 一页内容按段落切块，长段落再按句子切成约 300 字。块编号全书唯一：C1、C2……，并记住页码。 */
export function chunkPages(pages: PageText[]): BookChunk[] {
  const out: BookChunk[] = []
  for (const p of pages) {
    for (const para of p.text.split(/\r?\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
      const parts: string[] = []
      if (para.length <= 400) parts.push(para)
      else {
        let buf = ''
        for (const s of para.split(/(?<=[。！？!?；;.])\s*/)) {
          if (buf && buf.length + s.length > 300) {
            parts.push(buf)
            buf = ''
          }
          buf += s
        }
        if (buf) parts.push(buf)
      }
      for (const t of parts) out.push({ id: `C${out.length + 1}`, page: p.page, text: t })
    }
  }
  return out
}

/** 常见的章节标题：第一课、第3节、一、Unit 2、Lesson 5、1.2 …… */
const HEADING = /^(第\s*[一二三四五六七八九十百零\d]+\s*[课节章单元讲]|[一二三四五六七八九十]+\s*[、.．]|(unit|lesson|chapter|module)\s*\d+|\d+(\.\d+)+\s+\S)/i

/**
 * 不用模型时的分课：遇到章节标题就开新课；一课太长（超过 maxChars）也切开。
 * 返回每课的标题和块编号。
 */
export function splitLessons(chunks: BookChunk[], maxChars = 3000): { title: string; chunkIds: string[] }[] {
  const lessons: { title: string; chunkIds: string[]; size: number }[] = []
  for (const c of chunks) {
    const isHead = c.text.length <= 40 && HEADING.test(c.text)
    const cur = lessons[lessons.length - 1]
    if (!cur || isHead || cur.size + c.text.length > maxChars) {
      lessons.push({ title: isHead ? c.text : cur ? `${cur.title.replace(/（续\d*）$/, '')}（续）` : firstLine(c.text), chunkIds: [c.id], size: c.text.length })
    } else {
      cur.chunkIds.push(c.id)
      cur.size += c.text.length
    }
  }
  return lessons.map(({ title, chunkIds }) => ({ title: title.slice(0, 40), chunkIds }))
}

const firstLine = (t: string) => t.split(/[。！？!?.]/)[0].slice(0, 20) || '第一课'

export const formatBookChunks = (cs: BookChunk[]) =>
  cs.length ? cs.map((c) => `[${c.id}${c.page ? ` 第${c.page}页` : ''}] ${c.text}`).join('\n') : '（无）'

function bigrams(s: string): Set<string> {
  const t = s.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
  const set = new Set<string>()
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2))
  return set
}

/** 两段文字的字符二元组重合度（0~1，以较短的一方为分母）。中英文都适用。 */
export function overlap(a: string, b: string): number {
  const A = bigrams(a), B = bigrams(b)
  if (!A.size || !B.size) return 0
  let n = 0
  for (const x of A) if (B.has(x)) n++
  return n / Math.min(A.size, B.size)
}

/** 按和查询的相关度挑块，总长不超过 budget，再按原顺序排回去。 */
export function pickChunks(chunks: BookChunk[], query: string, budget = 3000): BookChunk[] {
  const total = chunks.reduce((a, c) => a + c.text.length, 0)
  if (total <= budget) return chunks
  const scored = chunks.map((c) => ({ c, s: overlap(query, c.text) })).sort((a, b) => b.s - a.s)
  const out: BookChunk[] = []
  let used = 0
  for (const { c } of scored) {
    if (used + c.text.length > budget) continue
    out.push(c)
    used += c.text.length
  }
  const order = new Map(chunks.map((c, i) => [c.id, i]))
  return out.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
}
