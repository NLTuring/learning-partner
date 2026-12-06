<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { PublicSession, Quote } from '@shared/types'
import { api } from '../api'
import Icon from './Icon.vue'
import type { Kind } from './reportKinds'
const props = defineProps<{ kind: Kind; item: any; sessionId: string }>()
const emit = defineEmits<{ jump: [n: number]; updated: [s: PublicSession] }>()
const open = ref(false)
const reason = ref('')
const pending = ref(false)
const peek = ref(false)
const err = ref('')
const box = ref<HTMLTextAreaElement | null>(null)
const canDispute = computed(() => ['error', 'skipped', 'unclear', 'missing'].includes(props.kind) && !props.item.dispute)
const retracted = computed(() => props.item.dispute?.status === 'retracted')
const quote = computed<Quote | null>(() => props.item.quote ?? null)

async function startDispute() {
  open.value = true
  await nextTick()
  box.value?.focus()
}
async function run(p: Promise<PublicSession>) {
  pending.value = true
  err.value = ''
  try {
    emit('updated', await p)
    open.value = false
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    pending.value = false
  }
}
const submit = () => reason.value.trim() && run(api.dispute(props.sessionId, props.item.id, reason.value.trim()))
const exclude = () => run(api.outOfScope(props.sessionId, props.item.id))
</script>

<template>
  <article class="item" :class="[kind, { retracted, low: item.confidence === 'low' }]">
    <button v-if="quote" class="quote" title="回到对话里看这一句" @click="emit('jump', quote.turn)">
      <span class="src tnum">原话 · 第 {{ quote.turn }} 句 <Icon name="arrow-ur" :size="12" :stroke="2.2" /></span>
      <span class="said">「<span class="q">{{ quote.text }}</span>」</span>
    </button>

    <template v-if="kind === 'error'">
      <p><span v-if="item.confidence === 'low'" class="tag warn">建议核实</span>{{ item.problem }}</p>
      <p class="fix"><Icon name="pencil" :size="15" /><span><span class="hand">{{ item.correction }}</span><small class="muted">依据：{{ item.basis }}</small></span></p>
    </template>
    <template v-else-if="kind === 'skipped'">
      <div class="bridge" :class="{ filled: peek }" aria-label="跳过的步骤">
        <span class="bank">{{ item.from }}</span>
        <span class="gap"><i>{{ peek ? '' : '?' }}</i></span>
        <span class="bank">{{ item.to }}</span>
      </div>
      <p v-if="item.stuck" class="muted">小白卡在：{{ item.stuck }}</p>
      <button v-if="!peek" class="btn btn-sm reveal" @click="peek = true">先想想中间缺了什么，再点开看</button>
      <p v-else class="fix plank"><Icon name="bridge" :size="15" /><span><small class="muted">缺的那一步</small><span class="hand">{{ item.missing }}</span></span></p>
      <span v-if="item.filled" class="tag ok"><Icon name="check" :size="12" :stroke="2.6" /> 被追问后补上了</span>
    </template>
    <template v-else-if="kind === 'unclear'">
      <p>{{ item.problem }}</p>
      <p class="fix"><Icon name="bulb" :size="15" /><span class="hand">{{ item.suggestion }}</span></p>
    </template>
    <template v-else-if="kind === 'missing'">
      <p class="miss"><b>{{ item.text }}</b> <span class="tag">{{ item.level === 'core' ? '核心要点' : '次要' }}</span></p>
    </template>
    <p v-else-if="kind === 'gap'">待查：<b>{{ item.topic }}</b>。你坦白了不确定，这不算讲错，查清楚就好。</p>
    <p v-else-if="kind === 'strength'" class="hand big">{{ item.why }}</p>
    <p v-else-if="kind === 'fixed'" class="hand big">{{ item.note }}</p>

    <div v-if="item.dispute" class="verdict" :class="item.dispute.status">
      <b>{{ retracted ? '复核后撤回' : '复核后维持' }}</b>：{{ item.dispute.message }}
    </div>
    <div v-if="(canDispute || kind === 'missing') && !open" class="acts">
      <button v-if="canDispute" class="btn btn-ghost btn-sm" @click="startDispute"><Icon name="chat-q" :size="15" /> 我不同意</button>
      <button v-if="kind === 'missing' && !item.dispute" class="btn btn-ghost btn-sm" :disabled="pending" @click="exclude">不在本次范围</button>
    </div>
    <Transition name="dsp">
      <form v-if="open" class="dispute" @submit.prevent="submit">
        <textarea ref="box" v-model="reason" class="field" rows="2" maxlength="300" placeholder="说说为什么你觉得这条判错了，评审老师会重新核查"
          @keydown.esc="open = false" />
        <div class="row">
          <button class="btn btn-primary btn-sm" :disabled="pending || !reason.trim()">{{ pending ? '复核中…' : '提交异议' }}</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="open = false">算了</button>
        </div>
      </form>
    </Transition>
    <p v-if="err" class="err">{{ err }}</p>
  </article>
