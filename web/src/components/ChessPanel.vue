<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { HOME, SEAT_LABEL, SEATS, type ChessQuestion, type ChessReply, type ChessStep, type ChessView, type Seat } from '@shared/chess'
import { buddy } from '../buddyApi'
import type { DeskScene } from '../three/desk'
import BuddyFace from './BuddyFace.vue'
import Icon from './Icon.vue'

/**
 * 三人知识飞行棋的操作面板，叠在 3D 教室上。
 * 服务端一次返回一串步骤（掷骰子、移动、答题……），这里按顺序播给 3D 棋盘看，播完再让我操作。
 */
const props = defineProps<{ lessonId: string; desk: DeskScene | null }>()
const emit = defineEmits<{ close: []; say: [who: 'xiaowen' | 'abo', text: string] }>()

const game = ref<ChessView | null>(null)
const playing = ref(false)
const error = ref('')
const log = ref<{ who: Seat; text: string; tone?: 'good' | 'bad' }[]>([])
const asking = ref<{ who: Seat; question: ChessQuestion } | null>(null)
const reveal = ref<{ who: Seat; choice: string; correct: boolean; right: string; because: string } | null>(null)
const lastRoll = ref<{ who: Seat; value: number } | null>(null)

const myTurn = computed(() => !!game.value && !game.value.winner && game.value.turn === 'user' && !game.value.pending && !playing.value)
const progress = (pos: number) => Math.max(0, Math.round(((pos + 1) / (HOME + 1)) * 100))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.min(ms, 60) : ms))

function note(who: Seat, text: string, tone?: 'good' | 'bad') {
  log.value.unshift({ who, text, tone })
  if (log.value.length > 30) log.value.length = 30
}

/** 按顺序把服务端的步骤播出来：骰子转、飞机跳、角色说话。 */
async function play(r: ChessReply) {
  playing.value = true
  for (const st of r.steps) {
    const d = props.desk
    switch (st.kind) {
      case 'turn':
        reveal.value = null
        break
      case 'roll':
        lastRoll.value = { who: st.who, value: st.value }
        await d?.rollDice(st.value)
        note(st.who, `掷出 ${st.value}`)
        break
      case 'stay':
        note(st.who, '没掷到 5 或 6，还不能起飞')
        await sleep(350)
        break
      case 'takeoff':
        await d?.movePlane(st.who, [0])
        note(st.who, '起飞！', 'good')
        break
      case 'move':
        await d?.movePlane(st.who, st.path)
        break
      case 'jump':
        await d?.movePlane(st.who, [st.to])
        note(st.who, '踩到自己的颜色，往前跳', 'good')
        break
      case 'hit':
        d?.bump(st.victim)
        await d?.movePlane(st.victim, [-1])
        note(st.who, `把${SEAT_LABEL[st.victim]}撞回了基地`, 'good')
        if (st.victim !== 'user') emit('say', st.victim, st.victim === 'xiaowen' ? '哎呀，我的飞机被撞回去了！' : '被撞回去了，没关系，重新来。')
        break
      case 'ask':
        asking.value = { who: st.who, question: st.question }
        if (st.who !== 'user') {
          emit('say', st.who, st.who === 'xiaowen' ? `题目来了：${st.question.q} 让我想想……` : `我来答：${st.question.q}`)
          await sleep(1100)
        }
        break
      case 'answer':
        reveal.value = { who: st.who, choice: st.choice, correct: st.correct, right: st.right, because: st.because }
        if (game.value) {
          // 进度卡上的"答对几题"跟着动画一起变，不用等整串步骤播完
          const stt = game.value.stats[st.who]
          game.value.stats[st.who] = { asked: Math.max(stt.asked, r.game.stats[st.who].asked), right: stt.right + (st.correct ? 1 : 0) }
        }
        note(st.who, st.correct ? `答对了，再飞 2 格` : `答错了，退回原位`, st.correct ? 'good' : 'bad')
        if (st.who === 'xiaowen') emit('say', 'xiaowen', st.correct ? `我选「${st.choice}」！这个你教过我。` : st.choice === '不会' ? '这题我不会……你还没教过我这个。' : `我选「${st.choice}」……啊，错了？`)
        if (st.who === 'abo') emit('say', 'abo', st.correct ? `答案是「${st.choice}」。` : `我选「${st.choice}」……失误了。`)
        await sleep(st.who === 'user' ? 900 : 1500)
        asking.value = null
        break
      case 'bonus':
        await d?.movePlane(st.who, st.path)
        break
      case 'back':
        await d?.movePlane(st.who, [st.to])
        break
      case 'finish':
        note(st.who, '飞到终点，赢了！', 'good')
        if (st.who !== 'user') emit('say', st.who, st.who === 'xiaowen' ? '我赢啦！都是你教得好！' : '我先到了。下一盘你一定行。')
        break
    }
  }
  game.value = r.game
  asking.value = r.game.pending ? { who: 'user', question: r.game.pending } : asking.value
  // 播完以服务端的位置为准，防止动画和状态对不上
  props.desk?.placePlanes(r.game.planes)
  playing.value = false
}

