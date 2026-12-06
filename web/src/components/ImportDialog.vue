<script setup lang="ts">
import { computed, ref } from 'vue'
import { SUBJECT_LABEL, GRADE_LABEL, type PageText, type Subject } from '@shared/buddy'
import { buddy } from '../buddyApi'
import { readImages, readPdf, readText, type Progress } from '../importers'
import Icon from './Icon.vue'

const emit = defineEmits<{ close: []; done: [id: string] }>()

const mode = ref<'pdf' | 'photo' | 'text'>('pdf')
const title = ref('')
const subject = ref<Subject>('math')
const grade = ref(7)
const files = ref<File[]>([])
const pasted = ref('')
const progress = ref<Progress | null>(null)
const busy = ref(false)
const error = ref('')
const pages = ref<PageText[] | null>(null)

const subjects = Object.entries(SUBJECT_LABEL) as [Subject, string][]
const MODES = [
  { k: 'pdf', t: 'PDF 文件', d: '电子课本最快', icon: 'download' },
  { k: 'photo', t: '拍照', d: '纸质课本拍下来', icon: 'eye' },
  { k: 'text', t: '粘贴文字', d: '复制一段课文', icon: 'pencil' },
] as const
const grades = Array.from({ length: 12 }, (_, i) => i + 1)
const chars = computed(() => (pages.value ?? []).reduce((a, p) => a + p.text.length, 0))

function pick(e: Event) {
  files.value = [...((e.target as HTMLInputElement).files ?? [])]
  if (!title.value && files.value[0]) title.value = files.value[0].name.replace(/\.[^.]+$/, '').slice(0, 40)
}

async function read() {
  error.value = ''
  busy.value = true
  try {
    if (mode.value === 'pdf') {
      if (!files.value[0]) throw new Error('请选择一个 PDF 文件')
      pages.value = await readPdf(files.value[0], (p) => (progress.value = p), { ocrScanned: true })
    } else if (mode.value === 'photo') {
      if (!files.value.length) throw new Error('请选择课本照片')
      pages.value = await readImages(files.value, (p) => (progress.value = p))
    } else {
      if (pasted.value.trim().length < 20) throw new Error('内容太短了，至少粘贴一段完整的课文')
      pages.value = readText(pasted.value)
    }
    if (!pages.value.length) throw new Error('没有读到文字。扫描版 PDF 需要配置视觉模型才能识别')
  } catch (e) {
    error.value = (e as Error).message
    pages.value = null
  } finally {
    busy.value = false
  }
}

