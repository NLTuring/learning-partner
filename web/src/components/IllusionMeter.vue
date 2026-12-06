<script setup lang="ts">
import { computed } from 'vue'
import { illusionLabel } from '@shared/scoring'

const props = defineProps<{ self: number; measured: number }>()
const pos = (v: number) => `${((Math.min(5, Math.max(1, v)) - 1) / 4) * 100}%`
const gap = computed(() => props.self - props.measured)
const l = computed(() => illusionLabel(gap.value))
const lo = computed(() => Math.min(props.self, props.measured))
const hi = computed(() => Math.max(props.self, props.measured))
</script>

<template>
  <div class="illusion" :class="{ over: gap >= 0.5, under: gap <= -0.5 }">
    <div class="top">
      <b>错觉检测</b>
      <span class="verdict">{{ l.label }}</span>
    </div>
    <div class="track">
      <span v-for="n in 5" :key="n" class="tick tnum" :style="{ left: pos(n) }">{{ n }}</span>
      <div class="span" :style="{ left: pos(lo), width: `calc(${pos(hi)} - ${pos(lo)})` }" />
      <div class="pin self" :style="{ left: pos(self) }"><em>你以为</em><b class="tnum">{{ self }}</b></div>
      <div class="pin real" :style="{ left: pos(measured) }"><b class="tnum">{{ measured }}</b><em>实测</em></div>
    </div>
    <p class="muted">
      <template v-if="gap >= 0.5">讲之前你觉得能到 {{ self }} 分，讲下来约 {{ measured }} 分。看资料时的"眼熟"，很容易让人高估自己。</template>
      <template v-else-if="gap <= -0.5">你比自己以为的讲得好，可以挑战更较真的学生了。</template>
      <template v-else>你对自己的判断很准。</template>
    </p>
  </div>
</template>

<style scoped>
.illusion { border: var(--hair); border-radius: 10px; padding: 0.8rem 1.3rem 0.3rem; background: var(--card); }
.top { display: flex; align-items: baseline; gap: 0.7rem; }
.top b { font-size: 0.95rem; }
.verdict { font-family: var(--hand); font-size: 1.15rem; color: var(--green); }
.over .verdict { color: var(--red); }
.under .verdict { color: var(--blue); }
.track { position: relative; height: 88px; margin: 0 1.2rem; }
.track::before { content: ""; position: absolute; left: 0; right: 0; top: 44px; height: 2px; background: var(--line); }
.tick { position: absolute; top: 54px; transform: translateX(-50%); font-size: 0.72rem; color: var(--ink-3); }
.tick::before { content: ""; position: absolute; left: 50%; top: -12px; width: 1px; height: 7px; background: var(--ink-3); }
.span { position: absolute; top: 41px; height: 8px; background: var(--green); border-radius: 4px; transform-origin: left; animation: grow 0.7s 0.9s var(--ease) backwards; }
.over .span { background: repeating-linear-gradient(-45deg, var(--red) 0 5px, #e47b6a 5px 10px); }
.under .span { background: var(--blue); }
.pin { position: absolute; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; line-height: 1.15; }
.pin em { font-style: normal; font-size: 0.7rem; font-weight: 600; color: var(--ink-2); }
.pin b { font-size: 0.95rem; padding: 0.05em 0.45em; border: 1.5px solid var(--ink); border-radius: 6px; background: var(--card); }
.self { top: 0; animation: drop 0.5s 0.4s var(--spring) backwards; }
.real { top: 56px; animation: drop 0.5s 0.7s var(--spring) backwards; }
.real b { background: var(--ink); color: var(--hl); }
@keyframes drop { from { transform: translate(-50%, -14px); opacity: 0; } }
@keyframes grow { from { transform: scaleX(0); } }
</style>
