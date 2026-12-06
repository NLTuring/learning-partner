<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { ModelCheck, SolveModel } from '@shared/abo'
import { evaluate, fmtNum, parse, substitute } from '@shared/expr'
import Icon from './Icon.vue'

/**
 * 可以调参数的解题模型。左边拖滑块改已知量，中间每一步的公式、代入、结果跟着变，
 * 右边是"所求量随某个已知量变化"的曲线，圆点标出现在这组数据在曲线上的位置。
 * "固定这条线"会把当前曲线留作参照，再改别的参数，就能看出那个参数对整条曲线的影响。
 */
const props = defineProps<{ model: SolveModel }>()
const m = computed(() => props.model)

const values = reactive<Record<string, number>>({})
function reset() {
  for (const p of m.value.params) values[p.key] = p.value
}
reset()
watch(() => props.model.id, () => {
  for (const k of Object.keys(values)) delete values[k]
  reset()
  plotIdx.value = 0
  pinned.value = null
})

const asts = computed(() => m.value.steps.map((s) => { try { return parse(s.expr) } catch { return null } }))
function run(v: Record<string, number>) {
  const env: Record<string, number> = { ...v }
  m.value.steps.forEach((s, i) => {
    const a = asts.value[i]
    try {
      env[s.key] = a ? evaluate(a, env) : NaN
    } catch {
      env[s.key] = NaN
    }
  })
  return env
}
const env = computed(() => run({ ...values }))
const labelOf = (k: string) => m.value.params.find((p) => p.key === k)?.label ?? m.value.steps.find((s) => s.key === k)?.label ?? k
const unitOf = (k: string) => m.value.params.find((p) => p.key === k)?.unit ?? m.value.steps.find((s) => s.key === k)?.unit ?? ''
const target = computed(() => m.value.steps.find((s) => s.key === m.value.target)!)

const failed = computed(() => m.value.checks.filter((c) => !pass(c)))
function pass(c: ModelCheck) {
  let v: number
  try {
    v = evaluate(parse(c.expr), env.value)
  } catch {
    return true
  }
  return c.op === '<' ? v < c.value : c.op === '<=' ? v <= c.value : c.op === '>' ? v > c.value : v >= c.value
}
const changed = computed(() => m.value.params.some((p) => values[p.key] !== p.value))

// ---------- 曲线 ----------
const plotIdx = ref(0)
const plot = computed(() => m.value.plots[plotIdx.value] ?? m.value.plots[0])
const xp = computed(() => m.value.params.find((p) => p.key === plot.value.x)!)
const N = 60
function curve(base: Record<string, number>) {
  const p = xp.value
  return Array.from({ length: N + 1 }, (_, i) => {
    const x = p.min + ((p.max - p.min) * i) / N
    return { x, y: run({ ...base, [p.key]: x })[plot.value.y] }
  })
}
const pts = computed(() => curve({ ...values }))
/** 固定的参照线：记下当时除横轴以外的参数。 */
const pinned = ref<{ pts: { x: number; y: number }[]; label: string } | null>(null)
function pin() {
  const others = m.value.params.filter((p) => p.key !== xp.value.key).map((p) => `${p.label} ${fmtNum(values[p.key])}${p.unit}`)
  pinned.value = { pts: pts.value, label: others.join('，') || '当前' }
}
watch(plotIdx, () => (pinned.value = null))

const W = 340, H = 200, PL = 46, PR = 12, PT = 12, PB = 34
const yRange = computed(() => {
  const ys = [...pts.value, ...(pinned.value?.pts ?? [])].map((p) => p.y).filter(Number.isFinite)
  if (!ys.length) return [0, 1]
  let lo = Math.min(...ys), hi = Math.max(...ys)
  if (lo > 0 && lo < hi * 0.5) lo = 0
  if (hi === lo) { hi += Math.abs(hi) * 0.1 || 1; lo -= Math.abs(lo) * 0.1 || 1 }
  const pad = (hi - lo) * 0.08
  return [lo - (lo === 0 ? 0 : pad), hi + pad]
})
const sx = (x: number) => PL + ((x - xp.value.min) / (xp.value.max - xp.value.min)) * (W - PL - PR)
const sy = (y: number) => PT + (1 - (y - yRange.value[0]) / (yRange.value[1] - yRange.value[0])) * (H - PT - PB)
function path(ps: { x: number; y: number }[]) {
  let d = ''
  let pen = false
  for (const p of ps) {
    if (!Number.isFinite(p.y)) { pen = false; continue }
    d += `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(Math.max(yRange.value[0], Math.min(yRange.value[1], p.y))).toFixed(1)} `
    pen = true
  }
  return d
}
const dot = computed(() => ({ x: values[xp.value.key], y: env.value[plot.value.y] }))
const ticksX = computed(() => [0, 0.5, 1].map((t) => xp.value.min + (xp.value.max - xp.value.min) * t))
const ticksY = computed(() => [0, 0.5, 1].map((t) => yRange.value[0] + (yRange.value[1] - yRange.value[0]) * t))
</script>

