<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ front: string; back: string }>()
const flipped = ref(false)
</script>

<template>
  <button class="flip" :class="{ flipped }" :aria-label="flipped ? '翻回正面' : '翻到背面看答案'" @click="flipped = !flipped">
    <span class="face front"><small>先想，再翻</small><b>{{ front }}</b><em>点一下翻面</em></span>
    <span class="face back"><small>答案</small><b class="hand">{{ back }}</b><em>记住了吗？过几天复讲时会再问你</em></span>
  </button>
</template>

<style scoped>
.flip { position: relative; width: 100%; max-width: 440px; height: 180px; border: none; background: none; padding: 0; cursor: pointer; perspective: 1000px; }
.face {
  position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 0.35rem; padding: 1rem 1.4rem;
  border: var(--hair); border-radius: 4px; box-shadow: var(--shadow); backface-visibility: hidden; transition: transform 0.7s var(--spring);
  background: var(--card) repeating-linear-gradient(transparent 0 27px, rgba(60, 111, 180, 0.12) 27px 28px);
  background-image: linear-gradient(transparent 2.1rem, rgba(200, 67, 47, 0.35) 2.1rem, rgba(200, 67, 47, 0.35) calc(2.1rem + 1px), transparent calc(2.1rem + 1px)), repeating-linear-gradient(transparent 0 27px, rgba(60, 111, 180, 0.12) 27px 28px);
}
.face b { font-size: 1.12rem; text-align: center; line-height: 1.55; }
.face b.hand { font-size: 1.2rem; font-weight: 400; }
.face small { position: absolute; top: 0.55rem; left: 0.9rem; font-size: 0.72rem; letter-spacing: 0.14em; color: var(--ink-3); }
.face em { position: absolute; bottom: 0.5rem; font-size: 0.74rem; color: var(--ink-3); font-style: normal; }
.flip:hover .front { transform: rotateY(-8deg); }
.back { transform: rotateY(180deg); }
.flipped .front { transform: rotateY(-180deg); }
.flipped .back { transform: rotateY(0); }
</style>
