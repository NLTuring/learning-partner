<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import type { CheckItem, LLMConfigInput, LLMConfigView, RoleKey } from '@shared/types'
import { api } from '../api'
import { loadMeta } from '../prefs'
import Icon from './Icon.vue'

const ROLES: { k: RoleKey; t: string }[] = [
  { k: 'skeleton', t: '备课老师' }, { k: 'analyzer', t: '助教' }, { k: 'student', t: '学生' }, { k: 'evaluator', t: '评审老师' },
]
const THINK = [
  { v: 'off', t: '关闭（推荐，学生回话最快）' }, { v: 'evaluator', t: '只给备课和评审打开（判断可能更准，出报告慢一些）' },
  { v: 'on', t: '全部打开（较慢）' }, { v: 'default', t: '按模型自己的默认值' },
]
const FORMATS = [
  { v: 'openai', t: 'OpenAI 兼容 (/chat/completions)' }, { v: 'anthropic', t: 'Anthropic Messages (/v1/messages)' },
] as const
/** 推理等级（从低到高）。只对 Anthropic 格式生效；越高越准，回话越慢。 */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
const view = ref<LLMConfigView | null>(null)
const f = reactive({
  provider: 'deepseek', apiKey: '', baseUrl: '', model: '', models: {} as Partial<Record<RoleKey, string>>, thinking: 'off', vision: '',
  format: 'openai' as 'openai' | 'anthropic', effort: '',
})
const anthropic = computed(() => f.provider === 'custom' && f.format === 'anthropic')
const show = ref(false)
const busy = ref('')
const msg = ref('')
const err = ref('')
const checks = ref<CheckItem[]>([])
const preset = computed(() => view.value?.presets.find((p) => p.id === f.provider) ?? null)
const defaults = computed(() => [...new Set(Object.values(preset.value?.models ?? {}))].join(' / '))
const reuseKey = computed(() => !!view.value?.keyMasked && view.value.provider === f.provider
  && (f.provider !== 'custom' || f.baseUrl.trim().replace(/\/+$/, '') === view.value.baseUrl))

async function load() {
  const v = await api.llmConfig()
  view.value = v
  if (v.source !== 'none') {
    Object.assign(f, {
      provider: v.provider, baseUrl: v.baseUrl, model: v.model, models: { ...v.models }, thinking: v.thinking || 'off', vision: v.vision ?? '', apiKey: '',
      format: v.format ?? 'openai', effort: v.effort ?? '',
    })
  }
}
const input = (): LLMConfigInput => ({
  provider: f.provider, apiKey: f.apiKey.trim() || undefined, baseUrl: f.provider === 'custom' ? f.baseUrl.trim() : undefined,
  model: f.model.trim() || undefined, models: f.models, thinking: f.thinking, vision: f.vision.trim() || undefined,
  format: f.provider === 'custom' ? f.format : undefined, effort: anthropic.value ? f.effort : undefined,
})
async function run(kind: string, fn: () => Promise<void>) {
  busy.value = kind
  err.value = ''
  msg.value = ''
  try {
    await fn()
  } catch (e) {
    err.value = (e as Error).message
  } finally {
    busy.value = ''
  }
}
const test = () => run('test', async () => { checks.value = (await api.checkLLM(input())).items })
const save = () => run('save', async () => {
  await api.saveLLM(input())
  f.apiKey = ''
  await Promise.all([load(), loadMeta()])
  msg.value = '已保存并启用，从下一句话起就用这个模型。'
})
const clear = () => run('clear', async () => {
  if (!confirm('清除网页里保存的模型配置？之后改用 .env 里的配置，没有的话回到演示模式。')) return
  await api.clearLLM()
  checks.value = []
  await Promise.all([load(), loadMeta()])
  msg.value = '已清除。'
})
onMounted(() => load().catch((e: Error) => (err.value = e.message)))
</script>