async function call(fn: () => Promise<ChessReply>) {
  error.value = ''
  try {
    await play(await fn())
  } catch (e) {
    error.value = (e as Error).message
    playing.value = false
  }
}
const roll = () => myTurn.value && call(() => buddy.chessRoll(game.value!.id))
function answer(choice: string) {
  if (!game.value?.pending || playing.value) return
  call(() => buddy.chessAnswer(game.value!.id, choice))
}
async function restart() {
  log.value = []
  reveal.value = null
  asking.value = null
  lastRoll.value = null
  await call(async () => {
    const r = await buddy.chessStart(props.lessonId)
    props.desk?.placePlanes(r.game.planes)
    return r
  })
}

onMounted(async () => {
  props.desk?.setChess(true)
  try {
    const r = await buddy.chessGet(props.lessonId)
    if (r.game && !r.game.winner) {
      game.value = r.game
      props.desk?.placePlanes(r.game.planes)
      if (r.game.pending) asking.value = { who: 'user', question: r.game.pending }
    } else await restart()
  } catch (e) {
    error.value = (e as Error).message
  }
})
function close() {
  props.desk?.setChess(false)
  emit('close')
}
defineExpose({ close })
</script>

<template>
  <div class="chess">
    <!-- 左上：三人进度 -->
    <ol v-if="game" class="seats" aria-label="三人进度">
      <li v-for="s in SEATS" :key="s" :class="[s, { now: game.turn === s && !game.winner, win: game.winner === s }]">
        <span class="av">
          <BuddyFace v-if="s !== 'user'" :who="s" :size="30" />
          <b v-else>我</b>
        </span>
        <span class="nm">{{ SEAT_LABEL[s] }}</span>
        <span class="bd-meter"><i :style="{ width: `${progress(game.planes[s])}%` }" /></span>
        <span class="acc">答对 {{ game.stats[s].right }}/{{ game.stats[s].asked }}</span>
      </li>
    </ol>

    <!-- 题目卡 -->
    <Transition name="q">
      <div v-if="asking" class="qcard" :class="asking.who" role="dialog" aria-live="polite" :aria-label="`${SEAT_LABEL[asking.who]}答题`">
        <span class="who">{{ asking.who === 'user' ? '轮到你答题' : `${SEAT_LABEL[asking.who]}在答题` }}</span>
        <p class="q">{{ asking.question.q }}</p>
        <div class="opts">
          <button v-for="o in asking.question.options" :key="o" class="opt"
            :disabled="asking.who !== 'user' || playing || !game?.pending"
            :class="{ picked: reveal?.choice === o, right: reveal && reveal.right === o, wrong: reveal && reveal.choice === o && !reveal.correct }"
            @click="answer(o)">{{ o }}</button>
        </div>
        <p v-if="reveal" class="why" :class="reveal.correct ? 'ok' : 'no'">
          <b>{{ reveal.correct ? '答对了' : '答错了' }}</b>{{ reveal.correct ? '，再往前飞 2 格。' : `，正确答案是「${reveal.right}」，退回原位。` }}
          <span v-if="reveal.who !== 'user'">{{ reveal.because }}</span>
        </p>
      </div>
    </Transition>

    <!-- 右侧：记录 -->
    <aside class="log" aria-label="棋局记录">
      <h3>棋局记录</h3>
      <ol>
        <li v-for="(l, i) in log" :key="i" :class="[l.who, l.tone]"><b>{{ SEAT_LABEL[l.who] }}</b>{{ l.text }}</li>
        <li v-if="!log.length" class="none">掷到 5 或 6 起飞；停在 ? 格要答题，答对多飞 2 格，答错退回。</li>
      </ol>
    </aside>

    <!-- 底部：掷骰子 -->
    <div class="bar">
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <template v-if="game?.winner">
        <p class="result bd-display">{{ game.winner === 'user' ? '你赢了！' : `${SEAT_LABEL[game.winner]}先到了` }}</p>
        <button class="bd-btn ink big" @click="restart"><Icon name="refresh" :stroke="2.4" /> 再来一盘</button>
      </template>
      <template v-else>
        <span v-if="lastRoll" class="last">{{ SEAT_LABEL[lastRoll.who] }}掷出 <b class="bd-display">{{ lastRoll.value }}</b></span>
        <button class="bd-btn xw big roll" :disabled="!myTurn" @click="roll">
          <Icon name="target" :stroke="2.4" />
          {{ playing ? '走棋中…' : game?.pending ? '先答题' : game?.turn !== 'user' ? '等他们走' : '掷骰子' }}
        </button>
      </template>
      <button class="bd-btn sq" @click="close">回到教室</button>
    </div>
  </div>
