<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { MODEL_SUBJECTS, type Outline, type SolveModel } from '@shared/abo'
import type { BeliefView, Subject } from '@shared/buddy'
import { buddy } from '../buddyApi'
import Icon from './Icon.vue'
import OutlineView from './OutlineView.vue'
import SolveModelView from './SolveModelView.vue'

/** 阿博的工具箱：整理知识大纲、把理科题做成可调参数的解题模型。放在学习页的抽屉里。 */
const props = defineProps<{ lessonId: string; subject: Subject; brain: BeliefView[] }>()
const emit = defineEmits<{ busy: [on: boolean] }>()

const canModel = computed(() => MODEL_SUBJECTS.includes(props.subject))
const tab = ref<'outline' | 'model'>(canModel.value ? 'model' : 'outline')
const outlines = ref<Outline[]>([])
const models = ref<SolveModel[]>([])
const cur = ref<{ outline: string | null; model: string | null }>({ outline: null, model: null })
const focus = ref('')
const problem = ref('')
const busy = ref(false)
const error = ref('')
const loaded = ref(false)

const outline = computed(() => outlines.value.find((o) => o.id === cur.value.outline) ?? outlines.value[0] ?? null)
const model = computed(() => models.value.find((m) => m.id === cur.value.model) ?? models.value[0] ?? null)

onMounted(async () => {
  try {
    const t = await buddy.aboTools(props.lessonId)
    outlines.value = t.outlines
    models.value = t.models
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loaded.value = true
  }
})

