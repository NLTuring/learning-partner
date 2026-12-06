<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MEM_KIND_LABEL, type MemEvent, type MemoryOverview, type WeeklyReply } from '@shared/memory'
import { buddy } from '../buddyApi'
import BuddyBar from '../components/BuddyBar.vue'
import BuddyFace from '../components/BuddyFace.vue'
import ForgetCurve from '../components/ForgetCurve.vue'
import Icon from '../components/Icon.vue'

/**
 * 记忆中心：把小问和阿博"记住了什么、怎么记住、什么时候会忘"摊开给你看。
 * 数据全部来自服务端的记忆系统，页面只负责画出来。
 */
const router = useRouter()
const m = ref<MemoryOverview | null>(null)
const w = ref<WeeklyReply | null>(null)
const error = ref('')
const filter = ref<'all' | 'xiaowen' | 'abo'>('all')

const timeline = computed(() => (m.value?.timeline ?? []).filter((e) => filter.value === 'all' || e.who === filter.value))
const forecastMax = computed(() => Math.max(1, ...(m.value?.forecast ?? []).map((f) => Math.max(f.none, f.reviewed))))

const TONE: Partial<Record<MemEvent['kind'], 'good' | 'bad' | 'warn'>> = {
  learned: 'good', fixed: 'good', consolidated: 'good', quiz_right: 'good', self_right: 'good', reviewed: 'good',
  misled: 'bad', forgot: 'bad', quiz_wrong: 'bad', self_wrong: 'bad', vague: 'warn', prompted: 'warn', asked: 'warn',
}
function ago(t: number) {
  const d = (m.value?.now ?? Date.now()) - t
  if (d < 60000) return '刚刚'
  if (d < 3600000) return `${Math.round(d / 60000)} 分钟前`
  if (d < 86400000) return `${Math.round(d / 3600000)} 小时前`
  return `${Math.round(d / 86400000)} 天前`
}
function until(t: number) {
  const d = t - (m.value?.now ?? Date.now())
  if (d <= 0) return '已经忘了'
  if (d < 3600000) return `${Math.max(1, Math.round(d / 60000))} 分钟后忘`
  if (d < 86400000) return `${Math.round(d / 3600000)} 小时后忘`
  return `${(d / 86400000).toFixed(1)} 天后忘`
}

onMounted(async () => {
  try {
    ;[m.value, w.value] = await Promise.all([buddy.memory(), buddy.weekly()])
  } catch (e) {
    error.value = (e as Error).message
  }
})
</script>

