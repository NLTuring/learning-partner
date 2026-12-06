import { DEPTH_LABEL, type QuestionStyle } from '../../../shared/types'
import { sleep } from '../core/util'
import { demoAnalyze, demoEvaluate, demoSkeleton, sentenceWith } from './demoAnalyze'
import type { HintCtx, Roles, StudentCtx } from './types'

function rng(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

const trimEnd = (s: string) => s.replace(/[，。！？、,.!?；;\s]+$/, '')

export function studentLine(ctx: StudentCtx): string {
  const r = rng(ctx.seed)
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)]
  const c = ctx.concept
  const kid = ctx.persona === 'kid'
  const quoted = ctx.confusion?.match(/「(.+?)」/)?.[1]
  const q = quoted ? `「${quoted}」` : '刚才那句'
  let pre = ''
  if (ctx.dontKnow) pre += pick(['没关系～那我们先跳过这个。', '没事没事，这个先放一放。'])
  if (ctx.aha) pre += pick(['哦——原来是这样！', '啊，我懂了！', '原来如此！'])
  const said = ctx.turns.filter((t) => t.who === 'user' && (!t.kind || t.kind === 'normal') && t.text.length >= 6)

  switch (ctx.action) {
    case 'opening':
      if (ctx.retakeConfusion) return `${pick(['老师好呀！', '又见面啦！'])}${ctx.retakeConfusion.replace(/^上次老师/, '上次你')}，能再给我讲讲吗？`
      return kid
        ? pick([`老师好！今天教我什么呀？"${c}"是啥，能先用一两句话说说吗？`, `哇，今天学"${c}"！老师先用一句话告诉我它是什么吧！`])
        : pick([`你好呀！听说今天要学"${c}"，能先用一两句话说说它是什么吗？`, `嗨！"${c}"我完全没概念，你先一两句话概括一下？`])
    case 'invite':
      return pre + pick(['嗯嗯，听起来有点意思！能从头详细讲讲吗？我认真听。', '好像懂了一点点……你再展开讲讲？', '哦～那具体是怎么回事呀？你慢慢讲，我听着。'])
    case 'backchannel':
      return pick(['嗯嗯，然后呢？', '哦哦，接着说～', '嗯，我在听！', '然后呢然后呢？'])
    case 'transfer':
      return pre + pick([`诶，我突然想到一个问题：${ctx.transferQuestion}`, `那我问一个"如果"的问题：${ctx.transferQuestion}`])
    case 'teach_back': {
      const clip = (s: string) => {
        if (s.length <= 26) return trimEnd(s)
        const cut = s.slice(0, 26).lastIndexOf('，')
        return trimEnd(cut > 6 ? s.slice(0, cut) : s.slice(0, 26))
      }
      const clauses = said.slice(0, 4).map((t) => clip(sentenceWith(t.text)))
      const lost = (ctx.openConfusions ?? []).slice(0, 2).map((x) => {
        const k = x.match(/「(.+?)」/)?.[1] ?? x.replace(/^@@/, '').match(/^你说(.+?)[，,]/)?.[1]
        return k ? `说到「${clip(k)}」这里，我还没搞懂。` : '有个地方我还没搞懂。'
      })
      return `${pre}我来复述一下哈：老师教我的是，${clauses.join('；') || c}。${lost.join('')}我理解得对吗？`
    }
    case 'end': {
      const best = [...said].sort((a, b) => b.text.length - a.text.length)[0]
      if (!best) return '谢谢老师！下次再给我讲讲吧～'
      const s = trimEnd(sentenceWith(best.text).slice(0, 20))
      return kid ? `谢谢老师！今天最好玩的是「${s}」！` : `谢谢老师！我觉得最有意思的是你说的「${s}」，我记住啦～`
    }
    default: break
  }

  if (ctx.confusion?.startsWith('@@')) return pre + ctx.confusion.slice(2)
  const termAsk = /是什么意思/.test(ctx.confusion ?? '')
  const lines: Record<QuestionStyle, string[]> = {
    why_between: [`诶，你说${q}，中间到底发生了什么呀？`, `等一下，${q}……这中间是怎么一步步变过去的？`],
    what_means: termAsk ? [`${q}是什么呀？能用大白话说说吗？`, `${q}……这个词我第一次听，是什么意思？`]
      : [`${q}里有个词我没听懂，能用大白话说说吗？`],
    why: [`你说${q}，可是为什么会这样呢？`, `为什么${q}呀？我想知道原因。`],
    example: [`${q}……能举个生活里的例子吗？我想象不出来。`, `有没有具体的例子？${q}我还是没画面。`],
    follow_through: [`如果${q}的话，那接下来会怎样呢？`, `顺着你说的${q}往下想……那会怎么样？`],
    difference: [`${q}，它和别的东西有什么不一样？我感觉差不多。`],
    boundary: [`${q}，是不是所有情况都这样呀？`, `有没有例外呢？${q}一直都成立吗？`],
    rephrase: [`能不用那个词，再说一遍${q}吗？`, `${q}我还是没太懂，能换个说法吗？`],
  }
  return pre + (kid ? '哇，' : '') + pick(lines[ctx.style ?? 'why'])
}

function demoHint(ctx: HintCtx): string {
  const i = ctx.currentIssue
  const tail = ctx.material.includes('[第') ? '可以回看一下资料。' : ''
  const term = i?.note.match(/「(.+?)」/)?.[1]
  const m: Record<string, string> = {
    skipped_step: '试着把这一步拆成两三小步：先发生了什么，接着呢？',
    no_why: '问问自己：为什么一定是这样，换一种会怎样？',
    jargon: `先用一句大白话解释「${term ?? '这个词'}」，再接着讲。`,
    factual_error: tail ? '这一句可以对照资料再核对一下。' : '顺着这一句往下推一步，看看会不会和常识对不上。',
    no_example: '想一个生活里常见的场景，套进去讲讲。',
    vague: '把"差不多"换成具体的：谁、做了什么、结果怎样。',
  }
  return (i && m[i.type]) || `先想想：${ctx.concept}最开始是为了解决什么问题？${tail}`
}

/** 演示模式的四个角色。delay 是模拟"思考""打字"时间的倍数，测试时为 0。 */
export function createDemoRoles(delay = 1): Roles {
  const wait = (ms: number) => (delay > 0 ? sleep(ms * delay) : Promise.resolve())
  return {
    async buildSkeleton(ctx) {
      await wait(900)
      return demoSkeleton(ctx.concept, DEPTH_LABEL[ctx.depth])
    },
    async analyze(ctx) {
      await wait(500)
      return demoAnalyze(ctx)
    },
    async *student(ctx) {
      const text = studentLine(ctx)
      for (let i = 0; i < text.length; i += 2) {
        await wait(32)
        yield text.slice(i, i + 2)
      }
    },
    async hint(ctx) {
      await wait(400)
      return demoHint(ctx)
    },
    async evaluate(ctx) {
      await wait(2200)
      return demoEvaluate(ctx)
    },
    async recheck(ctx) {
      await wait(900)
      return ctx.reason.trim().length >= 8
        ? { decision: 'retract', message: '你说得有道理，我重新看了一遍，这一条撤回。（演示模式按理由是否充分模拟复核）' }
        : { decision: 'maintain', message: '我又核对了一遍，这一条还是成立的。能再具体说说你的理由吗？（演示模式）' }
    },
  }
}
