<script setup lang="ts">
const COLORS = ['#ffd84a', '#ff7a30', '#3d6bff', '#1fb878', '#1d1a2b', '#f2463a']
const pieces = Array.from({ length: 70 }, (_, i) => ({
  left: Math.random() * 100, delay: Math.random() * 0.7, dur: 1.8 + Math.random() * 1.6,
  color: COLORS[i % COLORS.length], rot: Math.random() * 360, w: 6 + Math.random() * 7,
}))
</script>

<template>
  <div class="confetti" aria-hidden="true">
    <i v-for="(p, i) in pieces" :key="i" :style="{
      left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`,
      width: `${p.w}px`, height: `${p.w * 0.45}px`, rotate: `${p.rot}deg`,
    }" />
  </div>
</template>

<style scoped>
.confetti { position: fixed; inset: 0; pointer-events: none; z-index: 90; overflow: hidden; }
i { position: absolute; top: -20px; border-radius: 2px; animation: fall linear forwards; }
@keyframes fall { 90% { opacity: 1; } to { transform: translateY(110vh) rotate(760deg); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .confetti { display: none; } }
</style>
