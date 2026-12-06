<script setup lang="ts">
import { ref, watch } from 'vue'
import { sfx } from '../composables/sfx'
import Icon from './Icon.vue'

const props = defineProps<{ terms: string[]; name: string }>()
const fresh = ref<string | null>(null)
const COLORS = ['#fff1b0', '#d9f0e3', '#e6defa', '#fbdde2', '#dbe8f7', '#f7e3c2']
const hash = (s: string) => Math.abs([...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7))

watch(() => props.terms.length, (n, o) => {
  if (o == null || n <= o) return
  fresh.value = props.terms[n - 1]
  sfx.sticker()
  setTimeout(() => (fresh.value = null), 1300)
})
</script>

<template>
  <div class="notebook">
    <div class="rings" aria-hidden="true" />
    <p class="head"><Icon name="pencil" :size="15" /> {{ name }}的笔记本 <small v-if="terms.length" class="tnum">{{ terms.length }}</small></p>
    <p v-if="!terms.length" class="empty hand">你用大白话解释过的词，{{ name }}会记下来，贴在这里。</p>
    <TransitionGroup v-else tag="ul" name="stk">
      <li v-for="t in terms" :key="t" :class="{ fresh: fresh === t }"
        :style="{ background: COLORS[hash(t) % COLORS.length], rotate: `${(hash(t) % 7) - 3}deg` }">{{ t }}</li>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.notebook {
  position: relative; padding: 1.3rem 0.9rem 0.8rem; border: var(--hair); border-radius: 8px; box-shadow: var(--shadow-sm);
  background: var(--card) repeating-linear-gradient(transparent 0 25px, rgba(60, 111, 180, 0.13) 25px 26px); background-position: 0 6px;
}
.rings {
  position: absolute; top: -8px; left: 14px; right: 14px; height: 16px;
  background: radial-gradient(circle, var(--paper) 3.5px, var(--ink-2) 4px, var(--ink-2) 5.2px, transparent 5.7px) 0 0 / 24px 16px repeat-x;
}
.head { display: flex; align-items: center; gap: 0.35rem; margin: 0; font-weight: 700; font-size: 0.88rem; }
.head small { margin-left: auto; color: var(--ink-3); font-weight: 600; }
.empty { margin: 0.35rem 0 0; color: var(--ink-3); font-size: 0.95rem; line-height: 26px; }
ul { list-style: none; margin: 0.5rem 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.45rem; }
li { padding: 0.12em 0.6em; border-radius: 3px; font-family: var(--hand); font-size: 1rem; box-shadow: 0 1px 2px rgba(35, 38, 58, 0.18), 0 3px 6px -3px rgba(35, 38, 58, 0.2); }
li.fresh { animation: stick 1.1s var(--spring); }
@keyframes stick { 0% { transform: translate(30px, -50px) scale(1.5) rotate(25deg); opacity: 0; } 60% { transform: scale(1.1); opacity: 1; } 100% { transform: none; } }
</style>
