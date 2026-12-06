<script setup lang="ts">
/**
 * 小问和阿博的平面头像，和 3D 场景里的造型一致：小问是带两只小耳朵的白团子，阿博是戴圆眼镜的白鹭。
 * mood 只改眼睛和嘴，头像不会乱动。
 */
withDefaults(defineProps<{ who: 'xiaowen' | 'abo'; size?: number; mood?: string }>(), { size: 48, mood: 'idle' })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 64 64" :class="['face', who]" role="img" :aria-label="who === 'xiaowen' ? '小问' : '阿博'">
    <template v-if="who === 'xiaowen'">
      <circle cx="16" cy="17" r="7" fill="#fff" stroke="#1d1a2b" stroke-width="3" />
      <circle cx="48" cy="17" r="7" fill="#fff" stroke="#1d1a2b" stroke-width="3" />
      <ellipse cx="32" cy="36" rx="25" ry="22" fill="#fff" stroke="#1d1a2b" stroke-width="3" />
      <ellipse cx="17" cy="42" rx="4.5" ry="3" fill="#ffb59a" />
      <ellipse cx="47" cy="42" rx="4.5" ry="3" fill="#ffb59a" />
      <template v-if="mood === 'sleepy'">
        <path d="M20 35q4 3 8 0M36 35q4 3 8 0" stroke="#1d1a2b" stroke-width="3" fill="none" stroke-linecap="round" />
      </template>
      <template v-else-if="mood === 'aha' || mood === 'happy'">
        <path d="M20 37q4-5 8 0M36 37q4-5 8 0" stroke="#1d1a2b" stroke-width="3" fill="none" stroke-linecap="round" />
      </template>
      <template v-else>
        <ellipse cx="24" cy="35" rx="3" ry="3.8" fill="#1d1a2b" />
        <ellipse cx="40" cy="35" rx="3" ry="3.8" fill="#1d1a2b" />
      </template>
      <ellipse v-if="mood === 'aha'" cx="32" cy="45" rx="4" ry="4.5" fill="#1d1a2b" />
      <path v-else-if="mood === 'confused' || mood === 'curious'" d="M27 46q3-3 5 0t5 0" stroke="#1d1a2b" stroke-width="2.6" fill="none" stroke-linecap="round" />
      <path v-else d="M28 44q4 4 8 0" stroke="#1d1a2b" stroke-width="2.6" fill="none" stroke-linecap="round" />
    </template>
    <template v-else>
      <path d="M38 34 L62 38 L38 41 Z" fill="#ffae35" stroke="#1d1a2b" stroke-width="2.6" stroke-linejoin="round" />
      <circle cx="28" cy="34" r="20" fill="#fff" stroke="#1d1a2b" stroke-width="3" />
      <circle cx="21" cy="32" r="6.5" fill="none" stroke="#1d1a2b" stroke-width="2.6" />
      <circle cx="35" cy="32" r="6.5" fill="none" stroke="#1d1a2b" stroke-width="2.6" />
      <path d="M27.5 32h1" stroke="#1d1a2b" stroke-width="2.6" stroke-linecap="round" />
      <template v-if="mood === 'thinking'">
        <path d="M18 32h6M32 32h6" stroke="#1d1a2b" stroke-width="2.6" stroke-linecap="round" />
      </template>
      <template v-else>
        <circle cx="21" cy="32.5" r="2.4" fill="#1d1a2b" />
        <circle cx="35" cy="32.5" r="2.4" fill="#1d1a2b" />
      </template>
      <ellipse cx="14" cy="42" rx="3.5" ry="2.4" fill="#ffb59a" />
      <path d="M26 12q2-7 7-8" stroke="#1d1a2b" stroke-width="2.6" fill="none" stroke-linecap="round" />
    </template>
  </svg>
</template>

<style scoped>
.face { display: block; flex: none; overflow: visible; }
</style>