<template>
  <article class="sm">
    <header>
      <h3 class="bd-display">{{ m.title }}</h3>
      <p v-if="m.problem && m.problem !== m.title" class="prob">题目：{{ m.problem }}</p>
      <p class="idea"><Icon name="bulb" :size="16" :stroke="2.4" /> {{ m.idea }}</p>
    </header>

    <section class="params" aria-label="已知量">
      <div class="sh"><h4>已知量 · 拖一拖试试</h4><button v-if="changed" type="button" class="mini" @click="reset">回到题目的数</button></div>
      <label v-for="p in m.params" :key="p.key" class="pr">
        <span class="pl"><b>{{ p.label }}</b> <code>{{ p.key }}</code></span>
        <input v-model.number="values[p.key]" type="range" :min="p.min" :max="p.max" :step="p.step" :aria-label="p.label" />
        <span class="pv">
          <input v-model.number="values[p.key]" type="number" :min="p.min" :max="p.max" :step="p.step" :aria-label="`${p.label}的数值`" />
          <small>{{ p.unit }}</small>
        </span>
        <small v-if="p.note" class="pn">{{ p.note }}</small>
      </label>
    </section>

    <section class="steps" aria-label="解题步骤">
      <h4>一步步算</h4>
      <ol>
        <li v-for="(s, i) in m.steps" :key="s.key" :class="{ tgt: s.key === m.target }">
          <span class="sn">{{ i + 1 }}</span>
          <div class="sb">
            <p class="sl"><b>{{ s.label }}</b> <code>{{ s.key }} = {{ s.expr }}</code></p>
            <p class="sub">= {{ substitute(s.expr, env, (n) => fmtNum(n)) }} = <b class="res">{{ fmtNum(env[s.key]) }}</b> {{ s.unit }}</p>
            <p v-if="s.why" class="why">{{ s.why }}</p>
          </div>
        </li>
      </ol>
      <p class="ans">所以 {{ target.label }} = <b class="bd-display">{{ fmtNum(env[target.key]) }}</b> {{ target.unit }}</p>
      <p v-for="c in failed" :key="c.expr" class="warn" role="status"><Icon name="alert" :size="16" :stroke="2.4" /> {{ c.message }}</p>
    </section>

    <section class="plot" aria-label="变化曲线">
      <div class="sh">
        <h4>{{ labelOf(plot.y) }} 随 {{ labelOf(plot.x) }} 怎么变</h4>
        <div class="pb">
          <button v-for="(pl, i) in m.plots" v-show="m.plots.length > 1" :key="i" type="button" class="mini" :class="{ on: plotIdx === i }" @click="plotIdx = i">{{ labelOf(pl.y) }}–{{ labelOf(pl.x) }}</button>
          <button type="button" class="mini" :title="`把这条线留作参照，再改其他已知量看变化`" @click="pin">固定这条线</button>
          <button v-if="pinned" type="button" class="mini" @click="pinned = null">清除参照</button>
        </div>
      </div>
      <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="`${labelOf(plot.y)}随${labelOf(plot.x)}变化的曲线`">
        <g class="grid">
          <line v-for="t in ticksY" :key="`y${t}`" :x1="PL" :x2="W - PR" :y1="sy(t)" :y2="sy(t)" />
          <text v-for="t in ticksY" :key="`yt${t}`" :x="PL - 6" :y="sy(t) + 4" text-anchor="end">{{ fmtNum(t, 2) }}</text>
          <text v-for="t in ticksX" :key="`xt${t}`" :x="sx(t)" :y="H - PB + 15" text-anchor="middle">{{ fmtNum(t, 2) }}</text>
          <text :x="(PL + W - PR) / 2" :y="H - 4" text-anchor="middle" class="ax">{{ labelOf(plot.x) }}（{{ unitOf(plot.x) || '—' }}）</text>
        </g>
        <path v-if="pinned" :d="path(pinned.pts)" class="ln pin" />
        <path :d="path(pts)" class="ln" />
        <g v-if="Number.isFinite(dot.y)">
          <line :x1="sx(dot.x)" :x2="sx(dot.x)" :y1="sy(dot.y)" :y2="H - PB" class="guide" />
          <line :x1="PL" :x2="sx(dot.x)" :y1="sy(dot.y)" :y2="sy(dot.y)" class="guide" />
          <circle :cx="sx(dot.x)" :cy="sy(dot.y)" r="6" class="dot" />
        </g>
      </svg>
      <p class="cap">
        <span class="k now" />现在这组数据
        <template v-if="pinned"> · <span class="k old" />参照：{{ pinned.label }}</template>
      </p>
      <p v-if="plot.note" class="pnote">{{ plot.note }}</p>
    </section>

    <section v-if="m.variants.length" class="vars">
      <h4>举一反三</h4>
      <ul><li v-for="(v, i) in m.variants" :key="i">{{ v }}</li></ul>
    </section>
  </article>
</template>

