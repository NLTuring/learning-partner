<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { GRADE_LABEL, SUBJECT_LABEL, type BookSummary, type Subject } from '@shared/buddy'
import type { ReviewItem } from '@shared/memory'
import { buddy } from '../buddyApi'
import BuddyBar from '../components/BuddyBar.vue'
import BuddyFace from '../components/BuddyFace.vue'
import Icon from '../components/Icon.vue'
import ImportDialog from '../components/ImportDialog.vue'

const router = useRouter()
const books = ref<BookSummary[]>([])
const due = ref<ReviewItem[]>([])
const loading = ref(true)
const showImport = ref(false)
const preparing = ref('')
const error = ref('')

/** 每个学科一个书脊颜色，和现实里课本封面的习惯大致对应。 */
const SPINE: Record<Subject, string> = {
  chinese: '#f2463a', math: '#3d6bff', english: '#8e5cff', physics: '#1fb878', chemistry: '#00a6c8', biology: '#5fb83a',
  history: '#b5652a', geography: '#2c8f7a', politics: '#e0457b', science: '#ff7a30', other: '#4b4760',
}

const dueCount = computed(() => books.value.reduce((a, b) => a + b.lessons.filter((l) => l.due).length, 0))
const continueLesson = computed(() => {
  for (const b of books.value) {
    const l = b.lessons.find((x) => x.status === 'ready' && x.progress > 0 && x.progress < 1) ?? b.lessons.find((x) => x.due)
    if (l) return { book: b, lesson: l }
  }
  return null
})