<template>
  <div v-if="view" class="ms">
    <p class="src">
      <span v-if="view.source === 'ui'" class="state on"><i />正在使用：网页里保存的配置</span>
      <span v-else-if="view.source === 'env'" class="state on"><i />正在使用：.env 里的配置</span>
      <span v-else class="state"><i />还没接入大模型，现在是演示模式</span>
      <span v-if="view.source !== 'none'" class="muted">
        {{ view.format === 'anthropic' ? 'Anthropic Messages' : 'OpenAI 兼容' }} · {{ view.effective.student }}<template v-if="view.effort"> · 推理 {{ view.effort }}</template> · 密钥 {{ view.keyMasked }}
      </span>
    </p>
    <p v-if="view.error" class="bad"><Icon name="alert" :size="16" /> {{ view.error }}</p>
    <p v-if="!view.editable" class="bad">要修改模型配置，请在运行服务的这台电脑上用 http://localhost 打开本页。</p>
    <fieldset :disabled="!view.editable || !!busy">
      <div class="chips">
        <button v-for="p in view.presets" :key="p.id" type="button" class="chip" :class="{ on: f.provider === p.id }" @click="f.provider = p.id">{{ p.label }}</button>
        <button type="button" class="chip" :class="{ on: f.provider === 'custom' }" @click="f.provider = 'custom'">其他接口</button>
      </div>
      <label class="fl">API 密钥
        <span class="row key">
          <input v-model="f.apiKey" class="field" :type="show ? 'text' : 'password'" autocomplete="off" spellcheck="false"
            :placeholder="reuseKey ? `已保存 ${view.keyMasked}，留空就沿用` : '粘贴密钥'" />
          <button type="button" class="btn btn-sm" @click="show = !show">{{ show ? '隐藏' : '显示' }}</button>
        </span>
        <a v-if="preset?.keyUrl" :href="preset.keyUrl" target="_blank" rel="noopener" class="get">去{{ preset.label }}控制台拿密钥 ↗</a>
      </label>
      <label v-if="f.provider === 'custom'" class="fl">Base URL<input v-model="f.baseUrl" class="field" :placeholder="f.format === 'anthropic' ? 'https://api.example.com' : 'https://…/v1'" /></label>
      <label v-if="f.provider === 'custom'" class="fl">API 格式
        <select v-model="f.format" class="field"><option v-for="x in FORMATS" :key="x.v" :value="x.v">{{ x.t }}</option></select>
      </label>
      <label class="fl">模型 ID
        <input v-model="f.model" class="field" :placeholder="defaults ? `留空用默认：${defaults}` : '必填：从平台控制台复制模型 ID'" />
        <small v-if="preset?.hint" class="muted">{{ preset.hint }}</small>
      </label>
      <label class="fl">视觉模型（拍照导入课本用）
        <input v-model="f.vision" class="field" :placeholder="view.visionEffective ? `留空用默认：${view.visionEffective}` : '要拍照导入就填一个支持图片的模型名'" />
      </label>
      <div v-if="anthropic" class="fl">推理等级（从低到高）
        <div class="chips" role="radiogroup" aria-label="推理等级">
          <button type="button" role="radio" class="chip" :aria-checked="f.effort === ''" :class="{ on: f.effort === '' }" @click="f.effort = ''">不开启</button>
          <button v-for="e in EFFORTS" :key="e" type="button" role="radio" class="chip mono" :aria-checked="f.effort === e" :class="{ on: f.effort === e }" @click="f.effort = e">{{ e }}</button>
        </div>
        <small class="muted">开启后用自适应思考（thinking: adaptive），等级越高判断越准、回话越慢。max 下小问回一句可能要十几秒。</small>
      </div>
      <details v-if="!anthropic" class="adv">
        <summary>高级：思考模式、按角色换模型</summary>
        <div class="advbody">
          <label class="fl">思考模式
            <select v-model="f.thinking" class="field"><option v-for="t in THINK" :key="t.v" :value="t.v">{{ t.t }}</option></select>
          </label>
          <div class="roles">
            <label v-for="r in ROLES" :key="r.k" class="fl">{{ r.t }}<input v-model="f.models[r.k]" class="field" :placeholder="preset?.models[r.k] ?? '同上'" /></label>
          </div>
        </div>
      </details>
      <div class="row">
        <button type="button" class="btn" @click="test"><Icon name="plug" :size="16" /> {{ busy === 'test' ? '测试中…' : '测试连接' }}</button>
        <button type="button" class="btn btn-primary" @click="save">{{ busy === 'save' ? '保存中…' : '保存并启用' }}</button>
        <button v-if="view.source === 'ui'" type="button" class="btn btn-ghost" @click="clear">清除网页配置</button>
      </div>
    </fieldset>
    <ul v-if="checks.length" class="checks">
      <li v-for="c in checks" :key="c.name" :class="{ ok: c.ok }"><Icon :name="c.ok ? 'check' : 'cross'" :size="15" :stroke="2.4" /> {{ c.name }} <small class="tnum">{{ c.ms }}ms · {{ c.detail }}</small></li>
    </ul>
    <p v-if="msg" class="okmsg">{{ msg }}</p>
    <p v-if="err" class="bad">{{ err }}</p>
    <p class="muted small">密钥保存在运行本服务的这台电脑上（server/data/settings.json），只会发给你选的模型平台；网页只显示打码后的样子。测试连接会让每个模型回答一句，花费不到一分钱。</p>
  </div>
  <p v-else-if="err" class="bad">{{ err }}</p>
</template>

<style scoped>
.ms { display: grid; gap: 0.75rem; }
.src { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; margin: 0; }
.state { display: inline-flex; align-items: center; gap: 0.4em; font-size: 0.85rem; font-weight: 600; padding: 0.15em 0.7em; border-radius: 999px; border: 1px solid var(--line); background: var(--paper); }
.state i { width: 7px; height: 7px; border-radius: 50%; background: var(--amber); box-shadow: 0 0 0 3px var(--amber-soft); }
.state.on i { background: var(--green); box-shadow: 0 0 0 3px var(--green-soft); }
fieldset { border: none; padding: 0; margin: 0; display: grid; gap: 0.85rem; min-width: 0; }
fieldset:disabled { opacity: 0.55; }
.chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.fl { display: grid; gap: 0.3rem; font-weight: 800; }
.fl .field, .fl small { font-weight: 400; }
.key { flex-wrap: nowrap; }
.key .field { flex: 1; min-width: 0; font-family: ui-monospace, Consolas, monospace; }
.get { font-size: 0.85rem; font-weight: 700; width: fit-content; }
.adv summary { cursor: pointer; font-weight: 800; }
.mono { font-family: ui-monospace, Consolas, monospace; }
.advbody { display: grid; gap: 0.6rem; margin-top: 0.6rem; }
.roles { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 0.5rem; }
.checks { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.3rem; }
.checks li { color: var(--red); display: flex; align-items: baseline; gap: 0.4rem; flex-wrap: wrap; }
.checks li.ok { color: var(--ink); }
.checks li.ok .ico { color: var(--green); }
.checks small { color: var(--ink-2); }
.bad { color: var(--red); font-weight: 600; margin: 0; display: flex; gap: 0.4rem; align-items: flex-start; }
.okmsg { color: var(--mint); font-weight: 800; margin: 0; }
.small { font-size: 0.8rem; margin: 0; }
</style>
