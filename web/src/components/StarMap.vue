<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Coverage } from '@shared/types'
import { sfx } from '../composables/sfx'
import Icon from './Icon.vue'

interface P { id: string; level: 'core' | 'minor'; coverage: Coverage | 'excluded'; text?: string }
const props = withDefaults(defineProps<{ points: P[]; reveal?: boolean }>(), { reveal: false })

const W = 300
const H = 130
const gid = `half-${Math.random().toString(36).slice(2, 8)}`
const BG = [[18, 20], [60, 108], [92, 12], [140, 116], [176, 24], [214, 100], [252, 14], [286, 110], [40, 66], [270, 60], [120, 64], [196, 56]]
const COV: Record<P['coverage'], string> = { covered: '讲到了', partial: '讲了一点', missing: '没讲到', excluded: '不在本次范围' }

const pos = computed(() => {
  const n = props.points.length
  return props.points.map((p, i) => ({
    ...p,
    x: n === 1 ? W / 2 : 34 + (i * (W - 68)) / (n - 1),
    y: H / 2 + (i % 2 ? -26 : 22) + ((i * 37) % 11) - 5,
    r: p.level === 'core' ? 15 : 10,
  }))
})
const lines = computed(() => pos.value.slice(1).map((b, i) => ({ a: pos.value[i], b, on: pos.value[i].coverage === 'covered' && b.coverage === 'covered' })))
const lit = computed(() => props.points.filter((p) => p.coverage === 'covered').length)
const counted = computed(() => props.points.filter((p) => p.coverage !== 'excluded').length)

