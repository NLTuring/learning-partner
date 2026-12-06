import type { PageText } from '@shared/buddy'
import { buddy } from './buddyApi'

/**
 * 教材导入：全部在浏览器里读文件，只把文字发给服务端。
 * - PDF：用 pdf.js 取每页文字；某一页几乎没有文字（扫描版）时，把这页渲染成图片走拍照识别。
 * - 图片：压缩到长边 1600 像素后交给视觉模型识别。
 * - 纯文本：直接用，按"第 N 页"或空行分页。
 */

export interface Progress { done: number; total: number; note: string }

const MIN_TEXT = 40

export async function readPdf(file: File, onProgress: (p: Progress) => void, opts: { ocrScanned: boolean }): Promise<PageText[]> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  const pages: PageText[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress({ done: i - 1, total: doc.numPages, note: `读取第 ${i} 页` })
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    let text = ''
    let lastY: number | null = null
    for (const it of content.items as { str: string; transform: number[]; hasEOL?: boolean }[]) {
      const y = it.transform[5]
      if (lastY !== null && Math.abs(y - lastY) > 4) text += '\n'
      text += it.str
      if (it.hasEOL) text += '\n'
      lastY = y
    }
    text = mergeLines(text)
    if (text.replace(/\s/g, '').length < MIN_TEXT && opts.ocrScanned) {
      onProgress({ done: i - 1, total: doc.numPages, note: `第 ${i} 页是图片，正在识别` })
      const vp = page.getViewport({ scale: 1.6 })
      const canvas = document.createElement('canvas')
      canvas.width = vp.width
      canvas.height = vp.height
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp }).promise
      const r = await buddy.ocr(canvas.toDataURL('image/jpeg', 0.85))
      pages.push({ page: r.page ?? i, text: r.text })
    } else pages.push({ page: i, text })
  }
  onProgress({ done: doc.numPages, total: doc.numPages, note: '读取完成' })
  return pages.filter((p) => p.text.trim())
}

/** PDF 里一行常被拆成好几段：中文行尾不是句末标点时，和下一行接起来。 */
function mergeLines(t: string): string {
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean)
  const out: string[] = []
  for (const l of lines) {
    const prev = out[out.length - 1]
    if (prev && !/[。！？!?；;：:）)」”"…]$/.test(prev) && prev.length > 12 && !/^(第.{1,4}[章节课]|[一二三四五六七八九十]+、|\d+[.、])/.test(l)) out[out.length - 1] = prev + l
    else out.push(l)
  }
  return out.join('\n')
}

export async function readImages(files: File[], onProgress: (p: Progress) => void): Promise<PageText[]> {
  const pages: PageText[] = []
  for (const [i, f] of files.entries()) {
    onProgress({ done: i, total: files.length, note: `识别第 ${i + 1} 张照片` })
    const r = await buddy.ocr(await shrink(f))
    pages.push({ page: r.page ?? i + 1, text: r.text })
  }
  onProgress({ done: files.length, total: files.length, note: '识别完成' })
  return pages
}

async function shrink(f: File, max = 1600): Promise<string> {
  const img = await createImageBitmap(f)
  const k = Math.min(1, max / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

export function readText(text: string): PageText[] {
  const byPage = text.split(/^\s*[-—=]*\s*第\s*(\d+)\s*页\s*[-—=]*\s*$/m)
  if (byPage.length > 1) {
    const pages: PageText[] = []
    if (byPage[0].trim()) pages.push({ page: null, text: byPage[0] })
    for (let i = 1; i < byPage.length; i += 2) pages.push({ page: Number(byPage[i]), text: byPage[i + 1] ?? '' })
    return pages.filter((p) => p.text.trim())
  }
  return [{ page: null, text }]
}