<style scoped>
.sm { display: grid; gap: 0.8rem; }
h3 { margin: 0; font-size: 1.3rem; }
h4 { margin: 0; font-size: 0.92rem; }
.prob { margin: 0.25rem 0 0; font-size: 0.84rem; font-weight: 600; color: var(--bd-ink-2); }
.idea { margin: 0.35rem 0 0; display: flex; gap: 0.35rem; align-items: flex-start; font-weight: 700; font-size: 0.88rem; background: var(--bd-sun-2); border: var(--bd-line-thin); border-radius: 12px; padding: 0.4rem 0.6rem; }
.sh { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.35rem; }
.mini { border: 2px solid var(--bd-ink); background: var(--bd-paper); border-radius: 999px; padding: 0.1em 0.65em; font: 800 0.72rem var(--font); cursor: pointer; color: var(--bd-ink); }
.mini.on { background: var(--bd-ink); color: var(--bd-sun); }
.pb { display: flex; gap: 0.3rem; flex-wrap: wrap; }
code { font: 700 0.76rem ui-monospace, Consolas, monospace; background: rgba(29, 26, 43, 0.07); border-radius: 5px; padding: 0 0.3em; }

.params { display: grid; gap: 0.5rem; }
.pr { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "l v" "r r" "n n"; gap: 0.1rem 0.6rem; background: #fff; border: var(--bd-line-thin); border-radius: 12px; padding: 0.45rem 0.65rem; }
.pl { grid-area: l; font-size: 0.86rem; align-self: center; }
.pv { grid-area: v; display: flex; align-items: center; gap: 0.25rem; }
.pv input { width: 5.2em; border: 2px solid var(--bd-ink); border-radius: 8px; padding: 0.1em 0.35em; font: 700 0.88rem var(--font); text-align: right; }
.pv small { font-weight: 700; color: var(--bd-ink-2); min-width: 2em; }
.pr input[type="range"] { grid-area: r; width: 100%; accent-color: var(--bd-abo); height: 22px; }
.pn { grid-area: n; color: var(--bd-ink-3); font-size: 0.72rem; font-weight: 600; }

.steps ol { list-style: none; margin: 0.3rem 0 0; padding: 0; display: grid; gap: 0.4rem; }
.steps li { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem; background: #fff; border: var(--bd-line-thin); border-radius: 12px; padding: 0.45rem 0.65rem; }
.steps li.tgt { border-color: var(--bd-abo); box-shadow: 3px 3px 0 var(--bd-abo); }
.sn { width: 1.6rem; height: 1.6rem; border-radius: 50%; background: var(--bd-ink); color: var(--bd-sun); display: grid; place-items: center; font-weight: 900; font-size: 0.82rem; }
.sb { display: grid; gap: 0.1rem; min-width: 0; }
.sl, .sub, .why { margin: 0; }
.sl { font-size: 0.86rem; display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: baseline; }
.sub { font: 600 0.86rem ui-monospace, Consolas, monospace; color: var(--bd-ink-2); overflow-wrap: anywhere; }
.res { color: var(--bd-abo); font-size: 1rem; }
.why { font-size: 0.78rem; color: var(--bd-ink-2); font-weight: 600; }
.ans { margin: 0.5rem 0 0; font-weight: 800; }
.ans b { font-size: 1.6rem; color: var(--bd-abo); }
.warn { margin: 0.35rem 0 0; display: flex; gap: 0.35rem; align-items: center; color: #b02a20; font-weight: 800; font-size: 0.84rem; background: #ffe9e6; border-radius: 8px; padding: 0.25em 0.6em; }

.plot svg { width: 100%; height: auto; display: block; background: #fff; border: var(--bd-line-thin); border-radius: 12px; }
.grid line { stroke: rgba(29, 26, 43, 0.1); }
.grid text { font: 600 10px var(--font); fill: var(--bd-ink-2); }
.grid .ax { font-weight: 800; fill: var(--bd-ink); }
.ln { fill: none; stroke: var(--bd-abo); stroke-width: 3; stroke-linejoin: round; stroke-linecap: round; }
.ln.pin { stroke: var(--bd-ink-3); stroke-dasharray: 6 5; stroke-width: 2.5; }
.guide { stroke: var(--bd-xw); stroke-width: 1.5; stroke-dasharray: 3 3; }
.dot { fill: var(--bd-xw); stroke: var(--bd-ink); stroke-width: 2.5; transition: cx 0.08s, cy 0.08s; }
.cap { margin: 0.35rem 0 0; font-size: 0.74rem; font-weight: 700; color: var(--bd-ink-2); display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap; }
.k { display: inline-block; width: 14px; height: 4px; border-radius: 2px; }
.k.now { background: var(--bd-abo); }
.k.old { background: var(--bd-ink-3); }
.pnote { margin: 0.25rem 0 0; font-size: 0.82rem; font-weight: 700; }
.vars ul { margin: 0.3rem 0 0; padding: 0; list-style: none; display: grid; gap: 0.25rem; font-size: 0.85rem; }
.vars li::before { content: "→ "; font-weight: 900; color: var(--bd-abo); }
</style>