function star(cx: number, cy: number, r: number) {
  let d = ''
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 ? r * 0.46 : r
    d += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)}`
  }
  return `${d}Z`
}

const popping = ref(new Set<string>())
watch(() => props.points.map((p) => `${p.id}:${p.coverage}`).join(','), (_now, before) => {
  if (!before) return
  const prev = new Map(before.split(',').map((x) => x.split(':') as [string, string]))
  const fresh = props.points.filter((p) => p.coverage === 'covered' && prev.get(p.id) !== 'covered').map((p) => p.id)
  if (!fresh.length) return
  sfx.star()
  popping.value = new Set([...popping.value, ...fresh])
  setTimeout(() => (popping.value = new Set([...popping.value].filter((x) => !fresh.includes(x)))), 1100)
})
</script>

<template>
  <div class="starmap" :class="{ reveal }">
    <div class="head">
      <b><Icon name="sparkle" :size="14" /> 知识星图</b>
      <span class="count tnum">{{ lit }}/{{ counted }} 颗星亮了</span>
      <span class="help" tabindex="0" title="每颗星代表一个知识要点，讲到了就会亮。讲完后在报告里揭晓每颗星是什么。">?</span>
    </div>
    <div class="meter" aria-hidden="true"><i :style="{ width: counted ? `${(lit / counted) * 100}%` : '0%' }" /></div>
    <svg class="sky" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="`知识星图：${lit}/${counted} 颗星亮了`">
      <defs>
        <linearGradient :id="gid" x1="0" x2="1"><stop offset="50%" stop-color="#ffd23f" /><stop offset="50%" stop-color="rgba(255,255,255,0.08)" /></linearGradient>
      </defs>
      <circle v-for="([x, y], i) in BG" :key="i" class="bg" :cx="x" :cy="y" r="1.4" :style="{ animationDelay: `${i * 0.37}s` }" />
      <line v-for="(l, i) in lines" :key="`l${i}`" :x1="l.a.x" :y1="l.a.y" :x2="l.b.x" :y2="l.b.y" :class="{ on: l.on }" />
      <g v-for="p in pos" :key="p.id" class="star" :class="[p.coverage, { pop: popping.has(p.id) }]" :style="{ transformOrigin: `${p.x}px ${p.y}px` }">
        <circle v-if="p.coverage === 'covered'" class="glow" :cx="p.x" :cy="p.y" :r="p.r * 1.9" />
        <path :d="star(p.x, p.y, p.r)" :fill="p.coverage === 'partial' ? `url(#${gid})` : undefined" />
        <text v-if="reveal" :x="p.x" :y="p.y + p.r + 14" text-anchor="middle">{{ p.id }}</text>
      </g>
    </svg>
    <ul v-if="reveal" class="legend">
      <li v-for="p in points" :key="p.id" :class="p.coverage">
        <b>{{ p.id }}</b><span class="tag">{{ p.level === 'core' ? '核心' : '次要' }}</span>
        <span class="txt">{{ p.text }}</span><em>{{ COV[p.coverage] }}</em>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.starmap {
  background: radial-gradient(120% 90% at 20% 0%, #2c3253 0%, var(--night) 60%); color: #fff; border-radius: var(--radius);
  box-shadow: var(--shadow), inset 0 0 0 1px rgba(255, 255, 255, 0.06); padding: 0.65rem 0.85rem 0.45rem;
}
.head { display: flex; align-items: center; gap: 0.5rem; font-size: 0.88rem; }
.head b { display: inline-flex; align-items: center; gap: 0.35em; font-weight: 600; letter-spacing: 0.04em; flex: none; white-space: nowrap; }
.count { margin-left: auto; color: #ffe58a; font-weight: 700; white-space: nowrap; }
.meter { height: 2px; margin: 0.4rem 0 0.1rem; background: rgba(255, 255, 255, 0.1); border-radius: 1px; overflow: hidden; }
.meter i { display: block; height: 100%; background: #ffd84d; transition: width 0.8s var(--ease); box-shadow: 0 0 6px #ffd84d; }
.reveal .meter { display: none; }
.help { width: 1.3em; height: 1.3em; border-radius: 50%; border: 1.5px solid rgba(255, 255, 255, 0.6); display: grid; place-items: center; font-size: 0.75rem; cursor: help; }
.sky { width: 100%; display: block; overflow: visible; }
.reveal .sky { max-width: 460px; margin: 0.2rem auto 0.4rem; }
.bg { fill: #fff; animation: twinkle 3s ease-in-out infinite; }
line { stroke: rgba(255, 255, 255, 0.25); stroke-width: 1.5; stroke-dasharray: 3 4; }
line.on { stroke: #ffd23f; stroke-dasharray: none; stroke-width: 2; filter: drop-shadow(0 0 3px #ffd23f); }
.star path { stroke: #fff; stroke-width: 1.6; stroke-linejoin: round; transition: fill 0.4s; }
.star.covered path { fill: #ffd23f; stroke: #fff6c8; }
.star.missing path { fill: transparent; stroke: rgba(255, 255, 255, 0.45); stroke-dasharray: 3 3; }
.star.excluded path { fill: rgba(255, 255, 255, 0.12); stroke: rgba(255, 255, 255, 0.25); }
.glow { fill: rgba(255, 210, 63, 0.18); animation: glow 2.4s ease-in-out infinite; }
.star.pop { animation: pop 1s cubic-bezier(0.2, 1.6, 0.4, 1); }
.star text { fill: #fff; font: 700 10px var(--font); }
.legend { list-style: none; margin: 0.4rem 0 0.2rem; padding: 0; display: grid; gap: 0.35rem; font-size: 0.9rem; }
.legend li { display: flex; align-items: baseline; gap: 0.45rem; }
.legend .tag { background: transparent; color: #fff; border-color: rgba(255, 255, 255, 0.5); }
.legend .txt { flex: 1; }
.legend em { font-style: normal; font-size: 0.78rem; padding: 0 0.5em; border-radius: 999px; background: rgba(255, 255, 255, 0.12); white-space: nowrap; }
.legend .covered em { background: #ffd23f; color: var(--ink); }
.legend .missing em { background: var(--tomato); }
@keyframes twinkle { 0%, 100% { opacity: 0.25; } 50% { opacity: 0.9; } }
@keyframes glow { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }
@keyframes pop { 0% { transform: scale(0.4) rotate(-40deg); } 60% { transform: scale(1.5) rotate(10deg); } 100% { transform: scale(1); } }
</style>