</template>

<style scoped>
.item {
  --k: var(--ink-2); position: relative; background: var(--card); border: var(--hair); border-left: 3px solid var(--k); border-radius: 3px 10px 10px 3px;
  padding: 0.75rem 1.05rem 0.6rem; box-shadow: var(--shadow-sm); transition: box-shadow 0.2s, opacity 0.3s;
}
.item:hover { box-shadow: var(--shadow); }
.item p { margin: 0.35rem 0; }
.error { --k: var(--red); }
.skipped { --k: var(--amber); }
.unclear { --k: var(--blue); }
.missing { --k: var(--ink-3); border-style: dashed; border-left-style: solid; }
.gap { --k: var(--violet); }
.strength, .fixed { --k: var(--green); }
.retracted { opacity: 0.62; }
.retracted > p, .retracted .quote { text-decoration: line-through; text-decoration-color: var(--ink-3); }
.retracted::after {
  content: "已撤回"; position: absolute; top: 10px; right: 12px; color: var(--green); border: 2px solid var(--green); border-radius: 4px;
  padding: 0 0.45em; font-family: var(--serif); rotate: -9deg; animation: pop-in 0.4s var(--spring); letter-spacing: 0.1em;
}
.quote { display: grid; gap: 0.05rem; border: none; background: none; padding: 0; cursor: pointer; text-align: left; width: 100%; }
.src { display: inline-flex; align-items: center; gap: 0.25em; font-size: 0.72rem; letter-spacing: 0.08em; color: var(--ink-3); transition: color 0.15s; }
.quote:hover .src { color: var(--blue); }
.said { font-size: 1.04rem; font-weight: 600; line-height: 1.7; }
.error .q { background: linear-gradient(var(--red), var(--red)) 0 92% / 100% 2px no-repeat; }
.skipped .q { text-decoration: underline wavy var(--amber); text-underline-offset: 5px; text-decoration-thickness: 1.5px; }
.unclear .q { background: linear-gradient(transparent 60%, rgba(60, 111, 180, 0.2) 60%); }
.strength .q, .fixed .q, .gap .q { background: linear-gradient(transparent 60%, var(--green-soft) 60%); }
.fix { display: flex; gap: 0.5rem; align-items: flex-start; background: #fdf3ef; border-radius: 6px; padding: 0.45em 0.75em; color: var(--red); }
.fix .ico { margin-top: 0.3em; }
.fix > span { display: grid; gap: 0.1rem; }
.fix .hand { font-size: 1.08rem; line-height: 1.55; }
.fix small { color: var(--ink-2); }
.unclear .fix { background: var(--blue-soft); color: var(--blue); }
.plank { background: var(--amber-soft); color: #8e5d0a; }
.big { font-size: 1.1rem; }
.miss b { font-weight: 600; }
.warn { color: var(--amber); margin-right: 0.45em; }
.ok { color: var(--green); margin-top: 0.3rem; }
.bridge { display: flex; align-items: center; gap: 0.5rem; margin: 0.55rem 0; flex-wrap: wrap; }
.bank { background: var(--paper-2); border-radius: 6px; padding: 0.2em 0.7em; font-weight: 600; font-size: 0.92rem; }
.gap { position: relative; flex: 1; min-width: 70px; height: 2px; border-top: 2px dashed var(--amber); }
.gap i { position: absolute; left: 50%; top: -0.8rem; translate: -50% 0; font-style: normal; font-weight: 700; color: var(--amber); font-family: var(--serif); }
.bridge.filled .gap { border-top: 4px solid var(--amber); animation: plank 0.5s var(--spring); }
.reveal { margin: 0.2rem 0 0.3rem; }
.verdict { margin-top: 0.45rem; padding: 0.4em 0.8em; border-radius: 6px; font-size: 0.9rem; }
.verdict.retracted { background: var(--green-soft); text-decoration: none; }
.verdict.maintained { background: var(--paper-2); }
.acts { display: flex; gap: 0.3rem; justify-content: flex-end; margin-top: 0.1rem; }
.acts .btn { color: var(--ink-2); }
.acts .btn:hover { color: var(--ink); }
.dispute { display: grid; gap: 0.45rem; margin-top: 0.5rem; }
.dsp-enter-active { transition: opacity 0.25s, transform 0.3s var(--ease); }
.dsp-enter-from { opacity: 0; transform: translateY(-6px); }
.err { color: var(--red); font-weight: 600; font-size: 0.88rem; }
@keyframes plank { from { transform: scaleX(0.2); } }
</style>
