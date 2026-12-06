import type { LessonGraph } from '../../../shared/buddy'
import { sleep } from '../core/util'
import { overlap } from './book'
import { demoModel, demoOutline } from './demoAbo'
import type { AboCtx, AnalyzeCtx, AnalyzeOut, BuddyRoles, GraphCtx, XiaowenCtx } from './roles'

/**
 * 没有配置大模型时的演示角色：用规则跑通完整流程，界面上会标明"演示模式"。
 * - 备课：把教材里像"规律/定义"的句子当作关系，每句一条。
 * - 分析：学生的话和哪条关系的字面重合度高，就算讲到了哪条；出现否定词和原句不一致算讲错。
 * - 小问、阿博：按动作和提示等级套用固定句式。
 */
const KEY = /(是|叫做|称为|指|等于|相等|成正比|成反比|因为|所以|导致|使|属于|包括|由.+组成|用于|表示|意思|特点|必须|一定|不能|不会|越.+越)/

function sentences(material: string): { text: string; chunk: string }[] {
  const out: { text: string; chunk: string }[] = []
  for (const line of material.split('\n')) {
    const m = line.match(/^\[(C\d+)[^\]]*\]\s*(.*)$/)
    if (!m) continue
    for (const s of m[2].split(/(?<=[。！？!?；;])/)) {
      const t = s.trim()
      if (t.length >= 8 && t.length <= 80 && KEY.test(t)) out.push({ text: t.replace(/[。；;]$/, ''), chunk: m[1] })
    }
  }
  return out
}

/** 从一句话里取一个短标签：主语部分或前几个字。 */
/** 短标签：取"叫做/是/指"之前的主语；太长就截到 8 个字并加省略号。 */
const labelOf = (t: string) => {
  const head = t.split(/(叫做|称为|是指|是|指|等于|中|，|,)/)[0] || t
  return head.length > 8 ? `${head.slice(0, 8)}…` : head
}

const NEG = /(不|没|无|非|错)/

function rng(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507)) >>> 0) / 4294967296
}

async function* typeOut(text: string, delay: number) {
  for (const ch of text.match(/.{1,4}/gsu) ?? []) {
    if (delay) await sleep(25 * delay)
    yield ch
  }
}

export function demoGraph(ctx: GraphCtx): unknown {
  const ss = sentences(ctx.material).slice(0, 10)
  if (!ss.length) throw new Error('演示模式只能从含有定义、规律这类句子的文字里整理知识点。配置大模型后可以处理任何内容。')
  const nodes = [{ id: 'n0', kind: 'concept', label: ctx.title.slice(0, 12), text: ctx.title, level: 'core', source: ss[0].chunk }]
  const edges: unknown[] = []
  ss.forEach((s, i) => {
    nodes.push({ id: `n${i + 1}`, kind: /[=＝]|公式|成正比|成反比/.test(s.text) ? 'rule' : 'concept', label: labelOf(s.text), text: s.text, level: i < 5 ? 'core' : 'minor', source: s.chunk })
    edges.push({ id: `e${i + 1}`, from: 'n0', to: `n${i + 1}`, rel: 'property', text: s.text, level: i < 5 ? 'core' : 'minor', source: s.chunk })
  })
  // 优先拿含否定词的句子做错误概念（"不会被消耗"这类最容易被想反），其次是能改成否定的句子。
  const flip = (t: string) => (/(不|没)/.test(t) ? t.replace(/(不|没)/, '') : t.replace(/(相等|等于|叫做|是|会|能)/, '不$1'))
  const order = ss.map((s, i) => ({ i, neg: /(不|没)/.test(s.text), ok: flip(s.text) !== s.text })).filter((x) => x.ok)
  const mi = (order.find((x) => x.neg) ?? order[0])?.i ?? -1
  const misconceptions = mi < 0 ? [] : [{ id: 'm1', edge: `e${mi + 1}`, wrong: flip(ss[mi].text), why: '只记住了字面，没理解原因' }]
  const quiz = ss.slice(0, 6).map((s, i) => ({
    type: 'judge', q: i === mi ? flip(s.text) : s.text, answer: i === mi ? '错' : '对', needs: [`e${i + 1}`],
    traps: i === mi ? { m1: '对' } : {}, explain: s.text,
  }))
  return { title: ctx.title, summary: '演示模式根据原文句子整理，配置大模型后会更准确。', nodes, edges, misconceptions, quiz }
}

/** 小问追问时只能说出话题，不能把结论说出来：取句子开头的主语部分。 */
const topicOf = (t: string) => {
  // 去掉"按体积计算，""一般情况下，"这类前缀，只留真正的话题
  const s = t.replace(/^[^，,]{2,10}[，,](?=.{6,})/, '')
  const m = s.match(/^(.{2,12}?)(中|里|的|是|叫做|会|不会|等于|约|有|能|要|用|，|,|\d)/)
  return `「${(m ? m[1] : s.slice(0, 6))}」`
}

/**
 * 一条关系的话题：知识图里给这条关系的终点起过短名（备好课的教材都有），就用它；
 * 否则从句子里截主语。两种都不会把结论说出来。
 */
function topicOfEdge(g: LessonGraph, e: { to: string; text: string }) {
  const n = g.nodes.find((x) => x.id === e.to)
  return n && n.label.length <= 12 && !n.label.endsWith('…') ? `「${n.label}」` : topicOf(e.text)
}