async function go(fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  emit('busy', true)
  error.value = ''
  try {
    await fn()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
const makeOutline = () => go(async () => {
  const o = await buddy.outline(props.lessonId, focus.value.trim())
  outlines.value = [o, ...outlines.value].slice(0, 6)
  cur.value.outline = o.id
  focus.value = ''
})
const makeModel = () => go(async () => {
  const m = await buddy.model(props.lessonId, problem.value.trim())
  models.value = [m, ...models.value].slice(0, 6)
  cur.value.model = m.id
  problem.value = ''
})
async function remove(kind: 'outline' | 'model', id: string) {
  if (!confirm(kind === 'outline' ? '删掉这份大纲？' : '删掉这个解题模型？')) return
  await go(async () => {
    if (kind === 'outline') {
      await buddy.removeOutline(id)
      outlines.value = outlines.value.filter((x) => x.id !== id)
    } else {
      await buddy.removeModel(id)
      models.value = models.value.filter((x) => x.id !== id)
    }
  })
}
const when = (t: number) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="tools">
    <div class="tabs" role="tablist" aria-label="阿博的工具">
      <button role="tab" :aria-selected="tab === 'model'" :class="{ on: tab === 'model' }" @click="tab = 'model'"><Icon name="sliders" :size="17" :stroke="2.4" /> 解题模型</button>
      <button role="tab" :aria-selected="tab === 'outline'" :class="{ on: tab === 'outline' }" @click="tab = 'outline'"><Icon name="stack" :size="17" :stroke="2.4" /> 知识大纲</button>
    </div>

    <template v-if="tab === 'model'">
      <p class="hint">
        把题目贴给阿博，他会把题抽象成"已知量 → 公式 → 所求量"。拖动已知量，看每一步和曲线怎么跟着变。
        <template v-if="!canModel"> 这门课计算题不多，阿博会挑这一课里能定量的部分来建模。</template>
      </p>
      <form class="ask" @submit.prevent="makeModel">
        <textarea v-model="problem" class="bd-field" rows="3" maxlength="600" placeholder="贴一道题，例如：汽车 2 小时行驶了 120 千米，它的平均速度是多少？留空就按这一课出一道典型题" />
        <button class="bd-btn abo sq" :disabled="busy">{{ busy ? '阿博在建模…' : '让阿博建模' }}</button>
      </form>
    </template>
    <template v-else>
      <p class="hint">阿博把这一课整理成提纲，每条标着课本页码，旁边的圆点是小问现在掌握得怎么样。</p>
      <form class="ask" @submit.prevent="makeOutline">
        <input v-model="focus" class="bd-field" maxlength="200" placeholder="想重点弄清楚什么？可以不填" />
        <button class="bd-btn abo sq" :disabled="busy">{{ busy ? '阿博在整理…' : '让阿博整理大纲' }}</button>
      </form>
    </template>

    <p v-if="busy" class="wait" role="status">阿博在认真想，可能要几十秒……</p>
    <p v-if="error" class="err" role="alert">{{ error }}</p>

    <template v-if="tab === 'model'">
      <div v-if="models.length > 1" class="hist">
        <button v-for="x in models" :key="x.id" type="button" :class="{ on: x.id === model?.id }" @click="cur.model = x.id">{{ x.title.slice(0, 14) }}<small>{{ when(x.createdAt) }}</small></button>
      </div>
      <template v-if="model">
        <SolveModelView :model="model" />
        <button type="button" class="del" @click="remove('model', model.id)"><Icon name="trash" :size="14" /> 删掉这个模型</button>
      </template>
      <p v-else-if="loaded && !busy" class="none">还没有解题模型。贴一道题，或者直接点"让阿博建模"。</p>
    </template>
    <template v-else>
      <div v-if="outlines.length > 1" class="hist">
        <button v-for="x in outlines" :key="x.id" type="button" :class="{ on: x.id === outline?.id }" @click="cur.outline = x.id">{{ x.title.slice(0, 14) }}<small>{{ when(x.createdAt) }}</small></button>
      </div>
      <template v-if="outline">
        <OutlineView :key="outline.id" :outline="outline" :brain="brain" />
        <button type="button" class="del" @click="remove('outline', outline.id)"><Icon name="trash" :size="14" /> 删掉这份大纲</button>
      </template>
      <p v-else-if="loaded && !busy" class="none">还没有大纲，点上面的按钮让阿博整理。</p>
    </template>
  </div>
</template>

<style scoped>
.tools { display: grid; gap: 0.7rem; }
.tabs { display: grid; grid-template-columns: 1fr 1fr; border: var(--bd-line); border-radius: 999px; overflow: hidden; background: #fff; }
.tabs button { border: 0; background: none; padding: 0.5em 0.6em; font: 800 0.9rem var(--font); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.35em; color: var(--bd-ink); }
.tabs button + button { border-left: var(--bd-line-thin); }
.tabs button.on { background: var(--bd-abo); color: #fff; }
.hint { margin: 0; font-size: 0.84rem; font-weight: 600; color: var(--bd-ink-2); }
.ask { display: grid; gap: 0.45rem; }
.ask textarea { resize: vertical; min-height: 4.2em; font-size: 0.92rem; }
.wait { margin: 0; font-weight: 800; color: var(--bd-abo); animation: bd-wobble 1.2s ease-in-out infinite; }
.err { margin: 0; color: #b02a20; font-weight: 800; }
.none { margin: 0; color: var(--bd-ink-3); font-weight: 600; }
.hist { display: flex; gap: 0.35rem; overflow-x: auto; padding-bottom: 0.2rem; }
.hist button { flex: none; display: grid; text-align: left; border: 2px solid var(--bd-ink); border-radius: 10px; background: #fff; padding: 0.25em 0.6em; font: 700 0.78rem var(--font); cursor: pointer; color: var(--bd-ink); }
.hist button small { font-weight: 600; color: var(--bd-ink-3); font-size: 0.68rem; }
.hist button.on { background: var(--bd-ink); color: var(--bd-sun); }
.hist button.on small { color: var(--bd-sun-2); }
.del { justify-self: start; border: 0; background: none; color: var(--bd-ink-3); font: 700 0.78rem var(--font); cursor: pointer; display: inline-flex; align-items: center; gap: 0.3em; padding: 0; }
.del:hover { color: #b02a20; }
</style>
