<script setup lang="ts">
import { computed } from 'vue'
import { DIMENSIONS, type DimKey, type DimScore } from '@shared/types'

const props = defineProps<{ dims: Record<DimKey, DimScore> }>()
const C = 120
const R = 78
const pt = (i: number, r: number) => {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / DIMENSIONS.length
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const
}
const ring = (lv: number) => DIMENSIONS.map((_, i) => pt(i, (R * lv) / 4).join(',')).join(' ')
const pts = computed(() => DIMENSIONS.map((d, i) => pt(i, (R * (props.dims[d.key].level ?? 0)) / 4)))
</script>

<template>
  <svg class="radar" viewBox="0 0 240 240" role="img" aria-label="六维评分雷达图">
    <polygon v-for="lv in 4" :key="lv" :points="ring(lv)" class="ring" :class="{ outer: lv === 4 }" />
    <line v-for="(d, i) in DIMENSIONS" :key="d.key" :x1="C" :y1="C" :x2="pt(i, R)[0]" :y2="pt(i, R)[1]" class="axis" />
    <g class="shape">
      <polygon :points="pts.map((p) => p.join(',')).join(' ')" />
      <circle v-for="(p, i) in pts" :key="i" :cx="p[0]" :cy="p[1]" r="4.5" />
    </g>
    <text v-for="(d, i) in DIMENSIONS" :key="`t${d.key}`" :x="pt(i, R + 22)[0]" :y="pt(i, R + 22)[1]"
      text-anchor="middle" dominant-baseline="middle" :class="{ none: dims[d.key].level == null }">{{ d.short }}</text>
  </svg>
</template>

<style scoped>
.radar { width: 100%; max-width: 260px; overflow: visible; }
.ring { fill: none; stroke: var(--line); stroke-width: 1; }
.ring.outer { stroke: var(--ink-3); stroke-width: 1.2; stroke-dasharray: 3 4; }
.axis { stroke: var(--line); stroke-width: 1; }
.shape { transform-origin: 120px 120px; animation: grow 0.9s 0.5s var(--spring) backwards; }
.shape polygon { fill: rgba(255, 216, 77, 0.45); stroke: var(--ink); stroke-width: 2; stroke-linejoin: round; }
.shape circle { fill: var(--card); stroke: var(--ink); stroke-width: 2; }
text { font: 600 12.5px var(--font); fill: var(--ink-2); }
text.none { fill: var(--ink-3); }
@keyframes grow { from { transform: scale(0); } }
</style>