</template>

<style scoped>
.chess { position: absolute; inset: 0; z-index: 9; pointer-events: none; }
.chess > * { pointer-events: auto; }

.seats { position: absolute; left: 0.8rem; bottom: 0.9rem; list-style: none; margin: 0; padding: 0; display: grid; gap: 0.4rem; width: 230px; }
.seats li {
  display: grid; grid-template-columns: auto auto 1fr; grid-template-rows: auto auto; column-gap: 0.5rem; align-items: center;
  padding: 0.35rem 0.7rem 0.4rem 0.35rem; background: var(--bd-paper); border: var(--bd-line-thin); border-radius: 14px; box-shadow: 2px 2px 0 var(--bd-ink);
  transition: transform 0.15s var(--bd-ease), box-shadow 0.15s;
}
.seats li.now { transform: translateX(6px); box-shadow: 4px 4px 0 var(--bd-ink); }
.seats li { background: rgba(255, 250, 240, 0.96); }
.seats li.user.now { background: #e8e5f5; }
.seats li.xiaowen.now { background: var(--bd-xw-soft); }
.seats li.abo.now { background: var(--bd-abo-soft); }
.seats li.win { background: var(--bd-sun); }
.av { grid-row: 1 / 3; width: 34px; height: 34px; display: grid; place-items: center; }
.av b { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 50%; background: var(--bd-ink); color: var(--bd-sun); font-weight: 900; border: 2px solid var(--bd-ink); }
.nm { font-weight: 800; font-size: 0.9rem; }
.seats .bd-meter { height: 9px; width: 100%; }
.seats .user .bd-meter > i { background: var(--bd-ink); }
.seats .xiaowen .bd-meter > i { background: var(--bd-xw); }
.seats .abo .bd-meter > i { background: var(--bd-abo); }
.acc { grid-column: 2 / 4; font-size: 0.72rem; font-weight: 700; color: var(--bd-ink-2); }

.qcard {
  position: absolute; left: 50%; top: 0.8rem; translate: -50% 0; width: min(520px, calc(100% - 520px)); min-width: 300px;
  background: var(--bd-paper); border: var(--bd-line); border-radius: 20px; box-shadow: var(--bd-shadow); padding: 0.8rem 1rem 0.9rem;
}
.qcard.user { box-shadow: 6px 6px 0 var(--bd-ink); }
.qcard.xiaowen { box-shadow: 6px 6px 0 var(--bd-xw); }
.qcard.abo { box-shadow: 6px 6px 0 var(--bd-abo); }
.qcard .who { display: inline-block; font: 800 0.75rem var(--font); padding: 0.1em 0.7em; border-radius: 999px; background: var(--bd-ink); color: var(--bd-sun); }
.qcard.xiaowen .who { background: var(--bd-xw); color: #fff; }
.qcard.abo .who { background: var(--bd-abo); color: #fff; }
.q { margin: 0.45rem 0 0.6rem; font-weight: 800; font-size: clamp(1.02rem, 1.5vw, 1.2rem); line-height: 1.45; }
.opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 0.45rem; }
.opt {
  padding: 0.55rem 0.7rem; border: var(--bd-line-thin); border-radius: 12px; background: #fff; font: 700 0.98rem var(--font); color: var(--bd-ink);
  cursor: pointer; box-shadow: 2px 2px 0 var(--bd-ink); transition: transform 0.1s var(--bd-ease), box-shadow 0.1s, background 0.15s;
}
.opt:hover:not(:disabled) { transform: translate(-1px, -1px); box-shadow: 3px 3px 0 var(--bd-ink); background: var(--bd-sun-2); }
.opt:disabled { cursor: default; }
.opt.picked { background: var(--bd-sun); }
.opt.right { background: var(--bd-mint); color: #fff; }
.opt.wrong { background: var(--bd-red); color: #fff; }
.why { margin: 0.55rem 0 0; font-size: 0.88rem; font-weight: 600; }
.why.ok b { color: #0f7f52; }
.why.no b { color: #c42a1f; }
.why span { display: block; color: var(--bd-ink-2); margin-top: 0.1rem; }
.q-enter-active { transition: transform 0.24s var(--bd-ease), opacity 0.2s; }
.q-leave-active { transition: opacity 0.18s; }
.q-enter-from { transform: translateY(-10px); opacity: 0; }
.q-leave-to { opacity: 0; }

.log { position: absolute; right: 0.8rem; bottom: 0.9rem; max-height: 240px; width: 230px; display: flex; flex-direction: column; background: rgba(255, 250, 240, 0.94); border: var(--bd-line-thin); border-radius: 14px; overflow: hidden; }
.log h3 { margin: 0; padding: 0.45rem 0.8rem; font: 800 0.85rem var(--font); border-bottom: var(--bd-line-thin); background: var(--bd-sun-2); }
.log ol { list-style: none; margin: 0; padding: 0.5rem 0.7rem; overflow-y: auto; display: grid; gap: 0.3rem; align-content: start; font-size: 0.82rem; font-weight: 600; }
.log li b { margin-right: 0.35em; }
.log .user b { color: var(--bd-ink); }
.log .xiaowen b { color: #b8480c; }
.log .abo b { color: #1f45c2; }
.log .good { color: #0f7f52; }
.log .bad { color: #c42a1f; }
.log .none { color: var(--bd-ink-2); font-weight: 500; }

.bar { position: absolute; left: 50%; bottom: 0.9rem; translate: -50% 0; display: flex; align-items: center; gap: 0.7rem; flex-wrap: wrap; justify-content: center; }
.last { font-weight: 800; background: var(--bd-paper); border: var(--bd-line-thin); border-radius: 999px; padding: 0.25rem 0.8rem; }
.last b { font-size: 1.4rem; margin-left: 0.2em; }
.roll { min-width: 170px; }
.result { margin: 0; font-size: 1.8rem; background: var(--bd-sun); border: var(--bd-line); border-radius: 999px; padding: 0.1rem 1rem; box-shadow: var(--bd-shadow-sm); }
.err { margin: 0; color: #fff; background: var(--bd-red); border-radius: 999px; padding: 0.2rem 0.8rem; font-weight: 800; }

@media (max-width: 1000px) {
  .log { display: none; }
  .qcard { width: calc(100% - 1.6rem); min-width: 0; top: auto; bottom: 4.6rem; }
  .seats { bottom: auto; top: 0.8rem; }
}
@media (max-width: 600px) {
  .seats { width: auto; right: 0.6rem; left: 0.6rem; top: 0.6rem; bottom: auto; grid-template-columns: repeat(3, 1fr); gap: 0.3rem; }
  .seats li { grid-template-columns: auto 1fr; padding: 0.25rem 0.4rem; }
  .seats li.now { transform: translateY(3px); }
  .av { width: 26px; height: 26px; }
  .av :deep(svg) { width: 24px; height: 24px; }
  .av b { width: 24px; height: 24px; font-size: 0.75rem; }
  .nm { font-size: 0.78rem; }
  .seats .bd-meter { grid-column: 1 / 3; }
  .acc { display: none; }
  .bar .bd-btn.big { font-size: 1rem; padding: 0.6em 1.1em; }
  .roll { min-width: 0; }
  .last { display: none; }
}
</style>