<template>
  <div class="bd mem">
    <BuddyBar />
    <main class="wrap">
      <header class="head">
        <h1 class="bd-display">记忆中心</h1>
        <p>小问只记得你教给他的东西，也会慢慢忘；阿博记着你在哪里卡过。这里是他们脑子里的全部记录。</p>
      </header>
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <p v-if="!m && !error">正在读取记忆……</p>

      <template v-if="m">
        <!-- 三类记忆 -->
        <section class="tiers" aria-label="三类记忆">
          <article class="tier work">
            <span class="k">工作记忆</span>
            <h2 class="bd-display">正在想的</h2>
            <p class="d">这一节课最近几句话。小问和阿博回话时就看这几句，就像你上课时脑子里装着的那几句。</p>
            <p v-if="m.working.lessonTitle" class="sub">《{{ m.working.lessonTitle }}》</p>
            <ol class="wk">
              <li v-for="(t, i) in m.working.turns" :key="i" :class="t.who"><b>{{ { user: '我', xiaowen: '小问', abo: '阿博' }[t.who] }}</b>{{ t.text }}</li>
              <li v-if="!m.working.turns.length" class="none">还没开始上课。</li>
            </ol>
          </article>
          <article class="tier epi">
            <span class="k">情景记忆</span>
            <h2 class="bd-display">发生过什么</h2>
            <p class="d">什么时候、哪一课、因为你哪句话，小问学会了、讲通了、被带偏了或者忘了。</p>
            <p class="big"><b class="bd-display">{{ m.episodic.total }}</b> 条<span>这周新增 {{ m.episodic.week }} 条</span></p>
          </article>
          <article class="tier sem">
            <span class="k">语义记忆</span>
            <h2 class="bd-display">知道些什么</h2>
            <p class="d">小问脑子里一条条的认识（对的、错的、模糊的），和阿博对"你懂多少"的估计。</p>
            <ul class="nums">
              <li class="ok"><b class="bd-display">{{ m.semantic.right }}</b>懂了</li>
              <li class="no"><b class="bd-display">{{ m.semantic.wrong }}</b>想错了</li>
              <li class="mid"><b class="bd-display">{{ m.semantic.vague }}</b>模糊</li>
              <li class="fade"><b class="bd-display">{{ m.semantic.fading }}</b>快忘了</li>
            </ul>
            <p class="sub">涉及 {{ m.semantic.lessons }} 课 · 阿博记着你 {{ m.learner.tracked }} 个知识点的掌握情况</p>
          </article>
        </section>

        <div class="grid">
          <!-- 遗忘曲线 -->
          <section class="bd-card panel curve">
            <header><h2 class="bd-display">遗忘曲线</h2><span class="tag">按艾宾浩斯遗忘规律推算</span></header>
            <p class="hint">每条线是小问的一条认识，不复习的话会这样往下掉。复习过、睡觉巩固过的掉得慢。</p>
            <ForgetCurve v-if="m.curves.length" :series="m.curves" />
            <p v-else class="none">先教小问几句，这里就会出现他的记忆曲线。</p>
            <div v-if="m.forecast.some((f) => f.none || f.reviewed)" class="fc">
              <h3>一周后还记得几条</h3>
              <div class="bars">
                <div v-for="f in m.forecast" :key="f.day" class="col">
                  <span class="b re" :style="{ height: `${(f.reviewed / forecastMax) * 100}%` }" :title="`按提醒复习：${f.reviewed} 条`" />
                  <span class="b no" :style="{ height: `${(f.none / forecastMax) * 100}%` }" :title="`不复习：${f.none} 条`" />
                  <small>{{ f.day === 0 ? '今天' : `${f.day}天` }}</small>
                </div>
              </div>
              <p class="legend"><i class="re" />按提醒复习 <i class="no" />不复习</p>
            </div>
          </section>

          <!-- 复习队列 -->
          <section class="bd-card panel queue">
            <header><h2 class="bd-display">该复习了</h2><span class="tag">{{ m.queue.length }} 条</span></header>
            <p class="hint">小问快要忘了的。回到那一课，他会主动来问你。</p>
            <ol class="q">
              <li v-for="q in m.queue" :key="q.lessonId + q.edge" :class="{ over: q.overdue }">
                <button @click="router.push(`/study/${q.lessonId}`)">
                  <span class="t">{{ q.text }}</span>
                  <span class="meta">{{ q.bookTitle }} · {{ q.lessonTitle }}</span>
                  <span class="bd-meter"><i :style="{ width: `${Math.round(q.recall * 100)}%` }" /></span>
                  <span class="when">{{ until(q.forgetAt) }} · 还记得 {{ Math.round(q.recall * 100) }}%</span>
                </button>
              </li>
              <li v-if="!m.queue.length" class="none">现在没有快忘的，过两天再来看看。</li>
            </ol>
            <template v-if="m.learner.weak.length">
              <h3>阿博记下的薄弱点</h3>
              <ul class="weak">
                <li v-for="x in m.learner.weak" :key="x.lessonId + x.edge"><b>{{ x.text }}</b><small>{{ x.lessonTitle }}<template v-if="x.lastStuck"> · 上次卡在"{{ x.lastStuck.slice(0, 24) }}"</template></small></li>
              </ul>
            </template>
          </section>
        </div>

        <!-- 学习周报 -->
        <section v-if="w" class="bd-card panel weekly" :class="{ locked: w.locked }">
          <header><h2 class="bd-display">这周的学习周报</h2><span class="tag pro">学习版</span></header>
          <template v-if="!w.locked">
            <p class="sum">{{ w.report.summary }}</p>
            <ul class="wk-n">
              <li><b class="bd-display">{{ w.report.counts.learned + w.report.counts.fixed }}</b>教会小问</li>
              <li><b class="bd-display">{{ w.report.counts.fixed }}</b>讲通错误想法</li>
              <li><b class="bd-display">{{ w.report.counts.forgot }}</b>已经忘了</li>
              <li><b class="bd-display">{{ w.report.quiz.count ? `${Math.round((w.report.quiz.right / w.report.quiz.count) * 100)}%` : '—' }}</b>答题正确率</li>
            </ul>
            <div v-if="w.report.next.length" class="next">
              <h3>下周先复习</h3>
              <ol><li v-for="n in w.report.next" :key="n.lessonId + n.edge">{{ n.text }}<small>{{ n.lessonTitle }}</small></li></ol>
            </div>
          </template>
          <template v-else>
            <p class="sum">这周小问学会了 <b>{{ w.preview.learned }}</b> 条、讲通了 <b>{{ w.preview.fixed }}</b> 个错误想法，<b>{{ w.preview.forgot }}</b> 条已经忘了。完整周报会告诉你哪些课进步最大、哪些地方反复讲错、下周按什么顺序复习。</p>
            <RouterLink to="/pricing" class="bd-btn ink"><Icon name="star" :stroke="2.4" /> 升级学习版，看完整周报</RouterLink>
          </template>
        </section>

        <!-- 记忆时间线 -->
        <section class="bd-card panel tl">
          <header>
            <h2 class="bd-display">记忆时间线</h2>
            <div class="seg" role="radiogroup" aria-label="看谁的记忆">
              <button v-for="f in ([['all', '全部'], ['xiaowen', '小问学到的'], ['abo', '阿博记下的']] as const)" :key="f[0]" role="radio" :aria-checked="filter === f[0]" :class="{ on: filter === f[0] }" @click="filter = f[0]">{{ f[1] }}</button>
            </div>
          </header>
          <ol class="events">
            <li v-for="(e, i) in timeline" :key="i" :class="[TONE[e.kind], e.who]">
              <span class="av"><BuddyFace :who="e.who" :size="28" /></span>
              <div>
                <p class="l1"><b class="kind">{{ MEM_KIND_LABEL[e.kind] }}</b><span class="txt">{{ e.text }}</span></p>
                <p class="l2">{{ ago(e.at) }} · {{ e.lessonTitle }}<template v-if="e.derived"> · 按遗忘曲线推算</template></p>
                <p v-if="e.quote" class="q">你说：「{{ e.quote }}」</p>
              </div>
            </li>
            <li v-if="!timeline.length" class="none">还没有记录。</li>
          </ol>
        </section>
      </template>
    </main>
  </div>
