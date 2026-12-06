<script setup lang="ts">
import { computed } from 'vue'
import type { BeliefView, StudyView } from '@shared/buddy'

/**
 * 小问的大脑：这一课的知识点画成一圈，关系画成连线。
 * 小问懂了的关系是实线，错的是红色虚线，模糊的是灰色细线，快忘了的会变淡；没学到的不画。
 */
const props = defineProps<{ view: StudyView; flash: string[] }>()

const W = 320, H = 240
const pos = computed(() => {
  const ns = props.view.nodes
  const core = ns.filter((n) => n.level === 'core')
  const minor = ns.filter((n) => n.level !== 'core')
  const out = new Map<string, { x: number; y: number }>()
  const ring = (list: typeof ns, rx: number, ry: number, off: number) =>
    list.forEach((n, i) => {
      const a = off + (i / Math.max(1, list.length)) * Math.PI * 2
      out.set(n.id, { x: W / 2 + Math.cos(a) * rx, y: H / 2 + Math.sin(a) * ry })
    })
  ring(core, core.length > 1 ? 90 : 0, core.length > 1 ? 70 : 0, -Math.PI / 2)
  ring(minor, 140, 105, -Math.PI / 2 + 0.4)
  return out
})
const beliefs = computed(() => new Map<string, BeliefView>(props.view.brain.map((b) => [b.edge, b])))
const known = computed(() => {
  const ids = new Set<string>()
  for (const e of props.view.edges) if (beliefs.value.has(e.id)) { ids.add(e.from); ids.add(e.to) }
  return ids
})
const lines = computed(() => props.view.edges.flatMap((e) => {
  const b = beliefs.value.get(e.id)
  const a = pos.value.get(e.from), z = pos.value.get(e.to)
  if (!b || !a || !z) return []
  return [{ id: e.id, a, z, b, flash: props.flash.includes(e.id) }]
}))
</script>

<template>
  <figure class="brain" aria-label="小问的大脑">
    <svg :viewBox="`0 0 ${W} ${H}`" role="img">
      <title>小问的大脑：实线是懂了的，红色虚线是理解错的，灰线是模糊的</title>
      <g v-for="l in lines" :key="l.id" :class="['ln', l.b.state, { fading: l.b.fading, flash: l.flash }]" :style="{ opacity: l.b.fading ? 0.25 : 0.35 + l.b.recall * 0.65 }">
        <line :x1="l.a.x" :y1="l.a.y" :x2="l.z.x" :y2="l.z.y" />
        <title>{{ l.b.label }}（记得 {{ Math.round(l.b.recall * 100) }}%）</title>
      </g>
      <g v-for="n in view.nodes" :key="n.id" :class="['nd', { on: known.has(n.id), core: n.level === 'core' }]">
        <circle :cx="pos.get(n.id)!.x" :cy="pos.get(n.id)!.y" :r="n.level === 'core' ? 7 : 5" />
        <text v-if="known.has(n.id) || n.level === 'core'" :x="pos.get(n.id)!.x" :y="pos.get(n.id)!.y + (pos.get(n.id)!.y > H / 2 ? 18 : -11)" text-anchor="middle">{{ known.has(n.id) ? n.label : '?' }}</text>
      </g>
    </svg>
    <figcaption>
      <span><i class="k right" />懂了</span><span><i class="k wrong" />理解错了</span><span><i class="k vague" />模糊</span><span><i class="k fading" />快忘了</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.brain { margin: 0; background: var(--bd-chalk, #2c4a3b); border: 3px solid var(--bd-ink, #1d1a2b); border-radius: 16px; padding: 0.6rem 0.6rem 0.5rem; }
svg { width: 100%; height: auto; display: block; }
.ln line { stroke: #f6f2e4; stroke-width: 3.4; stroke-linecap: round; transition: opacity 0.6s; }
.ln.wrong line { stroke: #ff6b5e; stroke-dasharray: 7 6; }
.ln.vague line { stroke: rgba(246, 242, 228, 0.55); stroke-width: 1.8; stroke-dasharray: 2 5; }
.ln.flash line { animation: flash 1.2s var(--bd-ease, ease) 2; }
.nd circle { fill: transparent; stroke: rgba(246, 242, 228, 0.45); stroke-width: 2; stroke-dasharray: 3 3; }
.nd.on circle { fill: var(--bd-sun, #ffd84a); stroke: var(--bd-ink, #1d1a2b); stroke-dasharray: none; stroke-width: 2.5; }
.nd text { font: 700 11px "LXGW WenKai", var(--font); fill: rgba(246, 242, 228, 0.55); }
.nd.on text { fill: #f6f2e4; }
figcaption { display: flex; flex-wrap: wrap; gap: 0.3rem 0.9rem; font-size: 0.72rem; color: rgba(246, 242, 228, 0.85); margin-top: 0.2rem; font-weight: 600; }
.k { display: inline-block; width: 18px; height: 0; border-top: 3px solid #f6f2e4; vertical-align: middle; margin-right: 4px; }
.k.wrong { border-top: 3px dashed #ff6b5e; }
.k.vague { border-top: 2px dotted rgba(246, 242, 228, 0.6); }
.k.fading { opacity: 0.3; }
@keyframes flash { 50% { stroke: var(--bd-sun, #ffd84a); stroke-width: 7; } }
</style>
