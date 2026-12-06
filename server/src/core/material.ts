export interface Chunk { n: number; text: string }

/** 按段落切块；过长的段落再按句子切成约 300 字一块。编号从 1 开始，报告里用"资料第 n 段"引用。 */
export function chunkMaterial(text: string): Chunk[] {
  const parts: string[] = []
  for (const para of text.split(/\r?\n+/).map((p) => p.trim()).filter(Boolean)) {
    if (para.length <= 400) {
      parts.push(para)
      continue
    }
    let buf = ''
    for (const s of para.split(/(?<=[。！？!?；;])/)) {
      if (buf && buf.length + s.length > 300) {
        parts.push(buf)
        buf = ''
      }
      buf += s
    }
    if (buf) parts.push(buf)
  }
  return parts.map((t, i) => ({ n: i + 1, text: t }))
}

function bigrams(s: string): Set<string> {
  const t = s.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
  const set = new Set<string>()
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2))
  return set
}

/** 资料不长就全给；太长时按和查询的字符二元组重合度挑块，再按原顺序排回去。 */
export function selectChunks(chunks: Chunk[], query: string, budget = 3500): Chunk[] {
  const total = chunks.reduce((a, c) => a + c.text.length, 0)
  if (total <= budget) return chunks
  const q = bigrams(query)
  const scored = chunks.map((c) => {
    let s = 0
    for (const b of bigrams(c.text)) if (q.has(b)) s++
    return { c, s }
  })
  scored.sort((a, b) => b.s - a.s)
  const out: Chunk[] = []
  let used = 0
  for (const { c } of scored) {
    if (used + c.text.length > budget) continue
    out.push(c)
    used += c.text.length
  }
  return out.sort((a, b) => a.n - b.n)
}

export const formatChunks = (cs: Chunk[]) => (cs.length ? cs.map((c) => `[第${c.n}段] ${c.text}`).join('\n') : '（无）')