</template>

<style scoped>
.mem { padding-bottom: 4rem; }
.wrap { max-width: 1240px; margin: 0 auto; padding: 0 clamp(1rem, 3vw, 2.4rem); }
.head h1 { margin: 0.4rem 0 0.3rem; font-size: clamp(2.2rem, 5vw, 3.6rem); }
.head p { margin: 0 0 1.4rem; max-width: 42em; font-weight: 500; }
.err { color: #c42a1f; font-weight: 800; }
.none { color: var(--bd-ink-2); font-weight: 500; }

.tiers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin-bottom: 1.2rem; }
.tier { position: relative; border: var(--bd-line); border-radius: var(--bd-r); padding: 1rem 1.1rem 1.1rem; box-shadow: var(--bd-shadow); background: var(--bd-paper); }
.tier .k { display: inline-block; font: 800 0.75rem var(--font); padding: 0.15em 0.7em; border-radius: 999px; border: 2px solid var(--bd-ink); }
.tier h2 { margin: 0.4rem 0 0.2rem; font-size: 1.7rem; }
.tier .d { margin: 0 0 0.6rem; font-size: 0.85rem; color: var(--bd-ink-2); font-weight: 500; }
.tier .sub { margin: 0.4rem 0 0; font-size: 0.8rem; font-weight: 700; color: var(--bd-ink-2); }
.work .k { background: var(--bd-sun); }
.epi .k { background: var(--bd-xw); color: #fff; }
.sem .k { background: var(--bd-abo); color: #fff; }
.wk { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.25rem; font-size: 0.82rem; max-height: 9.5em; overflow: hidden; }
.wk li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wk b { margin-right: 0.35em; }
.wk .xiaowen b { color: #b8480c; } .wk .abo b { color: #1f45c2; }
.big { margin: 0.2rem 0 0; font-weight: 800; }
.big b { font-size: 3.4rem; line-height: 1; margin-right: 0.15em; }
.big span { display: block; font-size: 0.82rem; color: var(--bd-ink-2); font-weight: 700; }
.nums { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.4rem; }
.nums li { display: grid; justify-items: center; font-size: 0.75rem; font-weight: 800; border: var(--bd-line-thin); border-radius: 12px; padding: 0.3rem 0.2rem; background: #fff; }
.nums b { font-size: 1.8rem; line-height: 1.05; }
.nums .ok b { color: #0f7f52; } .nums .no b { color: #c42a1f; } .nums .mid b { color: var(--bd-ink-2); } .nums .fade b { color: #9a7400; }

.grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 1rem; margin-bottom: 1.2rem; }
.panel { padding: 1rem 1.2rem 1.2rem; }
.panel header { display: flex; align-items: center; gap: 0.7rem; flex-wrap: wrap; margin-bottom: 0.3rem; }
.panel h2 { margin: 0; font-size: 1.6rem; }
.panel h3 { margin: 1rem 0 0.4rem; font-size: 1rem; }
.tag { font: 800 0.72rem var(--font); padding: 0.15em 0.65em; border-radius: 999px; background: var(--bd-sun-2); border: 2px solid var(--bd-ink); }
.tag.pro { background: var(--bd-ink); color: var(--bd-sun); }
.hint { margin: 0 0 0.7rem; font-size: 0.85rem; color: var(--bd-ink-2); font-weight: 500; }

.fc .bars { display: grid; grid-template-columns: repeat(8, 1fr); align-items: end; gap: 0.4rem; height: 110px; padding: 0 0.2rem; border-bottom: 2px solid var(--bd-ink); }
.col { position: relative; height: 100%; display: flex; align-items: flex-end; justify-content: center; gap: 3px; }
.col small { position: absolute; bottom: -1.35rem; font-size: 0.72rem; font-weight: 700; color: var(--bd-ink-2); }
.b { width: 40%; border: 2px solid var(--bd-ink); border-bottom: 0; border-radius: 5px 5px 0 0; min-height: 2px; transition: height 0.6s var(--bd-ease); }
.b.re { background: var(--bd-mint); } .b.no { background: #e7e2f2; }
.legend { margin: 1.7rem 0 0; font-size: 0.78rem; font-weight: 700; display: flex; align-items: center; gap: 0.4rem; }
.legend i { width: 12px; height: 12px; border: 2px solid var(--bd-ink); border-radius: 3px; display: inline-block; margin-left: 0.4rem; }
.legend i.re { background: var(--bd-mint); } .legend i.no { background: #e7e2f2; }

.q, .weak, .events, .next ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
.q button {
  width: 100%; text-align: left; display: grid; gap: 0.2rem; padding: 0.6rem 0.75rem; cursor: pointer; font: inherit; color: var(--bd-ink);
  border: var(--bd-line-thin); border-radius: var(--bd-r-sm); background: #fff; transition: transform 0.12s var(--bd-ease), box-shadow 0.12s;
}
.q button:hover { transform: translate(-2px, -2px); box-shadow: 3px 3px 0 var(--bd-ink); }
.q .over button { background: #fff0ed; border-color: var(--bd-red); }
.q .t { font-weight: 800; }
.q .meta, .q .when { font-size: 0.75rem; font-weight: 700; color: var(--bd-ink-2); }
.q .over .when { color: #c42a1f; }
.q .bd-meter { width: 100%; height: 9px; }
.q .bd-meter > i { background: var(--bd-sun); }
.weak li { display: grid; gap: 0.1rem; border-left: 4px solid var(--bd-red); padding-left: 0.6rem; }
.weak b { font-size: 0.9rem; }
.weak small { font-size: 0.75rem; color: var(--bd-ink-2); font-weight: 600; }

.weekly { margin-bottom: 1.2rem; background: var(--bd-sun-2); }
.weekly.locked { background: repeating-linear-gradient(-45deg, var(--bd-paper) 0 14px, #fff4cc 14px 28px); }
.sum { margin: 0.3rem 0 0.8rem; font-weight: 600; line-height: 1.7; max-width: 52em; }
.wk-n { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.6rem; }
.wk-n li { display: grid; font-size: 0.8rem; font-weight: 800; background: #fff; border: var(--bd-line-thin); border-radius: 14px; padding: 0.5rem 0.7rem; }
.wk-n b { font-size: 2.2rem; line-height: 1.05; }
.next li { display: flex; gap: 0.6rem; align-items: baseline; font-weight: 700; }
.next small { color: var(--bd-ink-2); }

.seg { margin-left: auto; display: flex; border: var(--bd-line-thin); border-radius: 999px; overflow: hidden; background: #fff; }
.seg button { border: 0; background: none; padding: 0.35em 0.9em; font: 700 0.8rem var(--font); cursor: pointer; color: var(--bd-ink); }
.seg button.on { background: var(--bd-ink); color: var(--bd-sun); }
.events li { display: grid; grid-template-columns: auto 1fr; gap: 0.7rem; padding: 0.55rem 0.2rem; border-bottom: 1px dashed rgba(29, 26, 43, 0.2); }
.events .av { padding-top: 0.15rem; }
.events p { margin: 0; }
.l1 { display: flex; gap: 0.5rem; align-items: baseline; flex-wrap: wrap; }
.kind { flex: none; font-size: 0.75rem; padding: 0.1em 0.6em; border-radius: 999px; border: 2px solid var(--bd-ink); background: #fff; }
.good .kind { background: var(--bd-mint); color: #fff; }
.bad .kind { background: var(--bd-red); color: #fff; }
.warn .kind { background: var(--bd-sun); }
.txt { font-weight: 700; }
.l2 { font-size: 0.75rem; color: var(--bd-ink-2); font-weight: 600; margin-top: 0.1rem !important; }
.events .q { font-size: 0.82rem; color: #1f45c2; font-weight: 600; margin-top: 0.15rem !important; }

@media (max-width: 960px) {
  .tiers, .grid { grid-template-columns: 1fr; }
  .wk-n { grid-template-columns: repeat(2, 1fr); }
}
</style>