async function load() {
  loading.value = true
  try {
    books.value = await buddy.books()
    due.value = await buddy.due().catch(() => [])
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}

async function start(lessonId: string) {
  error.value = ''
  preparing.value = lessonId
  try {
    const r = await buddy.prepare(lessonId)
    if (r.status !== 'ready') throw new Error(r.error ?? '备课失败了，请重试')
    router.push(`/study/${lessonId}`)
  } catch (e) {
    error.value = (e as Error).message
    await load()
  } finally {
    preparing.value = ''
  }
}

async function remove(b: BookSummary) {
  if (!confirm(`删除《${b.title}》以及它的学习记录？删除后不能恢复。`)) return
  await buddy.deleteBook(b.id)
  await load()
}

function imported() {
  showImport.value = false
  load()
}

onMounted(load)
</script>

<template>
  <div class="bd home">
    <BuddyBar />

    <section class="hero">
      <div class="copy">
        <h1 class="bd-display">
          <span class="l1">不会，<em class="abo">问阿博</em></span>
          <span class="l2">会了，<em class="xw">教小问</em></span>
        </h1>
        <p class="lede">导入任何一本课本。阿博什么都懂，但只给提示；小问只记得你教的东西。小问考得好，才算你真懂了。</p>
        <div class="cta">
          <button class="bd-btn ink big" @click="showImport = true"><Icon name="plus" :stroke="2.6" /> 导入课本</button>
          <button v-if="continueLesson" class="bd-btn big" :disabled="!!preparing" @click="start(continueLesson.lesson.id)">
            接着学：{{ continueLesson.lesson.title }}
          </button>
        </div>
      </div>
      <div class="duo" aria-hidden="true">
        <div class="pal abo-pal">
          <BuddyFace who="abo" :size="200" />
          <span class="bd-sticker tag-abo">阿博 · 学霸，只给提示</span>
        </div>
        <div class="pal xw-pal">
          <BuddyFace who="xiaowen" :size="240" mood="curious" />
          <span class="bd-sticker tag-xw">小问 · 等你来教</span>
        </div>
        <svg class="spark s1" viewBox="0 0 40 40"><path d="M20 2v10M20 28v10M2 20h10M28 20h10" stroke="#1d1a2b" stroke-width="4" stroke-linecap="round" /></svg>
        <svg class="spark s2" viewBox="0 0 40 40"><path d="M8 6l6 8M32 6l-6 8M20 2v10" stroke="#1d1a2b" stroke-width="4" stroke-linecap="round" /></svg>
      </div>
    </section>

    <section v-if="due.length" class="due-strip" aria-label="今天该复习">
      <div class="due-h">
        <h2 class="bd-display">小问快忘了</h2>
        <p>按遗忘曲线算，这几条小问一天内就要想不起来了。回去讲一遍，他会记得更久。</p>
        <RouterLink to="/memory" class="bd-btn sq">去记忆中心</RouterLink>
      </div>
      <ol>
        <li v-for="d in due" :key="d.lessonId + d.edge">
          <button :class="{ over: d.overdue }" @click="start(d.lessonId)">
            <b>{{ d.text }}</b>
            <span>{{ d.lessonTitle }}</span>
            <span class="bd-meter"><i :style="{ width: `${Math.round(d.recall * 100)}%` }" /></span>
            <small>{{ d.overdue ? '已经忘了' : `还记得 ${Math.round(d.recall * 100)}%` }}</small>
          </button>
        </li>
      </ol>
    </section>

    <main class="shelf">
      <header class="shelf-head">
        <h2 class="bd-display">我的书架</h2>
        <span v-if="dueCount" class="bd-sticker due">{{ dueCount }} 课该复习了</span>
      </header>
      <p v-if="books.length && books.every((b) => b.sample)" class="note-sample">
        书架上先放了几本示例教材，挑一课点进去就能开始。自己的课本用上面的"导入课本"放进来。
      </p>
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <p v-if="loading" class="muted">正在打开书架……</p>

      <button v-else-if="!books.length" class="empty" @click="showImport = true">
        <span class="bd-display">书架还是空的</span>
        <span>PDF、拍照、粘贴文字都行 → 点这里导入第一本</span>
      </button>

      <article v-for="b in books" :key="b.id" class="book" :style="{ '--spine': SPINE[b.subject] }">
        <div class="spine">
          <span class="subj">{{ SUBJECT_LABEL[b.subject] }}</span>
          <span v-if="b.sample" class="smp" title="内置示例，阿博已经备好课，不占免费版额度">示例 · 已备课</span>
          <b class="bd-display">{{ b.title }}</b>
          <span class="meta">{{ GRADE_LABEL(b.grade) }}<template v-if="b.pages"> · {{ b.pages }} 页</template></span>
          <button class="del" :aria-label="`删除《${b.title}》`" @click="remove(b)"><Icon name="trash" :size="16" /></button>
        </div>
        <ol class="lessons">
          <li v-for="(l, i) in b.lessons" :key="l.id">
            <button class="lesson" :class="{ done: l.progress >= 1, busy: preparing === l.id }" :disabled="!!preparing" @click="start(l.id)">
              <span class="no bd-display">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="t">{{ l.title }}</span>
              <span class="st">
                <template v-if="preparing === l.id">阿博备课中…</template>
                <template v-else-if="l.status === 'failed'"><b class="bad">备课失败 · 重试</b></template>
                <template v-else-if="l.due"><b class="duetag">该复习了</b></template>
                <template v-else-if="l.progress >= 1">小问全学会了</template>
                <template v-else-if="l.progress > 0">小问学会 {{ Math.round(l.progress * 100) }}%</template>
                <template v-else>还没开始</template>
              </span>
              <span class="bd-meter"><i :style="{ width: `${Math.round(l.progress * 100)}%` }" /></span>
            </button>
          </li>
        </ol>
      </article>
    </main>

    <ImportDialog v-if="showImport" @close="showImport = false" @done="imported" />
  </div>
</template>

<style scoped>
.home { padding-bottom: 4rem; overflow-x: clip; }
.hero {
  display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); align-items: center; gap: 2rem;
  max-width: 1280px; margin: 0 auto; padding: clamp(1rem, 4vw, 3rem) clamp(1rem, 3vw, 2.4rem) clamp(2rem, 5vw, 4rem);
}
h1 { margin: 0; font-size: clamp(2.6rem, 5.8vw, 5.6rem); line-height: 1.22; }
h1 span { display: block; white-space: nowrap; }
h1 .l2 { padding-left: 0.6em; }
h1 em { font-style: normal; position: relative; display: inline-block; padding: 0 0.12em; z-index: 0; }
h1 em::before { content: ""; position: absolute; inset: 0.12em -0.06em 0.02em; z-index: -1; border: var(--bd-line); border-radius: 0.18em; box-shadow: var(--bd-shadow); }
h1 em.abo { color: #fff; transform: rotate(-2deg); }
h1 em.abo::before { background: var(--bd-abo); }
h1 em.xw { color: #fff; transform: rotate(1.5deg); }
h1 em.xw::before { background: var(--bd-xw); }
.lede { font-size: clamp(1rem, 1.5vw, 1.2rem); max-width: 30em; margin: 1.6rem 0 0; line-height: 1.75; font-weight: 500; }
.cta { display: flex; gap: 0.8rem; flex-wrap: wrap; margin-top: 1.8rem; }
.duo { position: relative; height: clamp(300px, 34vw, 460px); }
.pal { position: absolute; display: grid; justify-items: center; gap: 0.6rem; }
.abo-pal { right: 2%; top: 0; }
.xw-pal { left: 0; bottom: 0; }
.pal :deep(svg) { filter: drop-shadow(6px 6px 0 var(--bd-ink)); }
.tag-abo { background: var(--bd-abo-soft); transform: rotate(3deg); }
.tag-xw { background: var(--bd-xw-soft); }
.spark { position: absolute; width: 38px; height: 38px; }
.s1 { left: 44%; top: 8%; }
.s2 { right: 2%; bottom: 24%; transform: rotate(20deg); }

.due-strip {
  max-width: 1280px; margin: 0 auto 2rem; padding: 0 clamp(1rem, 3vw, 2.4rem);
  display: grid; grid-template-columns: minmax(220px, 0.8fr) minmax(0, 2fr); gap: 1.2rem; align-items: start;
}
.due-h h2 { margin: 0 0 0.3rem; font-size: 2rem; }
.due-h p { margin: 0 0 0.8rem; font-weight: 500; font-size: 0.92rem; }
.due-strip ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0.7rem; }
.due-strip button {
  width: 100%; height: 100%; text-align: left; display: grid; gap: 0.25rem; padding: 0.7rem 0.85rem; cursor: pointer; font: inherit; color: var(--bd-ink);
  background: var(--bd-paper); border: var(--bd-line); border-radius: var(--bd-r-sm); box-shadow: var(--bd-shadow-sm); transition: transform 0.12s var(--bd-ease), box-shadow 0.12s;
}
.due-strip button:hover { transform: translate(-2px, -2px); box-shadow: 5px 5px 0 var(--bd-ink); }
.due-strip button.over { box-shadow: 3px 3px 0 var(--bd-red); }
.due-strip b { font-size: 0.98rem; }
.due-strip span:not(.bd-meter) { font-size: 0.78rem; font-weight: 700; color: var(--bd-ink-2); }
.due-strip .bd-meter { width: 100%; height: 9px; }
.due-strip .bd-meter > i { background: var(--bd-sun); }
.due-strip small { font-size: 0.75rem; font-weight: 800; }
.due-strip .over small { color: #c42a1f; }
@media (max-width: 860px) { .due-strip { grid-template-columns: 1fr; } }
.shelf { max-width: 1280px; margin: 0 auto; padding: 0 clamp(1rem, 3vw, 2.4rem); }
.shelf-head { display: flex; align-items: center; gap: 1rem; border-top: var(--bd-line); padding-top: 1.4rem; margin-bottom: 1.2rem; }
.shelf-head h2 { margin: 0; font-size: clamp(1.8rem, 3.4vw, 2.6rem); }
.due { background: var(--bd-red); color: #fff; }
.err { color: var(--bd-red); font-weight: 700; }
.empty {
  width: 100%; display: grid; gap: 0.5rem; justify-items: center; padding: 3rem 1rem; cursor: pointer;
  border: 3px dashed var(--bd-ink); border-radius: var(--bd-r); background: rgba(255, 250, 240, 0.6); font: 600 1rem var(--font); color: var(--bd-ink);
  transition: background 0.15s;
}
.empty:hover { background: var(--bd-paper); }
.empty .bd-display { font-size: 2rem; }
.book {
  display: grid; grid-template-columns: 220px minmax(0, 1fr); margin-bottom: 1.4rem; background: var(--bd-paper);
  border: var(--bd-line); border-radius: var(--bd-r); box-shadow: var(--bd-shadow); overflow: hidden;
}
.spine {
  position: relative; background: var(--spine); color: #fff; padding: 1.1rem 1.2rem 1.2rem; border-right: var(--bd-line);
  display: flex; flex-direction: column; gap: 0.35rem;
  background-image: repeating-linear-gradient(90deg, transparent 0 16px, rgba(255, 255, 255, 0.12) 16px 18px);
}
.spine .smp { position: absolute; right: 0.6rem; bottom: 0.7rem; font: 800 0.68rem var(--font); background: var(--bd-paper); color: var(--bd-ink); border: 2px solid var(--bd-ink); padding: 0.1em 0.5em; border-radius: 999px; }
.note-sample { margin: -0.4rem 0 1rem; font-weight: 600; color: var(--bd-ink-2); }
.spine .subj { align-self: flex-start; font: 700 0.78rem var(--font); background: var(--bd-ink); padding: 0.2em 0.65em; border-radius: 999px; }
.spine b { font-size: 1.55rem; line-height: 1.15; text-shadow: 2px 2px 0 var(--bd-ink); }
.spine .meta { font-size: 0.82rem; font-weight: 600; opacity: 0.95; margin-top: auto; }
.del { position: absolute; right: 0.6rem; top: 0.6rem; border: 0; background: rgba(29, 26, 43, 0.25); color: #fff; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; opacity: 0; transition: opacity 0.15s; }
.book:hover .del, .del:focus-visible { opacity: 1; }
.lessons { list-style: none; margin: 0; padding: 0.9rem; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 0.75rem; align-content: start; }
.lesson {
  width: 100%; height: 100%; text-align: left; display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto auto; column-gap: 0.7rem; row-gap: 0.2rem;
  padding: 0.75rem 0.9rem 0.85rem; border: var(--bd-line-thin); border-radius: var(--bd-r-sm); background: #fff; cursor: pointer; color: var(--bd-ink);
  font: inherit; transition: transform 0.12s var(--bd-ease), box-shadow 0.12s var(--bd-ease);
}
.lesson:hover:not(:disabled) { transform: translate(-2px, -2px); box-shadow: 4px 4px 0 var(--bd-ink); }
.lesson:disabled { cursor: wait; }
.lesson.busy { background: var(--bd-sun-2); }
.no { grid-row: 1 / 4; font-size: 2.1rem; color: var(--spine); -webkit-text-stroke: 1.5px var(--bd-ink); line-height: 1; }
.t { font-weight: 700; font-size: 1.02rem; line-height: 1.3; }
.st { font-size: 0.8rem; color: var(--bd-ink-2); font-weight: 600; }
.lesson .bd-meter { width: 100%; height: 10px; }
.lesson.done .bd-meter > i { background: var(--bd-sun); }
.bad { color: var(--bd-red); }
.duetag { color: #fff; background: var(--bd-red); padding: 0.05em 0.5em; border-radius: 999px; }

@media (max-width: 860px) {
  .hero { grid-template-columns: 1fr; }
  .duo { height: 230px; order: -1; }
  .pal :deep(svg) { width: 130px; height: 130px; }
  h1 { font-size: clamp(2.4rem, 11vw, 4rem); }
  h1 .l2 { padding-left: 0; }
  .book { grid-template-columns: 1fr; }
  .spine { border-right: 0; border-bottom: var(--bd-line); flex-direction: row; flex-wrap: wrap; align-items: baseline; gap: 0.6rem; }
  .spine .meta { margin-top: 0; }
  .del { opacity: 1; }
}
</style>