export function demoAnalyze(ctx: AnalyzeCtx): AnalyzeOut {
  const g = ctx.lesson
  const said = ctx.latest
  const claims: unknown[] = []
  // 只算最贴近的那几条：相似的句子（"串联电路叫做…""并联电路叫做…"）只取最像的一条。
  const scored = g.edges.map((e) => ({ e, o: overlap(said, e.text) }))
  const best = Math.max(0, ...scored.map((x) => x.o))
  for (const { e, o } of scored) {
    if (o < 0.5 || o < best - 0.08) continue
    const m = g.misconceptions.find((x) => x.edge === e.id)
    const wrong = NEG.test(said) !== NEG.test(e.text)
    claims.push({
      edge: e.id, state: wrong ? 'wrong' : o > 0.7 && said.length >= e.text.length * 0.6 ? 'right' : 'vague',
      misconception: wrong && m ? m.id : null, wrong_text: wrong ? said.slice(0, 60) : null, quote: said.slice(0, 40),
    })
  }
  type C = { edge: string; state: string }
  const cs = claims as C[]
  const fixed = cs.find((c) => c.state === 'right' && ctx.states[c.edge] === 'wrong')
  const covered = new Set([...Object.entries(ctx.states).filter(([, v]) => v === 'right').map(([k]) => k), ...cs.filter((c) => c.state === 'right').map((c) => c.edge)])
  const gap = g.edges.find((e) => e.level === 'core' && !covered.has(e.id))
  const vague = cs.find((c) => c.state === 'vague')
  if (fixed) return { claims, next: 'aha', focus: fixed.edge, confusion: '' }
  if (vague) return { claims, next: 'ask_vague', focus: vague.edge, confusion: `你说「${said.slice(0, 16)}」，能再说清楚一点吗？` }
  if (!claims.length && said.length < 4) return { claims, next: 'ack', focus: null, confusion: '' }
  if (!claims.length) return { claims, next: gap ? 'ask_gap' : 'off_topic', focus: gap?.id ?? null, confusion: gap ? `嗯……那${topicOfEdge(g, gap)}又是怎么回事呀？` : '' }
  if (!gap) return { claims, next: 'ready', focus: null, confusion: '' }
  return { claims, next: 'ask_gap', focus: gap.id, confusion: `懂了！那${topicOfEdge(g, gap)}呢？` }
}

const XW: Record<string, string[]> = {
  greet: ['嗨！今天要学「{title}」，我有点搞不懂，你能教教我吗？', '你好呀！「{title}」这课我看了半天没看懂，你给我讲讲？'],
  ack: ['嗯嗯，然后呢？', '哦哦，我在听，你接着说～', '这样啊，那后面呢？'],
  aha: ['哦——原来是这样！我之前一直以为{old_wrong}。', '啊我懂了！我原来想错了，还以为{old_wrong}。'],
  ask_vague: ['{confusion}'], ask_gap: ['{confusion}'], doubt: ['诶？可我一直觉得不是这样的……{confusion}'],
  ready: ['我好像都听懂了！要不你出几道题考考我？'],
  off_topic: ['哈哈，这个跟「{title}」有关系吗？我们接着说这课吧～'],
  quiz: ['我选「{answer}」。{reason}', '嗯……我觉得是「{answer}」，因为{reason}'],
  after_sleep: ['早呀！我睡了一觉，{remembered}我还记得{forgot}'],
}

export function createDemoBuddyRoles(delay = 1): BuddyRoles {
  return {
    async ocr() {
      throw new Error('演示模式不能识别照片。请在设置里配置支持图片的大模型，或先导入 PDF、粘贴文字。')
    },
    async splitLessons() {
      return { lessons: [] }
    },
    async buildGraph(ctx) {
      if (delay) await sleep(400 * delay)
      return demoGraph(ctx)
    },
    async analyze(ctx) {
      if (delay) await sleep(200 * delay)
      return demoAnalyze(ctx)
    },
    xiaowen(ctx: XiaowenCtx) {
      const r = rng(`${ctx.turns.length}:${ctx.action}`)
      const list = XW[ctx.action] ?? XW.ack
      let t = list[Math.floor(r() * list.length)]
      t = t.replace(/\{(\w+)\}/g, (_, k: string) => (k === 'title' ? ctx.title : ctx.vars[k] ?? ''))
      if (ctx.action === 'quiz' && (!ctx.vars.answer || ctx.vars.answer === '不会')) t = `这题我不会……${ctx.vars.reason ?? ''}`
      return typeOut(t, delay)
    },
    abo(ctx: AboCtx) {
      const e = pickEdge(ctx.lesson, ctx.question)
      // 1~3 级只说话题，不说结论；话题取句子开头的主语部分，不会把"会/不会"带出来
      const topic = e ? topicOfEdge(ctx.lesson, e) : `「${ctx.lesson.title}」`
      const page = e?.source.page ? `第${e.source.page}页` : '课本上'
      const lines = {
        1: `你先想想：说到${topic}，课本是怎么说的？你自己能用一句话说说吗？`,
        2: `去看看${page}讲${topic}的那一段，关键就在那里。`,
        3: `打个比方吧，把${topic}想成生活里你熟悉的一件事，比如水在水管里流。你觉得像什么？`,
        4: `关键是这一句：${e?.text ?? ctx.lesson.summary}。你试着用这句话去给小问讲讲。`,
      }
      return typeOut(lines[ctx.level], delay)
    },
    async outline(ctx) {
      if (delay) await sleep(500 * delay)
      return demoOutline(ctx)
    },
    async model(ctx) {
      if (delay) await sleep(500 * delay)
      return demoModel(ctx)
    },
  }
}

function pickEdge(g: LessonGraph, q: string) {
  return [...g.edges].sort((a, b) => overlap(q, b.text) - overlap(q, a.text))[0]
}
