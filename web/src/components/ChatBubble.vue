<script setup lang="ts">
import { computed } from 'vue'
import { PERSONAS, type Mood, type Persona, type StudentAction, type TurnKind } from '@shared/types'
import Icon from './Icon.vue'
import type { IconName } from './icons'
import Xiaowen from './Xiaowen.vue'

const props = defineProps<{
  who: 'user' | 'student'; text: string; n?: number; persona: Persona; mood?: Mood; action?: StudentAction; kind?: TurnKind
  marks?: string[]; streaming?: boolean; replay?: boolean
}>()
defineEmits<{ replay: [] }>()
const TAG: Partial<Record<StudentAction, { t: string; c: string }>> = {
  ask: { t: '追问', c: 'ask' }, transfer: { t: '如果换个情况', c: 'transfer' }, teach_back: { t: '复述', c: 'recite' }, end: { t: '下课', c: 'end' },
}

interface Seg { t: string; k?: 'q' | 'm' | 'lost' }
const segs = computed<Seg[]>(() => {
  const text = props.text
  if (props.who === 'student') {
    const out: Seg[] = []
    let last = 0
    for (const m of text.matchAll(/「[^」]*」|这里我还没搞懂|我还没搞懂/g)) {
      if (m.index! > last) out.push({ t: text.slice(last, m.index) })
      out.push({ t: m[0], k: m[0].startsWith('「') ? 'q' : 'lost' })
      last = m.index! + m[0].length
    }
    if (last < text.length) out.push({ t: text.slice(last) })
    return out
  }
  const on = new Array<boolean>(text.length).fill(false)
  for (const m of props.marks ?? []) {
    for (let i = text.indexOf(m); m && i >= 0; i = text.indexOf(m, i + 1)) on.fill(true, i, i + m.length)
  }
  const out: Seg[] = []
  for (let i = 0; i < text.length; i++) {
    const k = on[i] ? 'm' : undefined
    if (out.length && out[out.length - 1].k === k) out[out.length - 1].t += text[i]
    else out.push({ t: text[i], k })
  }
  return out
})
const chip = computed<{ t: string; i: IconName } | null>(() =>
  props.kind === 'done_explaining' ? { t: '我讲完了', i: 'chat-done' } : props.kind === 'dont_know' ? { t: '这个我不知道', i: 'help' } : null)
const onlyChip = computed(() => !!chip.value && /^(我讲完了|这个我不知道)。?$/.test(props.text))
const tag = computed(() => (props.action ? TAG[props.action] : undefined))
</script>

<template>
  <div class="msg" :class="[who, { streaming }]" :id="n ? `turn-${n}` : undefined">
    <div v-if="who === 'student'" class="ava"><Xiaowen :persona="persona" :mood="mood ?? 'idle'" :size="42" /></div>
    <div class="col">
      <div class="meta">
        <template v-if="who === 'student'">
          <span class="name">{{ PERSONAS[persona].name }}<i class="ai" title="AI 扮演的学生">AI</i></span>
          <span v-if="tag" class="act" :class="tag.c">{{ tag.t }}</span>
        </template>
        <template v-else>
          <span v-if="chip && !onlyChip" class="act">{{ chip.t }}</span>
          <span v-if="n" class="num tnum">第 {{ n }} 句</span>
        </template>
      </div>
      <div v-if="onlyChip && chip" class="bubble chipb"><Icon :name="chip.i" :size="16" /> {{ chip.t }}</div>
      <div v-else class="bubble">
        <span v-if="streaming && !text" class="typing" aria-label="正在想"><i /><i /><i /></span>
        <template v-else>
          <span v-for="(s, i) in segs" :key="i" :class="s.k">{{ s.t }}</span><i v-if="streaming" class="caret" />
        </template>
      </div>
      <button v-if="replay && who === 'student' && !streaming" class="replay" @click="$emit('replay')"><Icon name="speaker" :size="14" /> 再听一遍</button>
    </div>
  </div>
</template>

<style scoped>
.msg { display: flex; gap: 0.55rem; align-items: flex-end; margin: 1rem 0; animation: in-l 0.42s var(--spring) backwards; }
.msg.user { justify-content: flex-end; animation-name: in-r; }
.msg.streaming { animation-duration: 0.3s; }
.col { max-width: min(78%, 620px); display: flex; flex-direction: column; gap: 0.2rem; }
.user .col { align-items: flex-end; }
.meta { display: flex; gap: 0.45rem; align-items: center; font-size: 0.76rem; color: var(--ink-3); font-weight: 600; min-height: 1.2em; }
.name { display: inline-flex; align-items: center; gap: 0.3em; color: var(--ink-2); }
.ai { font-style: normal; font-size: 0.6rem; border: 1px solid var(--ink-3); color: var(--ink-3); border-radius: 3px; padding: 0 0.28em; line-height: 1.35; }
.act { font-size: 0.72rem; font-weight: 700; color: var(--ink-2); padding: 0 0.5em; border-radius: 4px; background: var(--paper-2); }
.act.ask { color: var(--blue); background: var(--blue-soft); }
.act.transfer { color: var(--violet); background: var(--violet-soft); }
.act.recite { color: var(--amber); background: var(--amber-soft); }
.act.end { color: var(--green); background: var(--green-soft); }
.bubble { padding: 0.6em 1em; white-space: pre-wrap; word-break: break-word; line-height: 1.75; }
.student .bubble {
  background: var(--card); border: 1.5px solid var(--ink); border-radius: 4px 16px 16px 16px;
  font-family: var(--hand); font-size: 1.06rem; color: #2f3248; box-shadow: 2px 2px 0 rgba(35, 38, 58, 0.12);
}
.user .bubble { background: #fff5cf; border: 1.5px solid rgba(35, 38, 58, 0.18); border-radius: 16px 4px 16px 16px; box-shadow: var(--shadow-sm); }
.chipb { display: inline-flex; align-items: center; gap: 0.4em; font-weight: 700; background: var(--paper-2) !important; }
.q { font-weight: 700; color: var(--blue); }
.m { background: linear-gradient(transparent 58%, rgba(60, 111, 180, 0.22) 58%); border-radius: 1px; }
.lost { text-decoration: underline wavy var(--red); text-underline-offset: 4px; color: var(--red); }
.typing { display: inline-flex; gap: 4px; padding: 0.45em 0.1em; }
.typing i { width: 6px; height: 6px; border-radius: 50%; background: var(--ink-3); animation: dot 1s infinite; }
.typing i:nth-child(2) { animation-delay: 0.15s; }
.typing i:nth-child(3) { animation-delay: 0.3s; }
.caret { display: inline-block; width: 2px; height: 1em; background: var(--ink-2); margin-left: 2px; vertical-align: -0.12em; animation: blink-caret 0.7s steps(1) infinite; }
.replay {
  align-self: flex-start; display: inline-flex; align-items: center; gap: 0.3em; border: none; background: none; font-size: 0.76rem;
  color: var(--ink-3); cursor: pointer; font-weight: 600; padding: 0.1em 0; transition: color 0.15s;
}
.replay:hover { color: var(--ink); }
.ava :deep(*) { animation: none !important; }
@keyframes dot { 0%, 60%, 100% { transform: translateY(0); opacity: 0.4; } 30% { transform: translateY(-3px); opacity: 1; } }
@keyframes in-l { from { opacity: 0; transform: translate(-8px, 8px) scale(0.97); } }
@keyframes in-r { from { opacity: 0; transform: translate(8px, 8px) scale(0.97); } }
</style>