async function save() {
  if (!pages.value) return
  busy.value = true
  error.value = ''
  try {
    const { id } = await buddy.importBook({ title: title.value.trim() || '未命名课本', subject: subject.value, grade: grade.value, pages: pages.value })
    emit('done', id)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="overlay bd-ov" role="dialog" aria-modal="true" aria-labelledby="imp-title" @click.self="emit('close')">
    <div class="dlg bd-card">
      <header>
        <h2 id="imp-title" class="bd-display">把课本放进书架</h2>
        <button class="bd-btn icon" aria-label="关闭" @click="emit('close')"><Icon name="x" :stroke="2.6" /></button>
      </header>

      <div class="body">
        <div class="modes" role="tablist" aria-label="导入方式">
          <button v-for="m in MODES" :key="m.k" role="tab" :aria-selected="mode === m.k" :class="['mode', { on: mode === m.k }]"
            @click="mode = m.k; pages = null; files = []">
            <Icon :name="m.icon" :size="30" :stroke="2.2" />
            <b>{{ m.t }}</b>
            <small>{{ m.d }}</small>
          </button>
        </div>

        <div class="grid">
          <label>书名<input v-model="title" class="bd-field" maxlength="40" placeholder="例如：数学七年级上册" /></label>
          <label>学科
            <select v-model="subject" class="bd-field"><option v-for="[k, v] in subjects" :key="k" :value="k">{{ v }}</option></select>
          </label>
          <label>年级
            <select v-model.number="grade" class="bd-field"><option v-for="g in grades" :key="g" :value="g">{{ GRADE_LABEL(g) }}</option></select>
          </label>
        </div>

        <div v-if="!pages">
          <label v-if="mode !== 'text'" class="drop" :class="{ has: files.length }">
            <input type="file" :accept="mode === 'pdf' ? 'application/pdf' : 'image/*'" :multiple="mode === 'photo'" :capture="mode === 'photo' ? 'environment' : undefined" @change="pick" />
            <Icon :name="mode === 'pdf' ? 'download' : 'eye'" :size="34" :stroke="2.2" />
            <b v-if="files.length">{{ files.length === 1 ? files[0].name : `已选 ${files.length} 张照片` }}</b>
            <b v-else>{{ mode === 'pdf' ? '点这里选一个 PDF' : '点这里拍照或选照片' }}</b>
            <small>{{ mode === 'pdf' ? '文字版 PDF 在本机直接读取；扫描版页面会交给视觉模型识别。' : '一页拍一张，可以一次选多张。公式转成文字，插图写成一句描述。需要支持图片的模型。' }}</small>
          </label>
          <textarea v-else v-model="pasted" class="bd-field paste" rows="8" placeholder="把一课或几课的内容粘贴进来。单独一行写「第 12 页」可以标出页码。" />
          <div v-if="progress && busy" class="prog">
            <span class="bd-meter"><i :style="{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }" /></span>
            <small>{{ progress.note }}（{{ progress.done }}/{{ progress.total }}）</small>
          </div>
        </div>
        <div v-else class="preview">
          <p class="got"><b class="bd-display">{{ pages.length }}</b> 页 <b class="bd-display">{{ chars }}</b> 字</p>
          <p class="sub">导入后按章节自动分课，课名之后可以改。下面是第一页的开头：</p>
          <pre>{{ pages[0]?.text.slice(0, 300) }}…</pre>
        </div>

        <p v-if="error" class="err" role="alert">{{ error }}</p>
      </div>
      <footer>
        <button class="bd-btn" @click="pages ? (pages = null) : emit('close')">{{ pages ? '重新选择' : '取消' }}</button>
        <button v-if="!pages" class="bd-btn ink" :disabled="busy" @click="read">{{ busy ? '读取中…' : '读取内容' }}</button>
        <button v-else class="bd-btn xw" :disabled="busy" @click="save">{{ busy ? '正在导入…' : '放进书架' }}</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.bd-ov { background: rgba(29, 26, 43, 0.55); backdrop-filter: blur(3px); color: var(--bd-ink); }
.dlg { width: min(680px, 100%); max-height: 92vh; display: flex; flex-direction: column; overflow: hidden; animation: bd-in 0.26s var(--bd-ease); }
header { display: flex; justify-content: space-between; align-items: center; padding: 0.9rem 1rem 0.8rem 1.3rem; background: var(--bd-sun); border-bottom: var(--bd-line); }
h2 { margin: 0; font-size: 1.8rem; }
.body { padding: 1.1rem 1.3rem; overflow-y: auto; display: grid; gap: 1rem; }
footer { display: flex; justify-content: flex-end; gap: 0.6rem; padding: 0.9rem 1.3rem 1.1rem; border-top: var(--bd-line-thin); }
.modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.7rem; }
.mode {
  display: grid; justify-items: start; gap: 0.2rem; text-align: left; padding: 0.8rem 0.9rem; cursor: pointer; color: var(--bd-ink);
  border: var(--bd-line); border-radius: var(--bd-r-sm); background: #fff; font: inherit; transition: transform 0.12s var(--bd-ease), box-shadow 0.12s var(--bd-ease), background 0.15s;
}
.mode:hover { transform: translate(-2px, -2px); box-shadow: 4px 4px 0 var(--bd-ink); }
.mode.on { background: var(--bd-ink); color: var(--bd-sun); box-shadow: 4px 4px 0 var(--bd-xw); }
.mode b { font-size: 1.05rem; }
.mode small { font-size: 0.75rem; font-weight: 600; opacity: 0.8; }
.grid { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 0.7rem; }
.grid label { display: grid; gap: 0.3rem; font-size: 0.85rem; font-weight: 800; }
.drop {
  position: relative; display: grid; justify-items: center; gap: 0.3rem; text-align: center; padding: 1.6rem 1rem; cursor: pointer;
  border: 3px dashed var(--bd-ink); border-radius: var(--bd-r); background: var(--bd-sun-2); transition: background 0.15s;
}
.drop:hover { background: var(--bd-sun); }
.drop.has { border-style: solid; background: var(--bd-mint-soft); }
.drop input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.drop b { font-size: 1.1rem; }
.drop small { font-size: 0.8rem; font-weight: 600; color: var(--bd-ink-2); max-width: 34em; }
.paste { resize: vertical; font-weight: 500; }
.prog { display: grid; gap: 0.3rem; margin-top: 0.6rem; }
.prog .bd-meter { width: 100%; }
.prog small { font-weight: 700; color: var(--bd-ink-2); }
.got { margin: 0; font-weight: 800; font-size: 1.1rem; }
.got b { font-size: 2.6rem; margin: 0 0.1em; }
.sub { margin: 0.2rem 0 0.5rem; font-size: 0.85rem; color: var(--bd-ink-2); font-weight: 600; }
.preview pre { white-space: pre-wrap; margin: 0; background: #fff; border: var(--bd-line-thin); border-radius: var(--bd-r-sm); padding: 0.7rem 0.9rem; font: 500 0.88rem/1.6 var(--font); max-height: 180px; overflow: auto; }
.err { color: #c42a1f; margin: 0; font-weight: 800; }
@media (max-width: 600px) {
  .modes { grid-template-columns: 1fr; }
  .mode { grid-template-columns: auto 1fr; align-items: center; column-gap: 0.7rem; }
  .mode small { grid-column: 2; }
  .mode :deep(svg) { grid-row: 1 / 3; }
  .grid { grid-template-columns: 1fr 1fr; }
  .grid label:first-child { grid-column: 1 / -1; }
  h2 { font-size: 1.4rem; }
}
</style>
